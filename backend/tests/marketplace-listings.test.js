const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildPublicListingFilter,
  normalizeMarketplaceListing,
} = require('../services/marketplaceListingService');

test('marketplace listings normalize safe public fields and optional coordinates', () => {
  const listing = normalizeMarketplaceListing({
    title: '  Two bedroom apartment ',
    category: 'Housing',
    listingType: 'property',
    priceMinor: '12500000',
    currency: 'usd',
    coordinates: { latitude: '32.78', longitude: '-96.8' },
    images: ['https://cdn.example.com/one.jpg', 'javascript:alert(1)'],
    status: 'active',
  }, { allowStatus: true });

  assert.equal(listing.title, 'Two bedroom apartment');
  assert.equal(listing.priceMinor, 12500000);
  assert.deepEqual(listing.coordinates, { latitude: 32.78, longitude: -96.8 });
  assert.deepEqual(listing.images, ['https://cdn.example.com/one.jpg']);
  assert.equal(listing.status, 'active');
  assert.ok(listing.publishedAt instanceof Date);
});

test('marketplace listings reject invalid type, price, coordinates, and status', () => {
  assert.throws(() => normalizeMarketplaceListing({ title: 'x', category: 'a', listingType: 'unknown' }), { status: 400 });
  assert.throws(() => normalizeMarketplaceListing({ title: 'x', category: 'a', priceMinor: 1.2 }), { status: 400 });
  assert.throws(() => normalizeMarketplaceListing({ title: 'x', category: 'a', coordinates: { latitude: 95, longitude: 0 } }), { status: 400 });
  assert.throws(() => normalizeMarketplaceListing({ title: 'x', category: 'a', status: 'public' }, { allowStatus: true }), { status: 400 });
});

test('public marketplace search is active-only and escapes user search text', () => {
  const filter = buildPublicListingFilter({ search: 'house.*', category: 'Housing', listingType: 'property' });

  assert.equal(filter.status, 'active');
  assert.equal(filter.category, 'Housing');
  assert.equal(filter.listingType, 'property');
  assert.equal(filter.$or[0].title.source, 'house\\.\\*');
});

test('job details are validated and are not retained on other listings', () => {
  const input = { title: 'Developer', category: 'Technology', listingType: 'job', jobType: 'part_time', workMode: 'remote', salaryPeriod: 'year' };
  const listing = normalizeMarketplaceListing(input);
  assert.equal(listing.jobType, 'part_time');
  assert.equal(listing.workMode, 'remote');
  assert.equal(listing.salaryPeriod, 'year');
  assert.throws(() => normalizeMarketplaceListing({ ...input, workMode: 'anywhere' }), { status: 400 });
  assert.equal(normalizeMarketplaceListing({ ...input, listingType: 'item' }).jobType, '');
});

test('properties support sale and rental terms without affecting other listing types', () => {
  const input = { title: 'House', category: 'Housing', listingType: 'property' };
  assert.equal(normalizeMarketplaceListing({ ...input, propertyTransaction: 'sale' }).propertyTransaction, 'sale');
  const rental = normalizeMarketplaceListing({ ...input, propertyTransaction: 'rent', rentalPeriod: 'month' });
  assert.equal(rental.propertyTransaction, 'rent');
  assert.equal(rental.rentalPeriod, 'month');
  assert.equal(normalizeMarketplaceListing({ ...input, propertyTransaction: 'sale', rentalPeriod: 'month' }).rentalPeriod, '');
  assert.equal(normalizeMarketplaceListing({ ...input, listingType: 'job', propertyTransaction: 'rent' }).propertyTransaction, '');
  assert.throws(() => normalizeMarketplaceListing({ ...input, propertyTransaction: 'exchange' }), { status: 400 });
  assert.throws(() => normalizeMarketplaceListing({ ...input, propertyTransaction: 'rent', rentalPeriod: 'week' }), { status: 400 });
});

