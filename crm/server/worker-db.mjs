import { ApiError, digest } from './worker-security.mjs';

// D1 batch() is atomic but does not expose interactive SQL transactions. All
// business writes advance one revision. Validation reads are retried if another
// request commits before this request's batch, so checks and writes stay atomic.
export class D1StoreAdapter {
  constructor(binding) {
    if (!binding) throw new Error('The CRM database binding is missing.');
    this.binding = binding.withSession ? binding.withSession('first-primary') : binding;
    this.pending = null;
  }

  statement(sql, args = []) {
    const statement = this.binding.prepare(sql);
    return args.length ? statement.bind(...args) : statement;
  }

  prepare(sql) {
    const read = async (kind, args) => {
      if (this.pending?.length) throw new Error('Read after queued write: move the response query after the transaction.');
      const statement = this.statement(sql, args);
      return kind === 'first' ? (await statement.first() || undefined) : (await statement.all()).results;
    };
    return {
      get: (...args) => read('first', args),
      all: (...args) => read('all', args),
      run: async (...args) => {
        const statement = this.statement(sql, args);
        if (this.pending) { this.pending.push(statement); return { changes: 1 }; }
        const [result] = await this.binding.batch([statement, this.bump()]);
        return { changes: result.meta?.changes || 0 };
      }
    };
  }

  bump() {
    return this.binding.prepare('INSERT INTO crm_revision(id,version) VALUES(1,1) ON CONFLICT(id) DO UPDATE SET version=version+1');
  }

  async revision() {
    return (await this.binding.prepare('SELECT version FROM crm_revision WHERE id=1').first())?.version || 0;
  }

  async transaction(callback) {
    if (this.pending) throw new Error('Nested CRM transactions are not supported.');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const revision = await this.revision();
      this.pending = [];
      let result;
      try {
        result = await callback();
        const writes = this.pending;
        this.pending = null;
        if (!writes.length) return result;
        const guard = this.statement('INSERT INTO crm_transaction_guard(id,valid) VALUES(1,CASE WHEN COALESCE((SELECT version FROM crm_revision WHERE id=1),0)=? THEN 1 ELSE 0 END) ON CONFLICT(id) DO UPDATE SET valid=excluded.valid', [revision]);
        await this.binding.batch([guard, ...writes, this.bump()]);
        return result;
      } catch (error) {
        this.pending = null;
        // Retry only optimistic revision collisions; validation, storage and SQL
        // failures otherwise keep their original meaning and roll back.
        if (!String(error.message).includes('crm_revision_matches') && !String(error.message).includes('crm_transaction_guard.valid')) throw error;
        if (attempt === 4) throw new ApiError(409, 'conflict', 'This record changed. Refresh it before saving your changes.');
      }
    }
  }

  async rateLimit(key, maximum, interval) {
    const now = Date.now();
    // Hash IP/email-derived keys instead of storing those identifiers here.
    const rateKey = digest(key);
    const results = await this.binding.batch([
      this.statement('INSERT INTO rate_limits(key,hits,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN expires_at<=? THEN 1 ELSE hits+1 END, expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING hits', [rateKey, now + interval, now, now]),
      this.statement('DELETE FROM rate_limits WHERE key IN (SELECT key FROM rate_limits WHERE expires_at<? LIMIT 50)', [now])
    ]);
    if ((results[0].results?.[0]?.hits || 0) > maximum) throw new ApiError(429, 'rate_limited', 'Too many attempts. Please try again later.');
  }
}

export default D1StoreAdapter;
