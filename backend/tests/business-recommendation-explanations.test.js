const test = require('node:test');
const assert = require('node:assert/strict');
const { createBusinessRecommendationExplanationService } = require('../services/businessRecommendationExplanationService');

test('recommendation explanations use a deterministic fallback without an AI key', async () => {
  const service = createBusinessRecommendationExplanationService({ apiKey: '' });
  const rows = await service.explain([
    { id: 'business-1', reasonType: 'shared_category', similarBusinessNames: ['Atelier Awa'] },
  ], { userId: 'private-user-id', language: 'en' });

  assert.equal(rows[0].id, 'business-1');
  assert.match(rows[0].reason, /Atelier Awa/);
});

test('AI recommendation explanations send only bounded business context and validate returned ids', async () => {
  let requestBody;
  const service = createBusinessRecommendationExplanationService({
    apiKey: 'test-key',
    fetchImpl: async (_url, request) => {
      requestBody = JSON.parse(request.body);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: JSON.stringify({ reasons: [
            { id: 'business-1', reason: 'It shares a category with Atelier Awa.' },
            { id: 'business-2', reason: 'It is another category match.' },
            { id: 'unknown-business', reason: 'Invented entry.' },
          ], order: ['business-2', 'business-1', 'unknown-business'] }) } }] };
        },
      };
    },
  });

  const rows = await service.explain([
    { id: 'business-1', name: 'New shop', categoryId: '15', reasonType: 'shared_category', similarBusinessNames: ['Atelier Awa'] },
    { id: 'business-2', name: 'Second shop', categoryId: '15', reasonType: 'shared_category', similarBusinessNames: ['Atelier Awa'] },
  ], { userId: 'private-user-id', language: 'en' });
  assert.deepEqual(rows, [
    { id: 'business-1', reason: 'It shares a category with Atelier Awa.', rank: 1 },
    { id: 'business-2', reason: 'It is another category match.', rank: 0 },
  ]);
  assert.equal(JSON.stringify(requestBody).includes('private-user-id'), false);
  assert.equal(JSON.stringify(requestBody).includes('New shop'), true);
});

test('AI provider failures fall back to a safe local explanation', async () => {
  const service = createBusinessRecommendationExplanationService({
    apiKey: 'test-key',
    fetchImpl: async () => { throw new Error('provider unavailable'); },
  });
  const rows = await service.explain([{ id: 'business-1', reasonType: 'recent_business' }], { language: 'fr' });
  assert.match(rows[0].reason, /Recemment publiee/);
});