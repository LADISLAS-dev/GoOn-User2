const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/marketplaceContact.js'), 'utf8');
const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports });
const { findMarketplaceContactOwner, buildMarketplaceVisitNavigation } = moduleUnderTest.exports;

test('classified contact selects the company owner when available', () => {
  const owner = { _id: 'owner', name: 'Owner' };
  assert.equal(findMarketplaceContactOwner({ requested: true, ownerId: 'owner', currentUserId: 'buyer', users: [{ _id: 'other' }, owner] }), owner);
});

test('classified contact waits for the owner and never opens a self conversation', () => {
  assert.equal(findMarketplaceContactOwner({ requested: true, ownerId: 'owner', currentUserId: 'buyer', users: [] }), null);
  assert.equal(findMarketplaceContactOwner({ requested: true, ownerId: 'owner', currentUserId: 'owner', users: [{ _id: 'owner' }] }), null);
  assert.equal(findMarketplaceContactOwner({ requested: false, ownerId: 'owner', currentUserId: 'buyer', users: [{ _id: 'owner' }] }), null);
});

test('property viewing opens a linked in-person appointment request', () => {
  const params = buildMarketplaceVisitNavigation({ _id: 'listing', listingType: 'property', title: 'Maison', companyId: { _id: 'company' }, location: 'Dakar' }, true);
  assert.equal(params.screen, 'CompanyHome');
  assert.equal(params.params.screen, 'CreateAppointment');
  assert.equal(params.params.params.companyId, 'company');
  assert.equal(params.params.params.marketplaceListingId, 'listing');
  assert.equal(params.params.params.appointmentTitle, 'Visite : Maison');
  assert.equal(params.params.params.appointmentLocation, 'Dakar');
  assert.equal(params.params.params.defaultAppointmentType, 'in_person');
});

test('demo and non-property listings cannot create real viewing requests', () => {
  assert.equal(buildMarketplaceVisitNavigation({ _id: 'demo', companyId: 'company', listingType: 'property', testOnly: true }, false), null);
  assert.equal(buildMarketplaceVisitNavigation({ _id: 'item', companyId: 'company', listingType: 'item' }, false), null);
  assert.equal(buildMarketplaceVisitNavigation({ _id: 'listing', listingType: 'property' }, false), null);
});