const test = require('node:test');
const assert = require('node:assert/strict');
const Report = require('../models/Report');
const User = require('../models/User');
const audit = require('../services/auditLogService');

const reportId = '507f1f77bcf86cd799439011';
const actorId = '507f1f77bcf86cd799439012';

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

function loadDecisionHandler(context) {
  const routePath = require.resolve('../routes/adminRoutes');
  delete require.cache[routePath];
  context.after(() => { delete require.cache[routePath]; });
  const router = require(routePath);
  return router.stack.find((layer) => layer.route?.path === '/moderation/reports/:reportId').route.stack.at(-1).handle;
}

function request(body) {
  return { params: { reportId }, user: { uid: 'admin-firebase-uid' }, body };
}

function mockActor(context) {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: actorId }) }));
}

function mockPendingReport(context, status = 'pending') {
  context.mock.method(Report, 'findById', () => ({ select: () => ({ lean: async () => ({ _id: reportId, targetType: 'company', targetId: 'company-1', status }) }) }));
}

test('moderation decision requires a reason before reading the report', async (context) => {
  mockActor(context);
  const findReport = context.mock.method(Report, 'findById', () => { throw new Error('must not read report'); });
  const handler = loadDecisionHandler(context);
  const res = response();
  await handler(request({ status: 'reviewed', reviewNote: 'short' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(findReport.mock.callCount(), 0);
});

test('a report already decided by another admin cannot be overwritten', async (context) => {
  mockActor(context);
  mockPendingReport(context, 'dismissed');
  const updateReport = context.mock.method(Report, 'findOneAndUpdate', () => { throw new Error('must not update'); });
  const auditLog = context.mock.method(audit, 'logAuditEvent', async () => true);
  const handler = loadDecisionHandler(context);
  const res = response();
  await handler(request({ status: 'reviewed', reviewNote: 'Reviewed duplicate report' }), res);
  assert.equal(res.statusCode, 409);
  assert.equal(updateReport.mock.callCount(), 0);
  assert.equal(auditLog.mock.callCount(), 0);
});

test('moderation decision records an audit attempt before updating a pending report', async (context) => {
  mockActor(context);
  mockPendingReport(context);
  const sequence = [];
  context.mock.method(audit, 'logAuditEvent', async (_req, event) => { sequence.push(event.action); return true; });
  context.mock.method(Report, 'findOneAndUpdate', (filter, update) => {
    sequence.push('report.update');
    assert.deepEqual(filter, { _id: reportId, status: 'pending' });
    assert.equal(update.$set.status, 'reviewed');
    assert.equal(update.$set.reviewNote, 'Confirmed after moderator review');
    return {
      populate() { return this; },
      lean: async () => ({ _id: reportId, ...update.$set }),
    };
  });
  const handler = loadDecisionHandler(context);
  const res = response();
  await handler(request({ status: 'reviewed', reviewNote: 'Confirmed after moderator review' }), res);
  assert.equal(res.statusCode, undefined);
  assert.deepEqual(sequence, ['moderation.report.review_attempt', 'report.update', 'moderation.report.review']);
});
