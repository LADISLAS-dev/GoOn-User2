const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeMarketingDraftInput } = require('../services/businessAssistantService');

test('marketing draft input normalizes an allowed channel and optional schedule/budget', () => {
  const now = new Date('2026-11-17T00:00:00.000Z');
  assert.deepEqual(normalizeMarketingDraftInput({
    channel: ' Instagram ',
    audience: '  Local car renters  ',
    objective: 'Promote long-term rentals',
    scheduleAt: '2026-12-01T10:00:00.000Z',
    budgetMinor: 12500,
    currency: 'usd',
  }, now), {
    channel: 'instagram',
    audience: 'Local car renters',
    objective: 'Promote long-term rentals',
    scheduleAt: new Date('2026-12-01T10:00:00.000Z'),
    budgetMinor: 12500,
    currency: 'USD',
  });
});

test('marketing draft input rejects unsupported channels, missing fields, invalid dates and budgets', () => {
  const now = new Date('2026-11-17T00:00:00.000Z');
  assert.throws(() => normalizeMarketingDraftInput({ channel: 'tiktok', audience: 'Local', objective: 'Awareness' }, now), { status: 400 });
  assert.throws(() => normalizeMarketingDraftInput({ channel: 'email', audience: '', objective: 'Awareness' }, now), { status: 400 });
  assert.throws(() => normalizeMarketingDraftInput({ channel: 'email', audience: 'Local', objective: 'Awareness', scheduleAt: '2026-11-16' }, now), { status: 400 });
  assert.throws(() => normalizeMarketingDraftInput({ channel: 'email', audience: 'Local', objective: 'Awareness', budgetMinor: 1.5 }, now), { status: 400 });
});