const test = require('node:test');
const assert = require('node:assert/strict');
const Company = require('../models/company');
const User = require('../models/User');
const UserHiddenBusiness = require('../models/UserHiddenBusiness');
const admin = require('../services/firebaseAdmin');
const { businessEventEngine } = require('../services/businessEventEngine');

function promiseQuery(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('company validation emits BUSINESS_CREATED exactly on the first public transition', async (context) => {
  const draft = {
    _id: '507f1f77bcf86cd799439011', ownerId: '507f191e810c19729de860ea', name: 'New shop',
    categoryId: '15', categoryIds: ['15'], businessTypeId: 'retail', setupStatus: 'draft', profileValidatedAt: null,
    services: [],
  };
  let companyState = { ...draft };
  context.mock.method(Company, 'findById', () => promiseQuery({ ...companyState }));
  context.mock.method(User, 'findById', () => promiseQuery({ firebaseUid: 'owner-firebase' }));
  context.mock.method(Company, 'findByIdAndUpdate', async (id, update) => {
    companyState = { ...companyState, ...update.$set };
    return { ...companyState };
  });
  const emittedEvents = [];
  context.mock.method(businessEventEngine, 'publish', async (event) => { emittedEvents.push(event); return event; });
  const router = require('../routes/companyRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:id' && layer.route.methods.patch).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await handler({
    user: { uid: 'owner-firebase' },
    params: { id: draft._id },
    body: { setupStatus: 'ready', profileValidatedAt: '2026-11-22T00:00:00.000Z' },
  }, response);

  assert.equal(response.statusCode, undefined);
  assert.equal(response.body.setupStatus, 'ready');
  assert.equal(emittedEvents.length, 1);
  assert.equal(emittedEvents[0].eventType, 'BUSINESS_CREATED');
  assert.equal(emittedEvents[0].eventId, `business:${draft._id}:created-public`);
  assert.equal(String(emittedEvents[0].businessId), draft._id);
  assert.equal(String(emittedEvents[0].userId), draft.ownerId);
  assert.equal(emittedEvents[0].metadata.name, 'New shop');

  const secondResponse = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: draft._id }, body: { name: 'Renamed shop' } }, secondResponse);
  assert.equal(secondResponse.body.name, 'Renamed shop');
  assert.equal(emittedEvents.length, 1);

  const locationResponse = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: draft._id }, body: { location: '12 Main Street' } }, locationResponse);
  assert.equal(locationResponse.body.location, '12 Main Street');
  assert.equal(locationResponse.body.latitude, null);
  assert.equal(locationResponse.body.longitude, null);
  assert.equal(emittedEvents.length, 2);
  assert.equal(emittedEvents[1].eventType, 'BUSINESS_LOCATION_CHANGED');
  assert.equal(emittedEvents[1].metadata.location, '12 Main Street');

  const coordinatesResponse = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: draft._id }, body: { latitude: 0, longitude: -95.3 } }, coordinatesResponse);
  assert.equal(coordinatesResponse.body.latitude, 0);
  assert.equal(coordinatesResponse.body.longitude, -95.3);

  const invalidCoordinatesResponse = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: draft._id }, body: { latitude: 91, longitude: 0 } }, invalidCoordinatesResponse);
  assert.equal(invalidCoordinatesResponse.statusCode, 400);

  const hoursResponse = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user: { uid: 'owner-firebase' }, params: { id: draft._id }, body: { openingHours: 'Mon-Sat, 09:00-18:00' } }, hoursResponse);
  assert.equal(hoursResponse.body.openingHours, 'Mon-Sat, 09:00-18:00');
  assert.equal(emittedEvents.length, 3);
  assert.equal(emittedEvents[2].eventType, 'BUSINESS_HOURS_CHANGED');
  assert.equal(emittedEvents[2].metadata.openingHours, 'Mon-Sat, 09:00-18:00');
});

