const test = require('node:test');
const assert = require('node:assert/strict');

const {
  BUSINESS_DESIGN_PRESET_IDS,
  normalizeBusinessDesignPresetId,
  recommendBusinessDesignPresetId,
} = require('../services/businessDesignService');
const Company = require('../models/company');

test('business design recommendations are mapped to known business types', () => {
  assert.equal(recommendBusinessDesignPresetId('2'), 'market');
  assert.equal(recommendBusinessDesignPresetId('28'), 'atelier');
  assert.equal(recommendBusinessDesignPresetId('4'), 'wellness');
  assert.equal(recommendBusinessDesignPresetId('unknown'), 'signature');
});

test('business design preset selection only accepts known identifiers', () => {
  assert.equal(normalizeBusinessDesignPresetId('studio'), 'studio');
  assert.equal(normalizeBusinessDesignPresetId('untrusted-color-payload'), 'signature');
  assert.deepEqual(BUSINESS_DESIGN_PRESET_IDS, ['signature', 'studio', 'market', 'atelier', 'wellness', 'editorial']);
});

test('company design preset defaults safely and rejects arbitrary values', () => {
  const ownerId = '507f1f77bcf86cd799439011';
  const legacyCompany = new Company({ name: 'Legacy', ownerId });
  const styledCompany = new Company({ name: 'Studio', ownerId, designPresetId: 'studio' });
  const invalidCompany = new Company({ name: 'Invalid', ownerId, designPresetId: 'custom-css' });

  assert.equal(legacyCompany.designPresetId, 'signature');
  assert.equal(styledCompany.validateSync(), undefined);
  assert.ok(invalidCompany.validateSync().errors.designPresetId);
});