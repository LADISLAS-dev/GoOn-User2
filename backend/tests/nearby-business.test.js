const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const {
  buildCoordinateFilter,
  createNearbyBusinessService,
  distanceBetweenCoordinatesKm,
  isValidCoordinate,
} = require('../services/nearbyBusinessService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.limit = () => promise;
  promise.lean = () => promise;
  return promise;
}

test('new user preferences enable nearby alerts and background intent by default', () => {
  const user = new User({ firebaseUid: 'firebase-user', name: 'User', email: 'user@example.com' });
  assert.equal(user.notificationPreferences.nearbyBusinessNotifications, true);
  assert.equal(user.notificationPreferences.nearbyBackgroundNotifications, true);
  assert.equal(user.notificationPreferences.nearbyRadiusKm, 1);
});

test('nearby coordinates are bounded and measured with a great-circle distance', () => {
  assert.equal(isValidCoordinate(90, 180), true);
  assert.equal(isValidCoordinate(91, 0), false);
  assert.equal(isValidCoordinate(0, Number.NaN), false);
  assert.ok(Math.abs(distanceBetweenCoordinatesKm(
    { latitude: 0, longitude: 0 },
    { latitude: 0, longitude: 0.01 },
  ) - 1.1119) < 0.01);

  const datelineFilter = buildCoordinateFilter(0, 179.999, 1.5);
  assert.equal(datelineFilter.$and[0].$or.length, 2);
  const halfKilometerFilter = buildCoordinateFilter(0, 0, 0.5);
  assert.ok(halfKilometerFilter.latitude.$lte < buildCoordinateFilter(0, 0, 1).latitude.$lte);
});

test('nearby checks require explicit opt-in and do not query businesses when disabled', async () => {
  let companyQueryCount = 0;
  const service = createNearbyBusinessService({
    users: { findOne: () => query({ _id: 'user-1', notificationPreferences: { nearbyBusinessNotifications: false } }) },
    companies: { find: () => { companyQueryCount += 1; return query([]); } },
    employees: { find: () => query([]) },
    notifications: { notify: async () => assert.fail('disabled proximity check must not notify') },
  });

  const result = await service.checkNearbyBusinesses('firebase-1', { latitude: 0, longitude: 0 });
  assert.deepEqual(result, { checked: 0, notified: 0, skipped: 'disabled' });
  assert.equal(companyQueryCount, 0);
});

test('nearby checks notify the three closest public candidates with a stable daily key', async () => {
  const nearbyCompanies = [
    { _id: 'business-1', name: 'Shop One', latitude: 0.001, longitude: 0 },
    { _id: 'business-2', name: 'Shop Two', latitude: 0.002, longitude: 0 },
    { _id: 'business-3', name: 'Shop Three', latitude: 0.003, longitude: 0 },
    { _id: 'business-4', name: 'Shop Four', latitude: 0.004, longitude: 0 },
    { _id: 'far-business', name: 'Far Shop', latitude: 0.03, longitude: 0 },
  ];
  const sent = [];
  let companyFilter;
  const service = createNearbyBusinessService({
    users: { findOne: () => query({
      _id: 'user-1',
      language: 'fr',
      notificationPreferences: { nearbyBusinessNotifications: true, nearbyRadiusKm: 1, masterEnabled: true, allowGeneral: true },
    }) },
    followers: { find: (filter) => query(filter.notificationsEnabled === false ? [] : [{ companyId: 'business-1' }, { companyId: 'business-2' }]) },
    signals: { find: () => query([
      { businessId: 'business-3', signalType: 'visit', delta: 5 },
      { businessId: 'business-4', signalType: 'product_favorite', delta: 8 },
    ]) },
    employees: { find: () => query([{ companyId: 'managed-business' }]) },
    notificationRecords: { countDocuments: async () => 0 },
    companies: {
      find(filter) {
        if (filter.ownerId === 'user-1') return query([{ _id: 'owned-business' }]);
        companyFilter = filter;
        return query(nearbyCompanies.filter((company) => filter._id.$in.includes(company._id)));
      },
    },
    notifications: { notify: async (notification) => sent.push(notification) },
    now: () => new Date('2026-11-22T13:00:00.000Z'),
  });

  const result = await service.checkNearbyBusinesses('firebase-1', { latitude: 0, longitude: 0 });
  assert.deepEqual(result, { checked: 3, notified: 3 });
  assert.equal(sent.length, 3);
  assert.equal(sent[0].notification.companyId, 'business-1');
  assert.equal(sent[0].notification.type, 'business_nearby');
  assert.equal(sent[0].notification.idempotencyKey, 'nearby:user-1:business-1:2026-11-22');
  assert.match(sent[0].notification.message, /proximite/);
  assert.deepEqual(companyFilter._id.$nin, ['user-1', 'managed-business', 'owned-business']);
  assert.deepEqual(companyFilter._id.$in, ['business-1', 'business-2', 'business-3', 'business-4']);
  assert.equal(companyFilter._id.$in.includes('far-business'), false);
  assert.ok(companyFilter.latitude.$gte < 0);
  assert.equal(Object.hasOwn(sent[0].data, 'latitude'), false);

  sent.length = 0;
  const targetedResult = await service.checkNearbyBusinesses('firebase-1', {
    latitude: 0,
    longitude: 0,
    businessId: 'business-2',
  });
  assert.deepEqual(targetedResult, { checked: 1, notified: 1 });
  assert.deepEqual(companyFilter._id.$in, ['business-2']);
  assert.equal(sent[0].notification.companyId, 'business-2');

  const unrelatedResult = await service.checkNearbyBusinesses('firebase-1', {
    latitude: 0,
    longitude: 0,
    businessId: 'far-business',
  });
  assert.deepEqual(unrelatedResult, { checked: 0, notified: 0, skipped: 'business_not_interested' });
});

test('nearby check rejects invalid coordinates before looking up the user', async () => {
  let userQueryCount = 0;
  const service = createNearbyBusinessService({
    users: { findOne: () => { userQueryCount += 1; return query(null); } },
  });

  await assert.rejects(
    service.checkNearbyBusinesses('firebase-1', { latitude: 100, longitude: 0 }),
    { status: 400 },
  );
  assert.equal(userQueryCount, 0);
});

test('background geofence regions include only interested public businesses and respect the preference', async () => {
  let candidateFilter;
  const service = createNearbyBusinessService({
    users: { findOne: () => query({
      _id: 'user-1',
      notificationPreferences: { nearbyBusinessNotifications: true, nearbyBackgroundNotifications: true, nearbyRadiusKm: 0.5, masterEnabled: true, allowGeneral: true },
    }) },
    followers: { find: (filter) => query(filter.notificationsEnabled === false ? [] : [{ companyId: 'followed-business' }]) },
    signals: { find: () => query([{ businessId: 'visited-business' }]) },
    employees: { find: () => query([]) },
    companies: {
      find(filter) {
        if (filter.ownerId === 'user-1') return query([]);
        candidateFilter = filter;
        return query([{ _id: 'followed-business', latitude: 1, longitude: 2 }]);
      },
    },
  });

  const regions = await service.getNearbyBusinessRegions('firebase-1');
  assert.equal(regions.length, 1);
  assert.equal(regions[0].identifier, 'followed-business');
  assert.equal(regions[0].radius, 500);
  assert.equal(regions[0].notifyOnEnter, true);
  assert.equal(regions[0].notifyOnExit, false);
  assert.deepEqual(candidateFilter._id.$in, ['followed-business', 'visited-business']);
});