const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Company = require('../models/company');
const { buildServiceAreaFilter } = require('../utils/serviceAreaFilter');

const {
  decodeDiscoveryCursor,
  createBusinessDiscoveryService,
  defaultServiceRadiusKm,
  encodeDiscoveryCursor,
  isCompanyVisibleInArea,
  isValidCoordinates,
  normalizeCompanyLocationFields,
  normalizeServiceArea,
  parseCoordinatePair,
} = require('../services/companyDiscoveryService');

test('discovery validates coordinate boundaries including zero values', () => {
  assert.equal(isValidCoordinates(0, 0), true);
  assert.equal(isValidCoordinates(90, 180), true);
  assert.equal(isValidCoordinates(-90, -180), true);
  assert.equal(isValidCoordinates(90.1, 0), false);
  assert.equal(isValidCoordinates(0, Number.NaN), false);
  assert.equal(isValidCoordinates(null, null), false);
  assert.equal(isValidCoordinates('', ''), false);
});

test('company model keeps legacy coordinates and GeoJSON point synchronized', async () => {
  const company = new Company({
    name: 'Zero Latitude Shop',
    ownerId: new mongoose.Types.ObjectId(),
    latitude: 0,
    longitude: -96.8,
  });
  await company.validate();
  assert.deepEqual(company.locationPoint.toObject(), { type: 'Point', coordinates: [-96.8, 0] });
  assert.ok(Company.schema.indexes().some(([index]) => index.locationPoint === '2dsphere'));
});

test('location fields are trimmed and bounded, and coordinate pairs preserve zero values', () => {
  assert.deepEqual(normalizeCompanyLocationFields({ city: ' Dallas ', state: 'Texas' }), {
    neighborhood: '',
    city: 'Dallas',
    state: 'Texas',
    country: '',
  });
  assert.deepEqual(parseCoordinatePair('0', '-96.8'), { latitude: 0, longitude: -96.8 });
  assert.equal(parseCoordinatePair('', ''), null);
  assert.throws(() => parseCoordinatePair('32.7', ''), { status: 400 });
  assert.throws(() => normalizeCompanyLocationFields({ country: 'x'.repeat(121) }), { status: 400 });
});

test('local discovery radius defaults by business category and can be configured', () => {
  assert.equal(defaultServiceRadiusKm('2'), 20);
  assert.equal(defaultServiceRadiusKm('34'), 10);
  assert.deepEqual(normalizeServiceArea({ visibilityType: 'local', radiusKm: '18' }, { businessTypeId: '34' }), {
    visibilityType: 'local',
    radiusKm: 18,
    cities: [],
  });
});

test('service area normalizes city lists and rejects missing multi-city coverage', () => {
  assert.deepEqual(normalizeServiceArea({ visibilityType: 'multi_city', cities: 'Dallas, Arlington, Dallas' }), {
    visibilityType: 'multi_city',
    radiusKm: 10,
    cities: ['Dallas', 'Arlington'],
  });
  assert.throws(() => normalizeServiceArea({ visibilityType: 'multi_city', cities: [] }), { status: 400 });
  assert.throws(() => normalizeServiceArea({ visibilityType: 'unknown' }), { status: 400 });
  assert.throws(() => normalizeServiceArea({ visibilityType: 'local', radiusKm: 501 }), { status: 400 });
  assert.throws(() => normalizeServiceArea({ visibilityType: 'city' }), { status: 400 });
  assert.throws(() => normalizeServiceArea({ visibilityType: 'state' }), { status: 400 });
  assert.throws(() => normalizeServiceArea({ visibilityType: 'national' }), { status: 400 });
});

test('service visibility respects local radius, city, state, country and global coverage', () => {
  const company = {
    city: 'Dallas',
    state: 'Texas',
    country: 'United States',
    serviceArea: { visibilityType: 'local', radiusKm: 10 },
  };
  assert.equal(isCompanyVisibleInArea(company, { distanceKm: 8 }), true);
  assert.equal(isCompanyVisibleInArea(company, { distanceKm: 12 }), false);
  assert.equal(isCompanyVisibleInArea({ ...company, serviceArea: { visibilityType: 'city' } }, { city: 'dallas' }), true);
  assert.equal(isCompanyVisibleInArea({ ...company, serviceArea: { visibilityType: 'multi_city', cities: ['Arlington'] } }, { city: 'Arlington' }), true);
  assert.equal(isCompanyVisibleInArea({ ...company, serviceArea: { visibilityType: 'state' } }, { state: 'Texas', country: 'United States' }), true);
  assert.equal(isCompanyVisibleInArea({ ...company, serviceArea: { visibilityType: 'national' } }, { country: 'United States' }), true);
  assert.equal(isCompanyVisibleInArea({ ...company, serviceArea: { visibilityType: 'global' } }, {}), true);
});

