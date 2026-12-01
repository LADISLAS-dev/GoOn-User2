const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeMarketplaceApplication } = require('../services/marketplaceApplicationService');
const MarketplaceListing = require('../models/MarketplaceListing');
const MarketplaceApplication = require('../models/MarketplaceApplication');
const User = require('../models/User');
const Company = require('../models/company');
const Employee = require('../models/Employee');

function query(value) {
  const result = Promise.resolve(value);
  result.select = () => result;
  result.lean = () => result;
  return result;
}

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('application contact details are normalized', () => {
  assert.deepEqual(normalizeMarketplaceApplication({ name: ' Jane Doe ', email: ' JANE@example.com ', phone: ' 123456 ', message: ' Hello ' }), {
    name: 'Jane Doe', email: 'jane@example.com', phone: '123456', message: 'Hello',
  });
});

test('application requires valid contact details and limits message length', () => {
  for (const input of [
    { email: 'jane@example.com', phone: '123' },
    { name: 'Jane', email: 'invalid', phone: '123' },
    { name: 'Jane', email: 'jane@example.com' },
    { name: 'Jane', email: 'jane@example.com', phone: '123', message: 'x'.repeat(2001) },
  ]) assert.throws(() => normalizeMarketplaceApplication(input), { status: 400 });
});

test('only authorized company members can access job applications', async (context) => {
  const listingId = '507f1f77bcf86cd799439011';
  const companyId = '507f1f77bcf86cd799439012';
  const ownerId = '507f1f77bcf86cd799439013';
  const userId = '507f1f77bcf86cd799439014';
  context.mock.method(MarketplaceListing, 'findOne', () => query({ _id: listingId, companyId, listingType: 'job' }));
  context.mock.method(User, 'findOne', () => query({ _id: userId }));
  context.mock.method(Company, 'findById', () => query({ _id: companyId, ownerId }));
  context.mock.method(Employee, 'findOne', () => ({ populate: async () => null }));
  const findApplications = context.mock.method(MarketplaceApplication, 'find', () => { throw new Error('Unauthorized query'); });
  const router = require('../routes/marketplaceRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:listingId/applications' && layer.route.methods.get).route;
  const request = { params: { listingId }, user: { uid: 'other-user' } };
  const result = response();
  let nextCalled = false;
  await route.stack[0].handle(request, result, () => { nextCalled = true; });
  assert.equal(result.statusCode, 403);
  assert.equal(nextCalled, false);
  assert.equal(findApplications.mock.callCount(), 0);
});

test('employer application list is scoped to the listing and paginated', async (context) => {
  const listingId = '507f1f77bcf86cd799439011';
  const calls = [];
  const chain = {
    select(value) { calls.push(['select', value]); return this; },
    sort(value) { calls.push(['sort', value]); return this; },
    skip(value) { calls.push(['skip', value]); return this; },
    limit(value) { calls.push(['limit', value]); return this; },
    async lean() { return [{ name: 'Jane' }]; },
  };
  context.mock.method(MarketplaceApplication, 'find', (filter) => { calls.push(['find', filter]); return chain; });
  context.mock.method(MarketplaceApplication, 'countDocuments', async () => 55);
  const router = require('../routes/marketplaceRoutes');
  const route = router.stack.find((layer) => layer.route?.path === '/:listingId/applications' && layer.route.methods.get).route;
  const result = response();
  await route.stack[1].handle({ applicationListing: { _id: listingId }, query: { page: '2', limit: '50' } }, result);
  assert.deepEqual(calls[0], ['find', { listingId }]);
  assert.ok(calls.some(([method, value]) => method === 'select' && value === '-applicantUid'));
  assert.ok(calls.some(([method, value]) => method === 'skip' && value === 50));
  assert.deepEqual(result.body.pagination, { page: 2, limit: 50, total: 55, pages: 2 });
});

