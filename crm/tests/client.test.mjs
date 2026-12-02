import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serializeCsv, money, consoleStatus} from '../src/utils.js';
import {api} from '../src/api.js';

test('CSV exports escape formulas including whitespace prefixes and preserve multiline notes', () => {
  const csv = serializeCsv(['Console', 'Note'], [['Studio, Inc.', 'A "quoted"\nupdate'], ['=HYPERLINK("bad")', '  +cmd'], ['@SUM(A1)', '\t=SUM(A1)']]);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes('"Studio, Inc."'));
  assert.ok(csv.includes('"A ""quoted""\nupdate"'));
  assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"'));
  assert.ok(csv.includes('"\'  +cmd"'));
  assert.ok(csv.includes('"\'\t=SUM(A1)"'));
});

test('money preserves USDT precision and currency separation', () => {
  const previous = globalThis.document;
  globalThis.document = {documentElement: {lang: 'en'}};
  try {
    assert.equal(money(0.123456, 'USDT'), '0.123456 USDT');
    assert.equal(money(1250.5, 'USD'), '$1,250.50');
    assert.equal(money(null), '—');
    assert.equal(money('invalid'), '—');
    assert.equal(consoleStatus({id: 'a', status: 'account_rejected'}, [{consoleId: 'a', status: 'app_live'}]), 'account_rejected');
  } finally { globalThis.document = previous; }
});

test('API timeout still aborts when caller also supplies a signal', async () => {
  const previous = globalThis.fetch;
  let signal;
  globalThis.fetch = (_path, options) => new Promise((_resolve, reject) => {
    signal = options.signal;
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
  });
  try {
    await assert.rejects(api('/dashboard', {signal: new AbortController().signal, timeoutMs: 10}), /request timed out/);
    assert.equal(signal.aborted, true);
  } finally { globalThis.fetch = previous; }
});

test('caller cancellation stays distinguishable from timeout', async () => {
  const previous = globalThis.fetch;
  const controller = new AbortController();
  globalThis.fetch = (_path, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once: true});
  });
  try {
    const request = api('/dashboard', {signal: controller.signal});
    controller.abort();
    await assert.rejects(request, {name: 'AbortError'});
  } finally { globalThis.fetch = previous; }
});

test('expired security sessions return the workspace to sign-in without treating a failed login as expiry', async () => {
  const previousFetch = globalThis.fetch;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  let expired = 0;
  globalThis.window.addEventListener('aureon:sessionexpired', () => expired++);
  globalThis.fetch = async () => new Response(JSON.stringify({error: {code: 'auth_required', message: 'Please sign in to continue.'}}), {status: 401});
  try {
    await assert.rejects(api('/auth/sessions'), /sign in/);
    assert.equal(expired, 1);
    await assert.rejects(api('/auth/login', {method: 'POST', body: {}}), /sign in/);
    assert.equal(expired, 1);
  } finally { globalThis.fetch = previousFetch; globalThis.window = previousWindow; }
});
