const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildCompanyEmbeddingText,
  cosineSimilarity,
  normalizeBookingAssistantResult,
  normalizeCampaignPlan,
  normalizePricingHoursSuggestions,
  normalizeRequestSummaries,
  normalizeReviewReply,
  rankByCosine,
  rankCompaniesByText,
  selectOpenSlots,
} = require('../services/aiBusinessSuiteService');
const {
  resolveAiProviders,
  requestEmbeddings,
  NVIDIA_EMBEDDING_BASE_URL,
  NVIDIA_EMBEDDING_MODEL,
} = require('../services/aiProviderService');

test('review reply is trimmed, bounded and rejected when empty', () => {
  assert.deepEqual(normalizeReviewReply({ reply: '  Merci   beaucoup ! ' }), { reply: 'Merci beaucoup !' });
  assert.equal(normalizeReviewReply({ reply: 'x'.repeat(700) }).reply.length, 500);
  assert.throws(() => normalizeReviewReply({ reply: '   ' }), { status: 502 });
  assert.throws(() => normalizeReviewReply({}), { status: 502 });
});

test('request summaries keep only real source ids and valid priorities', () => {
  const sources = [
    { id: 'a1', kind: 'appointment', title: 'Coupe', client: 'Awa' },
    { id: 'o1', kind: 'order', title: 'Commande 12', client: 'Paul' },
  ];
  const result = normalizeRequestSummaries({
    items: [
      { id: 'a1', summary: 'Demande de coupe demain.', nextAction: 'Confirmer le créneau.', priority: 'high' },
      { id: 'o1', summary: 'Commande payée à préparer.', nextAction: 'Préparer le colis.', priority: 'urgent' },
      { id: 'invented', summary: 'Ne doit pas passer.', nextAction: 'Rien.', priority: 'high' },
      { id: 'a1', summary: 'Doublon ignoré.', nextAction: 'Rien.' },
    ],
  }, sources);

  assert.deepEqual(result.items, [
    {
      id: 'a1',
      kind: 'appointment',
      title: 'Coupe',
      client: 'Awa',
      summary: 'Demande de coupe demain.',
      nextAction: 'Confirmer le créneau.',
      priority: 'high',
    },
    {
      id: 'o1',
      kind: 'order',
      title: 'Commande 12',
      client: 'Paul',
      summary: 'Commande payée à préparer.',
      nextAction: 'Préparer le colis.',
      priority: 'normal',
    },
  ]);
});

test('pricing and hours suggestions drop invalid values and keep a clean week', () => {
  const result = normalizePricingHoursSuggestions({
    services: [
      { name: ' Coupe homme ', description: ' Coupe simple ', suggestedPrice: '25.5', currency: 'usd', durationMinutes: 30 },
      { name: 'Prix negatif', suggestedPrice: -4, durationMinutes: 0 },
      { name: '' },
    ],
    hours: [
      { day: 'Monday', open: '09:00', close: '18:00' },
      { day: 'tuesday', open: '18:00', close: '09:00' },
      { day: 'wednesday', closed: true },
      { day: 'sunday', open: 'bad', close: '17:00' },
      { day: 'funday', open: '09:00', close: '10:00' },
    ],
    tips: ['Soignez les photos.', 'Soignez les photos.', 'x'.repeat(300)],
  });

  assert.deepEqual(result.services, [
    { name: 'Coupe homme', description: 'Coupe simple', suggestedPrice: 25.5, currency: 'USD', durationMinutes: 30 },
    { name: 'Prix negatif', description: '', suggestedPrice: null, currency: '', durationMinutes: null },
  ]);
  assert.deepEqual(result.hours, [
    { day: 'monday', closed: false, open: '09:00', close: '18:00' },
    { day: 'tuesday', closed: true, open: '', close: '' },
    { day: 'wednesday', closed: true, open: '', close: '' },
    { day: 'sunday', closed: true, open: '', close: '' },
  ]);
  assert.equal(result.tips.length, 2);
  assert.equal(result.tips[1].length, 180);
});

