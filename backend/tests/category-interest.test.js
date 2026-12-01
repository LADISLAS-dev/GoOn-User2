const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCategoryInterestSignal, createCategoryInterestService } = require('../services/categoryInterestService');

test('category search creates a bounded category signal without retaining query text', () => {
  const signal = buildCategoryInterestSignal({
    eventId: 'search:user-1:15:2026-01-01',
    eventType: 'CATEGORY_SEARCHED',
    userId: 'user-1',
    metadata: { categoryId: '15', query: 'private text' },
    occurredAt: '2026-01-01T00:00:00Z',
  });
  assert.deepEqual(signal, {
    userId: 'user-1',
    categoryId: '15',
    sourceEventId: 'search:user-1:15:2026-01-01',
    delta: 5,
    occurredAt: new Date('2026-01-01T00:00:00Z'),
  });
});

test('category interest ledger deduplicates event delivery', async () => {
  let writes = 0;
  const service = createCategoryInterestService({ signals: { create: async () => {
    writes += 1;
    if (writes > 1) throw Object.assign(new Error('duplicate'), { code: 11000 });
  } } });
  const event = { eventId: 'search:user-1:15:2026-01-01', eventType: 'CATEGORY_SEARCHED', userId: 'user-1', metadata: { categoryId: '15' } };
  assert.deepEqual(await service.consume(event), { recorded: true });
  assert.deepEqual(await service.consume(event), { duplicate: true });
});