test('resume validation checks actual file contents', () => {
  const { validatePrivateDocumentFile } = require('../services/businessDocumentService');
  assert.equal(validatePrivateDocumentFile({ originalName: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }).format, 'pdf');
  assert.throws(() => validatePrivateDocumentFile({ originalName: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') }), { status: 400 });
});

test('account and company cleanup removes private resumes before application records', async (context) => {
  const { removeMarketplaceApplications } = require('../services/marketplaceApplicationService');
  const mediaStorage = require('../services/mediaStorage');
  const calls = [];
  context.mock.method(MarketplaceApplication, 'find', (filter) => {
    assert.deepEqual(filter, { $or: [{ applicantUid: 'candidate' }, { companyId: { $in: ['company'] } }] });
    return query([{ _id: 'application', resumePublicId: 'private/resume' }]);
  });
  context.mock.method(mediaStorage, 'removePrivateDocument', async (id) => { calls.push(id); });
  context.mock.method(MarketplaceApplication, 'deleteOne', async (filter) => { calls.push(filter._id); });
  assert.equal(await removeMarketplaceApplications({ applicantUid: 'candidate', companyIds: ['company'] }), 1);
  assert.deepEqual(calls, ['private/resume', 'application']);
});

test('job application alerts the owner and an authorized publisher without exposing applicant details', async (context) => {
  const { notifyMarketplaceApplication } = require('../services/marketplaceApplicationService');
  const { notificationEngine } = require('../services/notificationEngine');
  const rbacService = require('../services/rbacService');
  const owner = { _id: 'owner', language: 'fr' };
  const publisher = { _id: 'publisher', firebaseUid: 'publisher-uid', language: 'en' };
  context.mock.method(User, 'find', async () => [owner, publisher]);
  context.mock.method(rbacService, 'resolveCompanyAccess', async ({ permission }) => permission === 'marketplace:manage' ? {} : { error: {} });
  const notifications = [];
  context.mock.method(notificationEngine, 'notify', async (input) => { notifications.push(input); });
  await notifyMarketplaceApplication({ application: { _id: 'application', name: 'Private name' }, listing: { _id: 'listing', createdBy: 'publisher', title: 'Developer' }, company: { _id: 'company', ownerId: 'owner' } });
  assert.equal(notifications.length, 2);
  assert.equal(notifications[0].notification.idempotencyKey, 'marketplace-application:application');
  assert.equal(notifications[0].notification.senderType, 'system');
  assert.equal(require('../services/notificationTargetService').normalizeNotificationMetadata(notifications[0].data).listingId, 'listing');
  assert.doesNotMatch(JSON.stringify(notifications), /Private name/);
});

test('a publisher without management permission does not receive application alerts', async (context) => {
  const { notifyMarketplaceApplication } = require('../services/marketplaceApplicationService');
  const { notificationEngine } = require('../services/notificationEngine');
  const rbacService = require('../services/rbacService');
  context.mock.method(User, 'find', async () => [{ _id: 'publisher', firebaseUid: 'publisher-uid' }]);
  context.mock.method(rbacService, 'resolveCompanyAccess', async () => ({ error: { status: 403 } }));
  const notify = context.mock.method(notificationEngine, 'notify', async () => {});
  await notifyMarketplaceApplication({ application: { _id: 'application' }, listing: { _id: 'listing', createdBy: 'publisher', title: 'Developer' }, company: { _id: 'company', ownerId: 'owner' } });
  assert.equal(notify.mock.callCount(), 0);
});

test('notification failure does not undo a successfully received application', async (context) => {
  const fileSystem = require('fs').promises;
  const mediaStorage = require('../services/mediaStorage');
  const applicationService = require('../services/marketplaceApplicationService');
  const listingId = '507f1f77bcf86cd799439011';
  const companyId = '507f1f77bcf86cd799439012';
  context.mock.method(MarketplaceListing, 'findOne', () => query({ _id: listingId, companyId, title: 'Developer' }));
  context.mock.method(Company, 'findById', () => query({ _id: companyId, setupStatus: 'ready', categoryId: '3' }));
  context.mock.method(MarketplaceApplication, 'exists', async () => false);
  context.mock.method(MarketplaceApplication, 'create', async () => ({ _id: 'application' }));
  context.mock.method(fileSystem, 'readFile', async () => Buffer.from('%PDF-1.4'));
  context.mock.method(fileSystem, 'unlink', async () => {});
  context.mock.method(mediaStorage, 'storePrivateDocument', async () => ({ publicId: 'private/resume' }));
  const remove = context.mock.method(mediaStorage, 'removePrivateDocument', async () => {});
  context.mock.method(applicationService, 'notifyMarketplaceApplication', async () => { throw new Error('Notification unavailable'); });
  const routePath = require.resolve('../routes/marketplaceRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/:listingId/applications' && layer.route.methods.post).route;
  const result = response();
  await route.stack[1].handle({ params: { listingId }, user: { uid: 'candidate' }, body: { name: 'Jane', email: 'jane@example.com', phone: '123' }, file: { path: '/temporary/resume', originalname: 'resume.pdf', mimetype: 'application/pdf' } }, result);
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.success, true);
  assert.equal(remove.mock.callCount(), 0);
  delete require.cache[routePath];
});