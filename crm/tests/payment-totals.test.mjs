import test from 'node:test';
import assert from 'node:assert/strict';
import { isOverdue, paymentTotals } from '../src/utils.js';

const today = '2026-12-15';
const pending = { currency: 'USDT', amount: 80, status: 'pending', dueDate: '2026-12-14' };

test('payment summary keeps USD and USDT separate and ignores cancelled payments', () => {
  const totals = paymentTotals([
    pending,
    { ...pending, currency: 'USD', amount: 160.25, dueDate: today },
    { ...pending, amount: 0.005, status: 'paid' },
    { ...pending, amount: 700, status: 'cancelled' }
  ], today);
  assert.deepEqual(totals, {
    pending: { USD: 160.25, USDT: 80 },
    paid: { USD: 0, USDT: 0.005 },
    overdue: { USD: 0, USDT: 80 }
  });
});

test('overdue only includes earlier, dated and still pending payments', () => {
  assert.ok(isOverdue(pending, today));
  for (const dueDate of [null, '', today, '2026-12-16']) {
    assert.ok(!isOverdue({ ...pending, dueDate }, today));
  }
  for (const status of ['paid', 'cancelled']) {
    assert.ok(!isOverdue({ ...pending, status }, today));
  }
});
