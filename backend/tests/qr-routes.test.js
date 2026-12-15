'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { app } = require('../server');
const qrRoutes = require('../routes/qrRoutes');

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('QR helpers build app deep links for products and shops', () => {
  assert.equal(
    qrRoutes.buildProductDeepLink('507f1f77bcf86cd799439011', '507f191e810c19729de860ea'),
    'goon://product/507f191e810c19729de860ea?businessId=507f1f77bcf86cd799439011',
  );
  assert.equal(qrRoutes.buildCompanyDeepLink('507f1f77bcf86cd799439011'), 'goon://business/507f1f77bcf86cd799439011');
  assert.equal(qrRoutes.buildProductLandingPath('507f191e810c19729de860ea'), '/qr/p/507f191e810c19729de860ea');
  assert.equal(qrRoutes.buildCompanyLandingPath('507f1f77bcf86cd799439011'), '/qr/b/507f1f77bcf86cd799439011');
});

test('QR landing page uses the phone language, logo fallback and escapes HTML', () => {
  const html = qrRoutes.renderLandingPage({
    title: '<script>alert(1)</script>',
    subtitle: 'Boutique & co',
    appUrl: 'goon://product/abc?businessId=def',
    language: 'en',
  });
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('Boutique &amp; co'));
  assert.ok(html.includes('href="goon://product/abc?businessId=def"'));
  assert.ok(html.includes('Open in GoOn'));
  assert.ok(!html.includes('Ouvrir dans GoOn'));
  assert.ok(html.includes('/qr/assets/goon-logo.png'));
  const frenchHtml = qrRoutes.renderLandingPage({
    title: 'Boutique',
    appUrl: 'goon://business/abc',
    logoUrl: 'https://cdn.example.test/logo.png',
    language: 'fr',
  });
  assert.ok(frenchHtml.includes('Ouvrir dans GoOn'));
  assert.ok(frenchHtml.includes('https://cdn.example.test/logo.png'));
  assert.ok(frenchHtml.includes('onerror='));
});

test('QR landing language follows the phone Accept-Language header', () => {
  const requestWith = (value) => ({ get: (name) => (String(name).toLowerCase() === 'accept-language' ? value : '') });
  assert.equal(qrRoutes.resolveLandingLanguage(requestWith('en-US,en;q=0.9')), 'en');
  assert.equal(qrRoutes.resolveLandingLanguage(requestWith('fr-FR,fr;q=0.9')), 'fr');
  assert.equal(qrRoutes.resolveLandingLanguage(requestWith('')), 'en');
});

test('GoOn fallback logo is served as PNG', async () => {
  const response = await fetch(`${baseUrl}/qr/assets/goon-logo.png`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /image\/png/);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [137, 80, 78, 71]);
});

test('Product QR routes reject unknown IDs without touching data', async () => {
  const qrResponse = await fetch(`${baseUrl}/qr/products/not-an-id/qr`);
  assert.equal(qrResponse.status, 404);
  const pageResponse = await fetch(`${baseUrl}/qr/p/not-an-id`);
  assert.equal(pageResponse.status, 404);
});

test('Shop landing rejects invalid IDs', async () => {
  const response = await fetch(`${baseUrl}/qr/b/not-an-id`);
  assert.equal(response.status, 404);
});
