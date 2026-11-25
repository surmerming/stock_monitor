import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageFor, isReviewDue, shanghaiDate } from '../src/components/InvestmentCase/model.ts';
test('actual holdings override research stage, selling returns to the saved stage', () => {
  const item = { stage: 'waiting' };
  assert.equal(stageFor('AAPL', new Set(['AAPL']), item), 'holding');
  assert.equal(stageFor('AAPL', new Set(), item), 'waiting');
  assert.equal(stageFor('AAPL', new Set()), 'watching');
});
test('review dates become due on their Shanghai calendar day', () => {
  const today = shanghaiDate(new Date('2026-11-16T16:30:00Z'));
  assert.equal(today, '2026-11-17');
  assert.equal(isReviewDue({ data: { nextReviewDate: '2026-11-17' } }, today), true);
  assert.equal(isReviewDue({ data: { nextReviewDate: '2026-11-18' } }, today), false);
  assert.equal(isReviewDue({ data: { nextReviewDate: '' } }, today), false);
});