test('vehicles support sale and rental terms independently of other categories', () => {
  const input = { title: 'Car', category: 'Vehicles', listingType: 'vehicle' };
  assert.equal(normalizeMarketplaceListing({ ...input, vehicleTransaction: 'sale' }).vehicleTransaction, 'sale');
  const rental = normalizeMarketplaceListing({ ...input, vehicleTransaction: 'rent', rentalPeriod: 'day' });
  assert.equal(rental.vehicleTransaction, 'rent');
  assert.equal(rental.rentalPeriod, 'day');
  assert.equal(normalizeMarketplaceListing({ ...input, listingType: 'item', vehicleTransaction: 'rent', rentalPeriod: 'day' }).rentalPeriod, '');
  assert.throws(() => normalizeMarketplaceListing({ ...input, vehicleTransaction: 'exchange' }), { status: 400 });
});

test('public search can filter property or vehicle sales and rentals', () => {
  assert.equal(buildPublicListingFilter({ listingType: 'property', transaction: 'rent' }).propertyTransaction, 'rent');
  assert.equal(buildPublicListingFilter({ listingType: 'vehicle', transaction: 'sale' }).vehicleTransaction, 'sale');
  assert.equal(buildPublicListingFilter({ listingType: 'job', transaction: 'rent' }).propertyTransaction, undefined);
  assert.equal(buildPublicListingFilter({ listingType: 'property', transaction: 'invalid' }).propertyTransaction, undefined);
});

test('clearing an address removes previously stored map coordinates', () => {
  const MarketplaceListing = require('../models/MarketplaceListing');
  const listing = MarketplaceListing.hydrate({
    _id: '507f1f77bcf86cd799439011', companyId: '507f1f77bcf86cd799439012',
    createdBy: '507f1f77bcf86cd799439013', updatedBy: '507f1f77bcf86cd799439013',
    title: 'House', category: 'Housing', listingType: 'property', coordinates: { latitude: 14, longitude: -17 },
  });
  const input = normalizeMarketplaceListing({ ...listing.toObject(), location: 'New city', coordinates: null });
  Object.assign(listing, input);
  assert.equal(listing.getChanges().$unset.coordinates, 1);
});

test('a validated business can publish every listing category', async (context) => {
  const rbac = require('../services/rbacService');
  const audit = require('../services/auditLogService');
  const MarketplaceListing = require('../models/MarketplaceListing');
  const companyId = '507f1f77bcf86cd799439011';
  context.mock.method(rbac, 'resolveCompanyAccess', async () => ({ company: { _id: companyId, categoryId: '3', setupStatus: 'ready' }, user: { _id: 'owner' }, isOwner: true }));
  context.mock.method(audit, 'logAuditEvent', async () => {});
  const create = context.mock.method(MarketplaceListing, 'create', async (input) => ({ _id: 'listing', ...input }));
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.post).route;
  const handler = route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { params: { companyId }, user: { uid: 'owner' }, body: { title: 'Developer', category: 'Technology', listingType: 'job', status: 'active' } };
  const jobResult = response();
  await handler(request, jobResult);
  assert.equal(jobResult.statusCode, 201);
  assert.equal(jobResult.body.data.listingType, 'job');
  for (const listingType of ['property', 'vehicle', 'service', 'item', 'other']) {
    const result = response();
    await handler({ ...request, body: { ...request.body, listingType } }, result);
    assert.equal(result.statusCode, 201);
    assert.equal(result.body.data.listingType, listingType);
  }
  assert.equal(create.mock.callCount(), 6);
  delete require.cache[routePath];
});