test('discovery cursors round-trip valid values and reject malformed IDs', () => {
  const cursor = { createdAt: '2026-01-01T00:00:00.000Z', id: '507f1f77bcf86cd799439011' };
  assert.deepEqual(decodeDiscoveryCursor(encodeDiscoveryCursor(cursor)), cursor);
  assert.equal(decodeDiscoveryCursor('not-a-cursor'), null);
  assert.equal(decodeDiscoveryCursor(encodeDiscoveryCursor({ id: 'not-an-object-id' })), null);
});

test('nearby discovery uses the GeoJSON index and caps results before returning a cursor page', async () => {
  let pipeline;
  const rows = [
    { _id: '507f1f77bcf86cd799439021', name: 'Nearby 1', distanceMeters: 500, distanceKm: 0.5, latitude: 0, longitude: 0.005 },
    { _id: '507f1f77bcf86cd799439022', name: 'Nearby 2', distanceMeters: 800, distanceKm: 0.8, latitude: 0, longitude: 0.008 },
  ];
  const service = createBusinessDiscoveryService({
    companies: {
      aggregate: async (value) => { pipeline = value; return rows; },
      find: () => { throw new Error('nearby lookup must use the geospatial aggregate'); },
    },
  });

  const result = await service.discover({ section: 'nearby', latitude: 0, longitude: 0, limit: 1 });

  assert.equal(pipeline[0].$geoNear.key, 'locationPoint');
  assert.equal(pipeline[0].$geoNear.maxDistance, 25000);
  assert.equal(pipeline.some((stage) => stage.$limit === 2), true);
  assert.equal(result.data.length, 1);
  assert.equal(result.hasMore, true);
  assert.deepEqual(decodeDiscoveryCursor(result.nextCursor), { distanceMeters: 500, id: '507f1f77bcf86cd799439021' });
});

test('new-business discovery is bounded and advances with a keyset cursor', async () => {
  const createdAt = new Date('2026-01-02T00:00:00.000Z');
  const rows = [
    { _id: '507f1f77bcf86cd799439012', name: 'Latest', createdAt },
    { _id: '507f1f77bcf86cd799439011', name: 'Next', createdAt: new Date('2026-01-01T00:00:00.000Z') },
  ];
  let receivedFilter;
  const service = createBusinessDiscoveryService({
    companies: {
      find: (filter) => {
        receivedFilter = filter;
        let limit = rows.length;
        const query = {
          select: () => query,
          sort: () => query,
          limit: (value) => { limit = value; return query; },
          lean: async () => rows.slice(0, limit),
        };
        return query;
      },
    },
  });

  const firstPage = await service.discover({ section: 'new', limit: 1 });
  assert.equal(firstPage.data[0].name, 'Latest');
  assert.equal(firstPage.hasMore, true);

  await service.discover({ section: 'new', limit: 1, cursor: firstPage.nextCursor });
  assert.ok(receivedFilter.$and.some((clause) => clause.$or?.some((part) => part.createdAt)));
});

test('trending discovery ranks public candidate businesses by follower totals', async () => {
  const firstId = '507f1f77bcf86cd799439031';
  const secondId = '507f1f77bcf86cd799439032';
  let followerPipeline;
  let companyFilter;
  const companies = {
    find: (filter) => {
      companyFilter = filter;
      const query = {
        select: () => query,
        lean: async () => [
          { _id: firstId, name: 'Fewer followers', createdAt: new Date('2026-01-02') },
          { _id: secondId, name: 'More followers', createdAt: new Date('2026-01-01') },
        ],
      };
      return query;
    },
  };
  const aggregateResult = [{ _id: secondId, followerCount: 30 }, { _id: firstId, followerCount: 9 }];
  aggregateResult.allowDiskUse = () => aggregateResult;
  const followers = { aggregate: (pipeline) => { followerPipeline = pipeline; return aggregateResult; } };
  const service = createBusinessDiscoveryService({ companies, followers });

  const result = await service.discover({ section: 'trending', limit: 2 });

  assert.equal(followerPipeline.at(-1).$limit, 2000);
  assert.ok(companyFilter.$and.some((clause) => clause._id?.$in?.length === 2));
  assert.deepEqual(result.data.map((company) => company.name), ['More followers', 'Fewer followers']);
  assert.deepEqual(result.data.map((company) => company.followerCount), [30, 9]);
});

