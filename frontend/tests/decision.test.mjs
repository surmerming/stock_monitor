import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDecisionView, quoteIssue } from '../src/pages/DashboardPage/decision.ts';

const now = Date.parse('2026-11-17T03:00:00Z');
const quote = (price = 100, currency = 'CNY') => ({
  current_price: price,
  currency,
  market: 'A股',
  timestamp: new Date(now).toISOString(),
});
const position = (symbol = 'TEST', stops = [95]) => ({
  symbol,
  stockName: symbol,
  remainingQuantity: stops.length * 10,
  totalCost: stops.length * 900,
  averageCost: 90,
  lots: stops.map((stopLoss) => ({
    remaining: 10,
    stopLoss,
    takeProfit: 120,
    notes: '',
    tradeTime: '2026-11-01',
  })),
});

test('checks the highest open-lot stop and does not use closed lots', () => {
  const p = position('TEST', [95, 105]);
  p.lots.push({ remaining: 0, stopLoss: 200, takeProfit: 50 });
  const view = buildDecisionView([p], { TEST: quote() }, { A股: true }, now);
  assert.equal(view.rows[0].stop, 105);
  assert.equal(view.items[0].title, '已到止损参考价');
  assert.equal(view.items.length, 1);
});

test('invalid and stale quotes cannot trigger stops or contribute valuation', () => {
  for (const q of [
    undefined,
    quote(0),
    { ...quote(50), fetchError: 'failed' },
    { ...quote(50), timestamp: 'invalid' },
    { ...quote(50), timestamp: new Date(now - 6 * 60_000).toISOString() },
  ]) {
    const view = buildDecisionView([position()], { TEST: q }, { A股: true }, now);
    assert.equal(view.rows[0].price, null);
    assert.equal(view.groups.length, 0);
    assert.equal(view.unvalued, 1);
    assert.ok(view.items.every((item) => !item.key.endsWith('-stop')));
  }
});

test('keeps currencies separate and excludes unknown currency from totals', () => {
  const view = buildDecisionView(
    [position('CN'), position('US'), position('UNKNOWN')],
    { CN: quote(), US: quote(200, 'USD'), UNKNOWN: quote(100, '') },
    {},
    now,
  );
  assert.deepEqual(
    view.groups.map((g) => [g.currency, g.value, g.pnl]),
    [
      ['CNY', 1000, 100],
      ['USD', 2000, 1100],
    ],
  );
  assert.equal(view.unvalued, 1);
});

test('missing stops are actionable even if the quote is missing', () => {
  const view = buildDecisionView([position('TEST', [null])], {}, {}, now);
  assert.equal(view.items.length, 2);
  assert.ok(view.items.some((item) => item.key === 'TEST-missing'));
});

test('near-stop threshold is relative to stop price and targets are independent', () => {
  const view = buildDecisionView([position('TEST', [100])], { TEST: quote(103) }, {}, now);
  assert.ok(view.items.some((item) => item.key === 'TEST-near'));
  assert.ok(
    buildDecisionView([position()], { TEST: quote(120) }, {}, now).items.some(
      (item) => item.key === 'TEST-target',
    ),
  );
});

test('closed sessions tolerate the last fetched quote across a weekend', () => {
  assert.equal(
    quoteIssue({ ...quote(), timestamp: new Date(now - 2 * 86400_000).toISOString() }, false, now),
    null,
  );
  assert.equal(buildDecisionView([], {}, {}, now).items.length, 0);
});
