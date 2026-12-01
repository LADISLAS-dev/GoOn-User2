const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BusinessPublicEvent = require('../models/BusinessPublicEvent');
const BusinessPublicEventAttendance = require('../models/BusinessPublicEventAttendance');
const BusinessPublicEventView = require('../models/BusinessPublicEventView');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const User = require('../models/User');
const rbacService = require('../services/rbacService');
const businessEventModule = require('../services/businessEventEngine');
const { normalizeBusinessPublicEvent, createBusinessPublicEventService } = require('../services/businessPublicEventService');

function query(value) {
  const promise = Promise.resolve(value);
  promise.select = () => promise;
  promise.lean = () => promise;
  return promise;
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('public event input requires a title and valid ordered dates', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');
  assert.throws(() => normalizeBusinessPublicEvent({ startsAt: '2026-11-23T12:00:00Z' }, { now }), /titre/i);
  assert.throws(() => normalizeBusinessPublicEvent({ title: 'Market', startsAt: '2026-11-23', endsAt: '2026-11-22' }, { now }), /date de fin/i);
  assert.throws(() => normalizeBusinessPublicEvent({ title: 'Market', startsAt: '2026-11-21T12:00:00Z' }, { now }), /passé/i);
  assert.deepEqual(normalizeBusinessPublicEvent({ title: ' Market ', description: '  Open day ', venue: ' Main plaza ', startsAt: '2026-11-23T12:00:00Z' }, { now }), {
    title: 'Market',
    description: 'Open day',
    venue: 'Main plaza',
    imageUrl: '',
    startsAt: new Date('2026-11-23T12:00:00Z'),
    endsAt: null,
  });
  assert.equal(normalizeBusinessPublicEvent({ title: 'Market', startsAt: '2026-11-23T12:00:00Z', imageUrl: 'https://cdn.example.test/event.jpg' }, { now }).imageUrl, 'https://cdn.example.test/event.jpg');
  assert.throws(() => normalizeBusinessPublicEvent({ title: 'Market', startsAt: '2026-11-23T12:00:00Z', imageUrl: 'javascript:alert(1)' }, { now }), /protocole/);
});

test('public event creation uses events:manage and publishes a safe event envelope', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const eventId = new mongoose.Types.ObjectId();
  const startsAt = new Date(Date.now() + (24 * 60 * 60 * 1000)).toISOString();
  let permission;
  let emitted;
  context.mock.method(rbacService, 'resolveCompanyAccess', async (input) => {
    permission = input.permission;
    return { company: { _id: companyId }, user: { _id: userId } };
  });
  context.mock.method(Company, 'findById', () => query({ setupStatus: 'ready', profileValidatedAt: null }));
  context.mock.method(BusinessPublicEvent, 'create', async (values) => ({
    _id: eventId,
    ...values,
  }));
  context.mock.method(businessEventModule.businessEventEngine, 'publish', async (event) => { emitted = event; return event; });

  const router = require('../routes/businessPublicEventRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();
  await handler({
    user: { uid: 'business-user' },
    params: { companyId: String(companyId) },
    body: {
      title: 'Open market',
      description: 'Meet our local makers.',
      venue: 'Main plaza',
      imageUrl: 'https://cdn.example.test/open-market.jpg',
      startsAt,
    },
  }, res);

  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(permission, 'events:manage');
  assert.equal(res.body.data.status, 'published');
  assert.equal(emitted.eventType, 'BUSINESS_EVENT_CREATED');
  assert.equal(emitted.eventId, `public-event:${eventId}:created`);
  assert.equal(emitted.metadata.title, 'Open market');
  assert.equal(emitted.metadata.imageUrl, 'https://cdn.example.test/open-market.jpg');
  assert.equal(Object.hasOwn(emitted.metadata, 'description'), false);
});

test('cancelling a public event publishes one cancellation event', async () => {
  const emitted = [];
  const event = {
    _id: new mongoose.Types.ObjectId(),
    companyId: new mongoose.Types.ObjectId(),
    title: 'Open market',
    startsAt: new Date(Date.now() + 86400000),
    status: 'published',
    async save() { return this; },
  };
  const service = createBusinessPublicEventService({
    events: {},
    eventEngine: { publish: async (item) => { emitted.push(item); } },
  });

  await service.cancel(event, { userId: 'owner-1' });
  await service.cancel(event, { userId: 'owner-1' });
  assert.equal(event.status, 'cancelled');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].eventType, 'BUSINESS_EVENT_CANCELLED');
  assert.equal(emitted[0].metadata.title, 'Open market');
});