test('service area filtering uses indexed local bounds and includes distant regional coverage', () => {
  const filter = buildServiceAreaFilter({ latitude: 32.7, longitude: -97.1, city: 'Arlington', state: 'Texas', country: 'United States' });
  assert.equal(filter.$or[0]['serviceArea.visibilityType'], 'global');
  const local = filter.$or.find((clause) => clause.$and);
  assert.deepEqual(local.$and[1].locationPoint.$geoWithin.$centerSphere[0], [-97.1, 32.7]);
  assert.ok(local.$and[2].$expr.$lte);
  assert.ok(filter.$or.find((clause) => clause['serviceArea.visibilityType'] === 'multi_city')['serviceArea.cities'].test('arlington'));
  assert.ok(filter.$or.find((clause) => clause['serviceArea.visibilityType'] === 'national').country.test('United States'));
  assert.equal(buildServiceAreaFilter({}), null);
  assert.equal(buildServiceAreaFilter({ latitude: null, longitude: null }), null);
});

test('automatic discovery opts into coverage without restricting global text searches', async () => {
  let receivedFilter;
  const service = createBusinessDiscoveryService({ companies: {
    find: (filter) => {
      receivedFilter = filter;
      const query = { select: () => query, sort: () => query, limit: () => query, lean: async () => [] };
      return query;
    },
  } });
  const context = { latitude: 32.7, longitude: -97.1, city: 'Arlington', country: 'United States', respectServiceArea: true };
  await service.discover({ section: 'new', ...context });
  assert.ok(receivedFilter.$and.some((clause) => clause.$or?.some((part) => part['serviceArea.visibilityType'] === 'global')));
  assert.equal(receivedFilter.$and.some((clause) => clause.city), false);
  await service.discover({ section: 'search', query: 'Dallas', ...context, city: '' });
  assert.ok(receivedFilter.$and.some((clause) => clause.$text?.$search === 'Dallas'));
  assert.equal(receivedFilter.$and.some((clause) => clause.$or?.some((part) => part['serviceArea.visibilityType'] === 'global')), false);
});

test('followed discovery requires authentication', async () => {
  await assert.rejects(createBusinessDiscoveryService().discover({ section: 'followed' }), { status: 401 });
});

test('followed discovery is user-scoped and paginated independently of location', async () => {
  let pipeline;
  const emptyQuery = () => { const query = { select: () => query, lean: async () => [] }; return query; };
  const service = createBusinessDiscoveryService({
    companies: { find: emptyQuery }, employees: { find: emptyQuery }, hiddenBusinesses: { find: emptyQuery },
    followers: { aggregate: async (value) => {
      pipeline = value;
      return [
        { _id: '507f1f77bcf86cd799439031', createdAt: new Date('2026-01-02'), company: { _id: '507f1f77bcf86cd799439021', name: 'Far followed shop' } },
        { _id: '507f1f77bcf86cd799439032', createdAt: new Date('2026-01-01'), company: { _id: '507f1f77bcf86cd799439022', name: 'Next shop' } },
      ];
    } },
  });
  const options = { section: 'followed', userId: '507f1f77bcf86cd799439011', city: 'Fort Worth', latitude: 32.7, longitude: -97.1, limit: 1 };
  const first = await service.discover(options);
  assert.equal(String(pipeline[0].$match.userId), options.userId);
  assert.ok(pipeline.some((stage) => stage.$limit === 2));
  assert.equal(first.data[0].name, 'Far followed shop');
  assert.equal(first.hasMore, true);
  const filter = pipeline.find((stage) => stage.$lookup).$lookup.pipeline[0].$match.$and[0];
  assert.equal(filter.$and.some((clause) => clause.city || clause.country), false);
  await service.discover({ ...options, cursor: first.nextCursor });
  assert.ok(pipeline[0].$match.$or);
});

test('remote discovery matches service country rather than the location of the headquarters', async () => {
  let filter;
  const service = createBusinessDiscoveryService({ companies: { find: (value) => {
    filter = value;
    const query = { select: () => query, sort: () => query, limit: () => query, lean: async () => [] };
    return query;
  } } });
  await service.discover({ section: 'remote', city: 'Fort Worth', country: 'United States' });
  const coverage = filter.$and.find((clause) => clause.$or?.some((part) => part['serviceArea.visibilityType'] === 'global'));
  assert.ok(coverage);
  assert.equal(coverage.$or.length, 2);
  assert.ok(coverage.$or[1].country.test('United States'));
  assert.equal(filter.$and.some((clause) => clause.city), false);
});

test('map exploration uses the viewed center rather than the saved service area', async () => {
  let pipeline;
  const service = createBusinessDiscoveryService({ companies: { aggregate: async (value) => { pipeline = value; return []; } } });
  await service.discover({ section: 'map', latitude: 32.8, longitude: -96.8, city: 'Fort Worth', radiusKm: 25 });
  assert.deepEqual(pipeline[0].$geoNear.near.coordinates, [-96.8, 32.8]);
  assert.equal(pipeline.some((stage) => stage.$match?.$expr), false);
  await service.discover({ section: 'nearby', latitude: 32.7, longitude: -97.1, city: 'Fort Worth' });
  assert.equal(pipeline.some((stage) => stage.$match?.$expr), true);
});