test('a marketplace business can publish property and vehicle rentals with their period', async (context) => {
  const rbac = require('../services/rbacService');
  const audit = require('../services/auditLogService');
  const MarketplaceListing = require('../models/MarketplaceListing');
  const companyId = '507f1f77bcf86cd799439011';
  context.mock.method(rbac, 'resolveCompanyAccess', async () => ({ company: { _id: companyId, categoryId: '7', setupStatus: 'ready' }, user: { _id: 'owner' }, isOwner: true }));
  context.mock.method(audit, 'logAuditEvent', async () => {});
  context.mock.method(MarketplaceListing, 'create', async (input) => ({ _id: 'listing', ...input }));
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.post).route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  for (const [listingType, field, period] of [['property', 'propertyTransaction', 'month'], ['vehicle', 'vehicleTransaction', 'day']]) {
    const result = response();
    await handler({ params: { companyId }, user: { uid: 'owner' }, body: { title: 'Rental', category: 'Rental', listingType, [field]: 'rent', rentalPeriod: period, status: 'active' } }, result);
    assert.equal(result.statusCode, 201);
    assert.equal(result.body.data[field], 'rent');
    assert.equal(result.body.data.rentalPeriod, period);
  }
  delete require.cache[routePath];
});

test('classified publishing still requires management access and a validated profile', async (context) => {
  const rbac = require('../services/rbacService');
  const audit = require('../services/auditLogService');
  const MarketplaceListing = require('../models/MarketplaceListing');
  const companyId = '507f1f77bcf86cd799439011';
  let access = { error: { status: 403, message: 'Permission denied' } };
  context.mock.method(rbac, 'resolveCompanyAccess', async () => access);
  context.mock.method(audit, 'logAuditEvent', async () => {});
  const create = context.mock.method(MarketplaceListing, 'create', async (input) => ({ _id: 'listing', ...input }));
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.post).route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { params: { companyId }, user: { uid: 'user' }, body: { title: 'Desk', category: 'Furniture', listingType: 'item', status: 'active' } };
  const forbidden = response();
  await handler(request, forbidden);
  assert.equal(forbidden.statusCode, 403);
  access = { company: { _id: companyId, categoryId: '3', setupStatus: 'draft' }, user: { _id: 'owner' }, isOwner: true };
  const unvalidated = response();
  await handler(request, unvalidated);
  assert.equal(unvalidated.statusCode, 400);
  assert.equal(create.mock.callCount(), 0);
  const draft = response();
  await handler({ ...request, body: { ...request.body, status: 'draft' } }, draft);
  assert.equal(draft.statusCode, 201);
  delete require.cache[routePath];
});

test('listing image upload checks management permission before receiving files', async (context) => {
  const rbac = require('../services/rbacService');
  const companyId = '507f1f77bcf86cd799439011';
  context.mock.method(rbac, 'resolveCompanyAccess', async () => ({ error: { status: 403, message: 'Permission denied' } }));
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId/image').route;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  let nextCalled = false;
  await route.stack[0].handle({ params: { companyId }, user: { uid: 'user' } }, response, () => { nextCalled = true; });
  assert.equal(response.statusCode, 403);
  assert.equal(nextCalled, false);
  delete require.cache[routePath];
});