test('changing the address does not emit media or other unrelated updates', async (context) => {
  let companyState = {
    _id: '507f1f77bcf86cd799439011', ownerId: '507f191e810c19729de860ea', name: 'Shop',
    categoryId: '15', categoryIds: ['15'], setupStatus: 'ready', profileValidatedAt: new Date('2026-01-01'),
    location: 'Old address', openingHours: 'Mon-Fri', deliveryZones: [{ maxDistanceKm: 5 }],
    carouselImages: ['/uploads/cover.jpg'], galleryImages: ['/uploads/photo.jpg'],
  };
  context.mock.method(Company, 'findById', () => ({
    select(fields) {
      const selected = { _id: companyState._id };
      for (const field of fields.split(' ')) {
        if (Object.prototype.hasOwnProperty.call(companyState, field)) selected[field] = companyState[field];
      }
      return Promise.resolve(selected);
    },
  }));
  context.mock.method(User, 'findById', () => promiseQuery({ firebaseUid: 'owner-firebase' }));
  context.mock.method(Company, 'findByIdAndUpdate', async (id, update) => {
    companyState = { ...companyState, ...update.$set };
    return { ...companyState };
  });
  const emittedEvents = [];
  context.mock.method(businessEventEngine, 'publish', async (event) => { emittedEvents.push(event); });
  const router = require('../routes/companyRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/:id' && layer.route.methods.patch).route.stack.at(-1).handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };

  await handler({ user: { uid: 'owner-firebase' }, params: { id: companyState._id }, body: { location: 'New address', logo: '/uploads/logo.jpg' } }, response);
  assert.equal(response.statusCode, undefined);
  assert.deepEqual(emittedEvents.map((event) => event.eventType), ['BUSINESS_LOCATION_CHANGED']);

  emittedEvents.length = 0;
  await handler({ user: { uid: 'owner-firebase' }, params: { id: companyState._id }, body: { galleryImages: ['/uploads/new-photo.jpg'] } }, response);
  assert.deepEqual(emittedEvents.map((event) => event.eventType), ['BUSINESS_MEDIA_UPDATED']);
});

test('nearby companies are public, valid, within five kilometres and ordered by distance', async (context) => {
  let filter;
  let selectedFields;
  context.mock.method(Company, 'find', (queryFilter) => {
    filter = queryFilter;
    const query = promiseQuery([
      { _id: 'far', name: 'Far', latitude: 0.1, longitude: 0 },
      { _id: 'second', name: 'Second', latitude: 0.02, longitude: 0 },
      { _id: 'first', name: 'First', logo: '/uploads/logo.jpg', latitude: 0, longitude: 0 },
      { _id: 'invalid', name: 'Invalid', latitude: null, longitude: null },
    ]);
    query.select = (fields) => { selectedFields = fields; return query; };
    return query;
  });
  const router = require('../routes/companyRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/nearby' && layer.route.methods.get).route.stack[0].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ headers: {}, query: { latitude: '0', longitude: '0' } }, response);
  assert.deepEqual(response.body.data.map((company) => company._id), ['first', 'second']);
  assert.equal(response.body.data[0].distanceKm, 0);
  assert.equal(response.body.data[0].logo, '/uploads/logo.jpg');
  assert.ok(selectedFields.split(' ').includes('logo'));
  assert.ok(filter.$or.some((condition) => condition.setupStatus === 'ready'));
  assert.ok(filter.latitude);

  const invalid = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ headers: {}, query: { latitude: '', longitude: '0' } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('nearby companies exclude businesses hidden by the authenticated user', async (context) => {
  context.mock.method(admin.auth(), 'verifyIdToken', async () => ({ uid: 'firebase-user' }));
  context.mock.method(User, 'findOne', () => promiseQuery({ _id: 'user-1' }));
  context.mock.method(UserHiddenBusiness, 'find', () => promiseQuery([{ companyId: 'hidden-business' }]));
  let filter;
  context.mock.method(Company, 'find', (queryFilter) => { filter = queryFilter; return promiseQuery([]); });
  const router = require('../routes/companyRoutes');
  const handler = router.stack.find((layer) => layer.route?.path === '/nearby' && layer.route.methods.get).route.stack[0].handle;
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ headers: { authorization: 'Bearer test-token' }, query: { latitude: '0', longitude: '0' } }, response);
  assert.equal(response.statusCode, undefined);
  assert.deepEqual(filter._id.$nin, ['hidden-business']);
});