test('campaign plan accepts only allowed channels and requires a headline', () => {
  const result = normalizeCampaignPlan({
    ideas: [
      { channel: 'Instagram', audience: 'Clients locaux', objective: 'Plus de réservations', headline: 'Réservez cette semaine', note: 'Publiez mardi matin.' },
      { channel: 'tiktok', audience: 'Jeunes', objective: 'Notoriété', headline: 'Invalide' },
      { channel: 'email', audience: '', objective: 'Fidélité', headline: 'Invalide' },
      { channel: 'whatsapp', audience: 'Anciens clients', objective: 'Retour', headline: 'Une petite attention', note: '' },
    ],
  });

  assert.deepEqual(result.ideas, [
    { channel: 'instagram', audience: 'Clients locaux', objective: 'Plus de réservations', headline: 'Réservez cette semaine', note: 'Publiez mardi matin.' },
    { channel: 'whatsapp', audience: 'Anciens clients', objective: 'Retour', headline: 'Une petite attention', note: '' },
  ]);
  assert.throws(() => normalizeCampaignPlan({ ideas: [{ channel: 'tiktok', audience: 'x', objective: 'y', headline: 'z' }] }), { status: 502 });
});

test('semantic ranking scores companies and text fallback filters non matches', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1], [1, 0]), 0);

  const companies = [
    { name: 'Chaise Prestige', description: 'Location de chaises', services: [{ name: 'Chaises' }] },
    { name: 'Salon Awa', description: 'Coiffure afro', services: [{ name: 'Tresses' }] },
  ];
  const ranked = rankByCosine([1, 1], [
    { company: companies[0], vector: [1, 0] },
    { company: companies[1], vector: [0, 1] },
  ]);
  assert.equal(ranked[0].score, 0.7071);

  const textRanked = rankCompaniesByText('location chaises', companies, 5);
  assert.equal(textRanked.length, 1);
  assert.equal(textRanked[0].company.name, 'Chaise Prestige');
  assert.match(buildCompanyEmbeddingText(companies[0]), /Location de chaises/);
});

test('open slots keep only available slots and booking assistant ignores invented slots', () => {
  const days = [
    { date: '2026-12-18', weekday: 'friday', closed: false, slots: [
      { start: '2026-12-18T15:00:00.000Z', end: '2026-12-18T16:00:00.000Z', available: false },
      { start: '2026-12-18T16:00:00.000Z', end: '2026-12-18T17:00:00.000Z', available: true },
    ] },
    { date: '2026-12-19', weekday: 'saturday', closed: true, slots: [
      { start: '2026-12-19T15:00:00.000Z', available: true },
    ] },
    { date: '2026-12-20', weekday: 'sunday', closed: false, slots: [
      { start: '2026-12-20T15:00:00.000Z', end: '2026-12-20T16:00:00.000Z', available: true },
      { start: '2026-12-20T16:00:00.000Z', end: '2026-12-20T17:00:00.000Z', available: true },
    ] },
  ];
  const slots = selectOpenSlots(days, 2);
  assert.deepEqual(slots.map((slot) => slot.id), ['2026-12-18T16:00:00.000Z', '2026-12-20T15:00:00.000Z']);

  const result = normalizeBookingAssistantResult({
    answer: 'Je vous propose vendredi à 16 h.',
    slotIds: ['2026-12-18T16:00:00.000Z', 'invented-slot', '2026-12-18T16:00:00.000Z'],
  }, slots);
  assert.equal(result.answer, 'Je vous propose vendredi à 16 h.');
  assert.deepEqual(result.suggestedSlots.map((slot) => slot.id), ['2026-12-18T16:00:00.000Z']);
  assert.throws(() => normalizeBookingAssistantResult({ answer: '', slotIds: [] }, slots), { status: 502 });
});

test('embeddings require NVAPI_KEY and use the NVIDIA embeddings endpoint', async () => {
  await assert.rejects(
    requestEmbeddings({ input: ['test'], env: {} }),
    (error) => {
      assert.deepEqual(error.failures, [{ provider: 'nvidia', status: 0, code: 'missing_key' }]);
      return true;
    }
  );

  let captured;
  const fetchImpl = async (url, request) => {
    captured = { url, authorization: request.headers.Authorization, body: JSON.parse(request.body) };
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          data: [
            { index: 1, embedding: [0, 1] },
            { index: 0, embedding: [1, 0] },
          ],
        };
      },
    };
  };
  const vectors = await requestEmbeddings({
    input: ['first', 'second'],
    inputType: 'passage',
    env: { NVAPI_KEY: 'nvapi-test-key' },
    fetchImpl,
  });

  assert.deepEqual(vectors, [[1, 0], [0, 1]]);
  assert.equal(captured.url, NVIDIA_EMBEDDING_BASE_URL);
  assert.equal(captured.authorization, 'Bearer nvapi-test-key');
  assert.equal(captured.body.model, NVIDIA_EMBEDDING_MODEL);
  assert.equal(captured.body.input_type, 'passage');
  assert.deepEqual(captured.body.input, ['first', 'second']);

  assert.equal(resolveAiProviders({ NVAPI_KEY: 'nvapi-test-key' })[0].name, 'nvidia');
});