test('listing image upload accepts valid images and rejects disguised files', async (context) => {
  const express = require('express');
  const fs = require('fs').promises;
  const rbac = require('../services/rbacService');
  const mediaStorage = require('../services/mediaStorage');
  const companyId = '507f1f77bcf86cd799439011';
  context.mock.method(rbac, 'resolveCompanyAccess', async () => ({ company: { _id: companyId }, isOwner: true }));
  const store = context.mock.method(mediaStorage, 'storeUploadedFile', async (file) => {
    await fs.unlink(file.path);
    return 'https://example.com/listing.png';
  });
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId/image').route;
  const app = express();
  app.post('/company/:companyId/image', (req, res, next) => { req.user = { uid: 'user' }; next(); }, ...route.stack.map((layer) => layer.handle));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const endpoint = `http://127.0.0.1:${server.address().port}/company/${companyId}/image`;
  const form = new FormData();
  form.append('image', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/1xoAAAAASUVORK5CYII=', 'base64')], { type: 'image/png' }), 'photo.png');
  const valid = await fetch(endpoint, { method: 'POST', body: form });
  assert.equal(valid.status, 201);
  assert.equal((await valid.json()).url, 'https://example.com/listing.png');
  const invalidForm = new FormData();
  invalidForm.append('image', new Blob(['not an image'], { type: 'image/png' }), 'fake.png');
  const invalid = await fetch(endpoint, { method: 'POST', body: invalidForm });
  assert.equal(invalid.status, 400);
  assert.equal(store.mock.callCount(), 1);
  delete require.cache[routePath];
});

test('production image upload rejects nonpersistent local storage', async (context) => {
  const mediaStorage = require('../services/mediaStorage');
  const fs = require('fs').promises;
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  context.after(() => {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  });
  context.mock.method(mediaStorage, 'storeUploadedFile', async () => '/uploads/temporary.png');
  const unlink = context.mock.method(fs, 'unlink', async () => {});
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId/image').route;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await route.stack[route.stack.length - 1].handle({ file: { path: '/temporary/image.png' } }, response);
  assert.equal(response.statusCode, 503);
  assert.equal(unlink.mock.callCount(), 1);
  delete require.cache[routePath];
});

test('individual listings are public only when their business is validated', async (context) => {
  const MarketplaceListing = require('../models/MarketplaceListing');
  const listingId = '507f1f77bcf86cd799439011';
  let company = { _id: 'company', name: 'Business', categoryId: '3', setupStatus: 'ready' };
  context.mock.method(MarketplaceListing, 'findOne', () => ({ select() { return this; }, populate() { return this; }, async lean() { return { _id: listingId, listingType: 'vehicle', companyId: company }; } }));
  const router = require('../routes/marketplaceRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/public/listing/:listingId').route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const visible = response();
  await handler({ params: { listingId } }, visible);
  assert.equal(visible.body.success, true);
  assert.equal(visible.body.data.listingType, 'vehicle');
  company = { ...company, setupStatus: 'draft' };
  const hidden = response();
  await handler({ params: { listingId } }, hidden);
  assert.equal(hidden.statusCode, 404);
});

test('viewing requests are scoped to one property and require appointment permissions', async (context) => {
  const rbac = require('../services/rbacService');
  const MarketplaceListing = require('../models/MarketplaceListing');
  const Appointment = require('../models/Appointment');
  const listingId = '507f1f77bcf86cd799439011';
  const companyId = '507f1f77bcf86cd799439012';
  context.mock.method(MarketplaceListing, 'findOne', () => ({ select() { return this; }, async lean() { return { _id: listingId, companyId }; } }));
  let allowed = false;
  context.mock.method(rbac, 'resolveCompanyAccess', async ({ permission }) => {
    assert.equal(permission, 'appointments:read');
    return allowed ? { isOwner: true } : { error: { status: 403, message: 'Forbidden' } };
  });
  let capturedFilter;
  const find = context.mock.method(Appointment, 'find', (filter) => {
    capturedFilter = filter;
    return { select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, async lean() { return []; } };
  });
  context.mock.method(Appointment, 'countDocuments', async () => 0);
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/:listingId/viewings').route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { params: { listingId }, query: {}, user: { uid: 'user' } };
  const denied = response();
  await handler(request, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(find.mock.callCount(), 0);
  allowed = true;
  const success = response();
  await handler(request, success);
  assert.deepEqual(capturedFilter, { companyId, marketplaceListingId: listingId });
  assert.equal(success.body.capabilities.canManage, true);
  delete require.cache[routePath];
});

test('listing views count a signed-in visitor once and exclude the owner and employees', async (context) => {
  const User = require('../models/User');
  const Employee = require('../models/Employee');
  const Company = require('../models/company');
  const MarketplaceListing = require('../models/MarketplaceListing');
  const MarketplaceListingView = require('../models/MarketplaceListingView');
  const listingId = '507f1f77bcf86cd799439011';
  const companyId = '507f1f77bcf86cd799439012';
  let userId = 'visitor';
  let employee = false;
  let existing = false;
  const query = (value) => ({ select() { return this; }, async lean() { return value; } });
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(MarketplaceListing, 'findOne', () => query({ _id: listingId, companyId, createdBy: 'creator' }));
  context.mock.method(Company, 'findById', () => query({ ownerId: 'owner', setupStatus: 'ready' }));
  context.mock.method(Employee, 'exists', async () => employee);
  const update = context.mock.method(MarketplaceListingView, 'updateOne', async () => { const upsertedCount = existing ? 0 : 1; existing = true; return { upsertedCount }; });
  const router = require('../routes/marketplaceRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/:listingId/view').route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { params: { listingId }, user: { uid: 'uid' } };
  const first = response();
  await handler(request, first);
  assert.equal(first.body.counted, true);
  const repeated = response();
  await handler(request, repeated);
  assert.equal(repeated.body.counted, false);
  userId = 'owner';
  const owner = response();
  await handler(request, owner);
  assert.equal(owner.body.counted, false);
  userId = 'staff';
  employee = true;
  const staff = response();
  await handler(request, staff);
  assert.equal(staff.body.counted, false);
  assert.equal(update.mock.callCount(), 2);
});

test('listing view totals are returned only through authorized company listings', async (context) => {
  const rbac = require('../services/rbacService');
  const MarketplaceListing = require('../models/MarketplaceListing');
  const MarketplaceListingView = require('../models/MarketplaceListingView');
  const companyId = '507f1f77bcf86cd799439011';
  const listingId = '507f1f77bcf86cd799439012';
  let allowed = false;
  context.mock.method(rbac, 'resolveCompanyAccess', async () => allowed ? { company: { _id: companyId }, isOwner: true } : { error: { status: 403, message: 'Forbidden' } });
  context.mock.method(MarketplaceListing, 'find', () => ({ sort() { return this; }, skip() { return this; }, limit() { return this; }, async lean() { return [{ _id: listingId }]; } }));
  context.mock.method(MarketplaceListing, 'countDocuments', async () => 1);
  const aggregate = context.mock.method(MarketplaceListingView, 'aggregate', async () => [{ _id: listingId, count: 3 }]);
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const handler = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.get).route.stack[0].handle;
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });
  const request = { params: { companyId }, query: {}, user: { uid: 'user' } };
  const denied = response();
  await handler(request, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(aggregate.mock.callCount(), 0);
  allowed = true;
  const success = response();
  await handler(request, success);
  assert.equal(success.body.data[0].viewCount, 3);
  delete require.cache[routePath];
});

