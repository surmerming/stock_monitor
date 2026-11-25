import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scenarioResult,
  eventAgenda,
  safeSourceUrl,
} from '../src/components/InvestmentCase/research-model.ts';
const row = { eps: 5, multiple: 20, target: 150, assumptions: '假设' };
const plan = { method: 'pe', referencePrice: 80, scenarios: { bear: row, base: row, bull: row } };
test('PE and manual methods use their own assumptions and compare to the saved reference price', () => {
  assert.deepEqual(scenarioResult(plan, 'base'), { target: 100, change: 25 });
  assert.deepEqual(scenarioResult({ ...plan, method: 'manual' }, 'base'), {
    target: 150,
    change: 87.5,
  });
  assert.equal(scenarioResult({ ...plan, referencePrice: 0 }, 'base').change, null);
  assert.equal(
    scenarioResult({ ...plan, scenarios: { base: { ...row, eps: -1 } } }, 'base').target,
    null,
  );
});
test('pending overdue and next-seven-day events appear, reviewed and farther events do not', () => {
  const events = [
    { id: 1, date: '2026-11-16', status: 'pending' },
    { id: 2, date: '2026-11-24', status: 'pending' },
    { id: 3, date: '2026-11-25', status: 'pending' },
    { id: 4, date: '2026-11-17', status: 'reviewed' },
  ];
  assert.deepEqual(
    eventAgenda(events, '2026-11-17').map((e) => e.id),
    [1, 2],
  );
});
test('only safe source links can be opened', () => {
  assert.equal(safeSourceUrl('javascript:alert(1)'), null);
  assert.equal(safeSourceUrl('https://user:pass@example.com'), null);
  assert.equal(safeSourceUrl('https://example.com/report'), 'https://example.com/report');
});
