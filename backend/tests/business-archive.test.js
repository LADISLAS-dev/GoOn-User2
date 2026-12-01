const test = require('node:test');
const assert = require('node:assert/strict');
const { planBusinessArchive, planBusinessRestore } = require('../services/businessArchiveService');
const { canDisplayPublicRestaurantMenu, canDisplayPublicRetailCatalog } = require('../services/productService');

test('archiving removes publication markers without modifying the original data and can restore them', () => {
  const validatedAt = new Date('2026-01-01T00:00:00Z');
  const company = { name: 'Shop', setupStatus: 'ready', profileValidatedAt: validatedAt, isDraft: false, isVerified: true };
  const archived = planBusinessArchive(company, 'admin', new Date('2026-02-01T00:00:00Z'));
  assert.equal(archived.setupStatus, 'archived');
  assert.equal(archived.profileValidatedAt, null);
  assert.equal(archived.isDraft, true);
  assert.equal(archived.isVerified, false);
  assert.equal(company.setupStatus, 'ready');
  assert.deepEqual(planBusinessRestore(archived), {
    setupStatus: 'ready', profileValidatedAt: validatedAt, isDraft: false, isVerified: true, archive: null,
  });
});

test('archiving and restoring reject an invalid lifecycle state', () => {
  assert.throws(() => planBusinessArchive({ archive: { archivedAt: new Date() } }, 'admin'), { status: 409 });
  assert.throws(() => planBusinessRestore({}), { status: 409 });
});

test('archived restaurant and retail businesses are not visible through public catalog checks', () => {
  const restaurant = { categoryId: '2', setupStatus: 'ready', profileValidatedAt: new Date() };
  const retail = { categoryId: '12', setupStatus: 'ready', profileValidatedAt: new Date() };
  assert.equal(canDisplayPublicRestaurantMenu({ ...restaurant, ...planBusinessArchive(restaurant, 'admin') }), false);
  assert.equal(canDisplayPublicRetailCatalog({ ...retail, ...planBusinessArchive(retail, 'admin') }), false);
});