test('publication view cleanup removes user and company view records', async (context) => {
  const MarketplaceListingView = require('../models/MarketplaceListingView');
  const BusinessPublicEventView = require('../models/BusinessPublicEventView');
  const PublicationView = require('../models/PublicationView');
  const { removePublicationViews } = require('../services/publicationViewCleanup');
  const expected = { $or: [{ userId: 'user' }, { companyId: { $in: ['company'] } }] };
  const listingDelete = context.mock.method(MarketplaceListingView, 'deleteMany', async () => ({}));
  const eventDelete = context.mock.method(BusinessPublicEventView, 'deleteMany', async () => ({}));
  const publicationDelete = context.mock.method(PublicationView, 'deleteMany', async () => ({}));
  await removePublicationViews({ userId: 'user', companyIds: ['company'] });
  assert.deepEqual(listingDelete.mock.calls[0].arguments[0], expected);
  assert.deepEqual(eventDelete.mock.calls[0].arguments[0], expected);
  assert.deepEqual(publicationDelete.mock.calls[0].arguments[0], { $or: [...expected.$or, { ownerId: 'user' }] });
});

test('public search combines text search with validated company visibility', async (context) => {
  const Company = require('../models/company');
  const MarketplaceListing = require('../models/MarketplaceListing');
  const marketplaceId = '507f1f77bcf86cd799439011';
  const businessId = '507f1f77bcf86cd799439012';
  const companies = [{ _id: marketplaceId, categoryId: '7' }, { _id: businessId, categoryId: '3' }];
  context.mock.method(Company, 'find', () => ({ select() { return this; }, async lean() { return companies; } }));
  let capturedFilter;
  context.mock.method(MarketplaceListing, 'find', (filter) => {
    capturedFilter = filter;
    return { select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, async lean() { return []; } };
  });
  context.mock.method(MarketplaceListing, 'countDocuments', async () => 0);
  const router = require('../routes/marketplaceRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/public' && layer.route.methods.get).route.stack[0].handle;
  const result = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ query: { search: 'developer' } }, result);
  assert.equal(result.body.success, true);
  assert.equal(capturedFilter.$or[0].title.source, 'developer');
  assert.deepEqual(capturedFilter.$and[0], { companyId: { $in: [marketplaceId, businessId] } });
});
test('real listings expire after a reasonable time and public filters hide expired ones', () => {
  const {
    activeListingExpiryFilter,
    computeListingExpiry,
    getListingDurationDays,
    isListingExpired,
  } = require('../services/marketplaceListingService');
  const publishedAt = new Date('2026-01-01T00:00:00.000Z');
  assert.equal(getListingDurationDays('property'), 60);
  assert.equal(getListingDurationDays('job'), 30);
  assert.equal(computeListingExpiry('property', publishedAt).toISOString(), '2026-03-02T00:00:00.000Z');
  assert.equal(computeListingExpiry('vehicle', publishedAt).toISOString(), '2026-01-31T00:00:00.000Z');
  assert.equal(isListingExpired({ expiresAt: new Date('2025-12-31T00:00:00.000Z') }, Date.parse('2026-01-01T00:00:00.000Z')), true);
  assert.equal(isListingExpired({ expiresAt: new Date('2026-06-01T00:00:00.000Z') }, Date.parse('2026-01-01T00:00:00.000Z')), false);
  assert.equal(isListingExpired({ expiresAt: null }), false);

  const active = normalizeMarketplaceListing({ title: 'Job', category: 'IT', listingType: 'job', status: 'active' }, { allowStatus: true });
  assert.equal(Math.round((active.expiresAt.getTime() - active.publishedAt.getTime()) / 86400000), 30);
  const draft = normalizeMarketplaceListing({ title: 'Job', category: 'IT', listingType: 'job', status: 'draft' }, { allowStatus: true });
  assert.equal(draft.expiresAt, null);

  const filter = buildPublicListingFilter({ search: 'desk' });
  assert.equal(filter.status, 'active');
  assert.ok(Array.isArray(filter.$and) && filter.$and.some((clause) => Array.isArray(clause.$or)
    && clause.$or.some((part) => part.expiresAt && part.expiresAt.$gt instanceof Date)));
  assert.equal(filter.$or[0].title.source, 'desk');
  assert.ok(activeListingExpiryFilter(new Date('2026-01-01T00:00:00.000Z')).$or.some((part) => part.expiresAt === null));
});

test('marketplace expiry reminder copy is localized', () => {
  const { buildExpiryReminderCopy, REMINDER_DAYS_BEFORE } = require('../services/marketplaceExpiryReminderService');
  assert.equal(REMINDER_DAYS_BEFORE, 3);
  const fr = buildExpiryReminderCopy('fr', 'Commercial terrain');
  const en = buildExpiryReminderCopy('en', 'Sales rep');
  assert.match(fr.message, /Commercial terrain/);
  assert.match(fr.message, /3 jours/);
  assert.match(en.message, /Sales rep/);
  assert.match(en.message, /3 days/);
  assert.match(fr.title, /Annonce/);
  assert.match(en.title, /Listing/);
});
