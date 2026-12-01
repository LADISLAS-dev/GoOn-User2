const test = require('node:test');
const assert = require('node:assert/strict');
const { buildEmailPayload, sendEmailBatch } = require('../services/emailTransportService');

test('email payload escapes recipient names and message content', () => {
  const payload = buildEmailPayload({
    from: 'GoOn <updates@example.com>',
    recipient: { name: '<script>alert(1)</script>', email: 'user@example.com' },
    subject: 'News',
    message: 'Hello <b>there</b>',
  });

  assert.deepEqual(payload.to, ['user@example.com']);
  assert.equal(payload.subject, 'News');
  assert.match(payload.html, /&lt;script&gt;/);
  assert.match(payload.html, /Hello &lt;b&gt;there&lt;\/b&gt;/);
  assert.doesNotMatch(payload.html, /<script>/);
});

test('email payload embeds images and exposes videos as safe links', () => {
  const image = buildEmailPayload({
    from: 'GoOn <updates@example.com>',
    recipient: { email: 'user@example.com' },
    subject: 'Image campaign',
    message: 'New offer',
    mediaUrl: 'https://cdn.example.com/promo.jpg',
    mediaType: 'image',
  });
  const video = buildEmailPayload({
    from: 'GoOn <updates@example.com>',
    recipient: { email: 'user@example.com' },
    subject: 'Video campaign',
    message: 'Watch this',
    mediaUrl: 'https://cdn.example.com/promo.mp4?source=goon',
    mediaType: 'video',
  });

  assert.match(image.html, /<img src="https:\/\/cdn\.example\.com\/promo\.jpg"/);
  assert.match(video.html, /href="https:\/\/cdn\.example\.com\/promo\.mp4\?source=goon"/);
  assert.match(video.text, /Regarder la vidéo : https:\/\/cdn\.example\.com\/promo\.mp4/);
});

test('email batch requires provider configuration before making network requests', async () => {
  let called = false;
  await assert.rejects(
    sendEmailBatch([{ email: 'user@example.com' }], {
      apiKey: '',
      from: '',
      fetchImpl: async () => { called = true; },
    }),
    { status: 503 },
  );
  assert.equal(called, false);
});

test('email batches send separately addressed messages through Resend', async () => {
  let request;
  const result = await sendEmailBatch([
    { name: 'User One', email: 'one@example.com' },
    { name: 'Pro Two', email: 'two@example.com' },
  ], {
    apiKey: 'test-key',
    from: 'GoOn <updates@example.com>',
    subject: 'Platform news',
    message: 'An update for you.',
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ data: [{ id: 'mail-1' }, { id: 'mail-2' }] }) };
    },
  });

  assert.equal(request.body.length, 2);
  assert.deepEqual(request.body.map((email) => email.to), [['one@example.com'], ['two@example.com']]);
  assert.equal(request.body[0].subject, 'Platform news');
  assert.equal(request.body[1].text, 'Bonjour Pro Two,\n\nAn update for you.');
  assert.equal(result.sentCount, 2);
  assert.equal(result.failedCount, 0);
});

test('local upload URLs require a public API base for email delivery', async () => {
  await assert.rejects(
    sendEmailBatch([{ email: 'user@example.com' }], {
      apiKey: 'test-key',
      from: 'GoOn <updates@example.com>',
      subject: 'Video',
      message: 'See this',
      mediaUrl: '/uploads/promo.mp4',
      mediaType: 'video',
      publicApiUrl: '',
      fetchImpl: async () => { throw new Error('must not fetch'); },
    }),
    { status: 503 },
  );

  let requestBody;
  await sendEmailBatch([{ email: 'user@example.com' }], {
    apiKey: 'test-key',
    from: 'GoOn <updates@example.com>',
    subject: 'Video',
    message: 'See this',
    mediaUrl: '/uploads/promo.mp4',
    mediaType: 'video',
    publicApiUrl: 'https://api.example.com',
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({ data: [{ id: 'mail-1' }] }) };
    },
  });
  assert.match(requestBody[0].html, /https:\/\/api\.example\.com\/uploads\/promo\.mp4/);
});