test('public event card views are unique per authenticated user and exclude business staff', async (context) => {
  const eventId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  let viewFilter;
  const emittedEvents = [];
  let viewAlreadyRecorded = false;
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(BusinessPublicEvent, 'findOne', () => ({
    select() { return this; },
    lean: async () => ({ _id: eventId, companyId, createdBy: new mongoose.Types.ObjectId() }),
  }));
  context.mock.method(Company, 'findById', () => query({ _id: companyId, ownerId: new mongoose.Types.ObjectId(), setupStatus: 'ready' }));
  context.mock.method(Employee, 'exists', async () => null);
  context.mock.method(BusinessPublicEventView, 'updateOne', async (filter) => {
    viewFilter = filter;
    if (viewAlreadyRecorded) return { upsertedCount: 0 };
    viewAlreadyRecorded = true;
    return { upsertedCount: 1 };
  });
  context.mock.method(businessEventModule.businessEventEngine, 'publish', async (event) => { emittedEvents.push(event); return event; });
  const router = require('../routes/businessPublicEventRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:eventId/view' && layer.route.methods.post).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();

  await handler({ user: { uid: 'customer' }, params: { eventId: String(eventId) } }, res);

  assert.deepEqual(viewFilter, { eventId, userId });
  assert.equal(res.body.counted, true);
  assert.equal(emittedEvents.length, 1);
  assert.equal(emittedEvents[0].eventType, 'BUSINESS_EVENT_VIEWED');
  assert.equal(emittedEvents[0].userId, userId);

  await handler({ user: { uid: 'customer' }, params: { eventId: String(eventId) } }, res);
  assert.equal(emittedEvents.length, 1);
});

test('public event attendance publishes deduplicated interest and cancellation events', async (context) => {
  const eventId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const emittedEvents = [];
  let attendanceAdded = false;
  let attendanceRemoved = false;
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(BusinessPublicEvent, 'findOne', () => ({
    select() { return this; },
    lean: async () => ({ _id: eventId, companyId, createdBy: new mongoose.Types.ObjectId() }),
  }));
  context.mock.method(BusinessPublicEvent, 'findById', () => ({
    select() { return this; },
    lean: async () => ({ _id: eventId, companyId }),
  }));
  context.mock.method(Company, 'findById', () => query({ ownerId: new mongoose.Types.ObjectId() }));
  context.mock.method(Employee, 'exists', async () => null);
  context.mock.method(BusinessPublicEventAttendance, 'updateOne', async () => {
    if (attendanceAdded) return { upsertedCount: 0 };
    attendanceAdded = true;
    return { upsertedCount: 1 };
  });
  context.mock.method(BusinessPublicEventAttendance, 'countDocuments', async () => 1);
  context.mock.method(BusinessPublicEventAttendance, 'find', () => ({
    sort() { return this; },
    limit() { return this; },
    populate() { return this; },
    lean: async () => [],
  }));
  context.mock.method(BusinessPublicEventAttendance, 'deleteOne', async () => {
    if (attendanceRemoved) return { deletedCount: 0 };
    attendanceRemoved = true;
    return { deletedCount: 1 };
  });
  context.mock.method(businessEventModule.businessEventEngine, 'publish', async (event) => {
    emittedEvents.push(event);
    return event;
  });

  const router = require('../routes/businessPublicEventRoutes');
  const attendanceRoute = router.stack.find((layer) => layer.route?.path === '/:eventId/attendance' && layer.route.methods.put).route;
  const attendanceHandler = attendanceRoute.stack[attendanceRoute.stack.length - 1].handle;
  const cancelRoute = router.stack.find((layer) => layer.route?.path === '/:eventId/attendance' && layer.route.methods.delete).route;
  const cancelHandler = cancelRoute.stack[cancelRoute.stack.length - 1].handle;
  const res = response();

  await attendanceHandler({ user: { uid: 'customer' }, params: { eventId: String(eventId) } }, res);
  await attendanceHandler({ user: { uid: 'customer' }, params: { eventId: String(eventId) } }, res);
  await cancelHandler({ user: { uid: 'customer' }, params: { eventId: String(eventId) } }, res);
  await cancelHandler({ user: { uid: 'customer' }, params: { eventId: String(eventId) } }, res);

  assert.deepEqual(emittedEvents.map((event) => event.eventType), [
    'BUSINESS_EVENT_ATTENDED',
    'BUSINESS_EVENT_ATTENDANCE_CANCELLED',
  ]);
  assert.equal(emittedEvents[0].userId, userId);
  assert.equal(emittedEvents[1].userId, userId);
});

test('managed event list includes aggregate unique view counts', async (context) => {
  const companyId = new mongoose.Types.ObjectId();
  const eventId = new mongoose.Types.ObjectId();
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ company: { _id: companyId }, user: { _id: new mongoose.Types.ObjectId() } }));
  context.mock.method(BusinessPublicEvent, 'find', () => ({
    sort() { return this; },
    limit() { return this; },
    lean: async () => [{ _id: eventId, companyId, title: 'Open market' }],
  }));
  context.mock.method(BusinessPublicEventView, 'aggregate', async () => [{ _id: eventId, count: 12 }]);
  const routePath = require.resolve('../routes/businessPublicEventRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/company/:companyId' && layer.route.methods.get).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const res = response();

  await handler({ user: { uid: 'business-owner' }, params: { companyId: String(companyId) } }, res);

  assert.equal(res.body.data[0].viewCount, 12);
});