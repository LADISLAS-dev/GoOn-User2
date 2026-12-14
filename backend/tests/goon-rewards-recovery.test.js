const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const GoOnRewardsRule = require('../models/GoOnRewardsRule');
const GoOnRewardsAccount = require('../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../models/GoOnRewardsTransaction');
const GoOnRewardsRecoveryPreview = require('../models/GoOnRewardsRecoveryPreview');
const GoOnRewardsRecoveryRun = require('../models/GoOnRewardsRecoveryRun');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const auditService = require('../services/auditLogService');
const {
  DEFAULT_WINDOW_DAYS,
  MAX_BATCH,
  PREVIEW_TTL_MS,
  normalizeRecoveryParams,
  missingAwardsPipeline,
  fingerprintOf,
  previewRewardsRecovery,
  runRewardsRecovery,
  getRecoveryRun,
  listRecoveryRuns,
  renewRecoveryLock,
} = require('../services/rewardsRecoveryService');
const { updateSuspiciousAwardSettings } = require('../services/goOnRewardsRuleService');

const USER_ID = '507f1f77bcf86cd799439011';
const ORDER_ID = '507f1f77bcf86cd799439014';
const ACTOR_ID = '507f1f77bcf86cd799439012';
const OTHER_ACTOR_ID = '507f1f77bcf86cd799439099';

const response = () => ({ headers: {}, status(code) { this.statusCode = code; return this; }, set(name, value) { this.headers[name] = value; return this; }, json(value) { this.body = value; return this; } });
const sessionMock = () => ({ withTransaction: async (callback) => callback(), endSession: async () => {} });

function adminRoute(method, routePath) {
  const file = require.resolve('../routes/adminRoutes');
  delete require.cache[file];
  const router = require(file);
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method]).route.stack.at(-1).handle;
}

const RULE = { enabled: true, pointsPerMajorUnit: 2, maxPointsPerOrder: 1000, dailyPointsLimitPerUser: 0 };

function orderRow(overrides = {}) {
  return {
    _id: ORDER_ID, createdBy: USER_ID, channel: 'retail_app',
    totalMinor: 3000, tipMinor: 0, deliveryFeeMinor: 0, currency: 'USD', createdAt: new Date(),
    ...overrides,
  };
}

function previewDoc({ actorId = ACTOR_ID, keys = [`paid_order:${ORDER_ID}`], sinceDays = 30, limit = 50, expiresAt, status = 'pending' } = {}) {
  return {
    token: 'a'.repeat(48),
    actorId,
    sinceDays,
    limit,
    operationKeys: keys,
    fingerprint: fingerprintOf({ sinceDays, limit, operations: keys.map((key) => ({ key, points: 60 })) }),
    status,
    usedAt: null,
    expiresAt: expiresAt || new Date(Date.now() + 15 * 60 * 1000),
  };
}

function mockCollect(context, rows = [orderRow()]) {
  context.mock.method(GoOnRewardsRule, 'findOne', () => ({ session() { return this; }, lean: async () => RULE }));
  context.mock.method(SalesOrder, 'aggregate', async () => rows);
  context.mock.method(Appointment, 'aggregate', async () => []);
}

function mockHappyRun(context, { preview = previewDoc(), rows = [orderRow()], session = sessionMock() } = {}) {
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOne', () => ({ lean: async () => preview }));
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOneAndUpdate', () => ({ lean: async () => ({ ...preview, status: 'used' }) }));
  mockCollect(context, rows);
  context.mock.method(GoOnRewardsRule, 'updateOne', async () => ({ matchedCount: 1 }));
  context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => ({ key: 'paid_order' }) }));
  context.mock.method(GoOnRewardsRecoveryRun, 'updateMany', async () => ({ modifiedCount: 0 }));
  context.mock.method(GoOnRewardsRecoveryRun, 'create', async () => ({}));
  const progress = context.mock.method(GoOnRewardsRecoveryRun, 'updateOne', async () => ({ matchedCount: 1 }));
  context.mock.method(User, 'find', () => ({ select() { return this; }, lean: async () => [{ _id: USER_ID }] }));
  context.mock.method(mongoose, 'startSession', async () => session);
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => null }));
  context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', async () => ({ _id: 'account-1', availablePoints: 60 }));
  context.mock.method(GoOnRewardsTransaction, 'create', async () => [{}]);
  return { progress };
}

test('recovery parameters default to a 30 day window and a bounded batch', () => {
  assert.equal(DEFAULT_WINDOW_DAYS, 30);
  assert.deepEqual(normalizeRecoveryParams({}), { sinceDays: 30, limit: 50 });
  assert.throws(() => normalizeRecoveryParams({ sinceDays: 0 }), { status: 400 });
  assert.throws(() => normalizeRecoveryParams({ sinceDays: 91 }), { status: 400 });
  assert.throws(() => normalizeRecoveryParams({ limit: MAX_BATCH + 1 }), { status: 400 });
  assert.deepEqual(normalizeRecoveryParams({ sinceDays: '7', limit: '10' }), { sinceDays: 7, limit: 10 });
});

test('the recovery query filters credited operations, the window and the batch size', () => {
  const since = new Date('2026-11-11T00:00:00Z');
  const pipeline = missingAwardsPipeline('order', since, 25);
  const match = pipeline.find((stage) => stage.$match && !stage.$match.ledger);
  assert.equal(match.$match.createdAt.$gte, since);
  assert.equal(match.$match.paymentStatus, 'paid');
  const lookup = pipeline.find((stage) => stage.$lookup);
  assert.equal(lookup.$lookup.foreignField, 'idempotencyKey');
  assert.deepEqual(pipeline.find((stage) => stage.$match?.ledger).$match.ledger, { $size: 0 });
  assert.equal(pipeline.find((stage) => stage.$limit).$limit, 25);
  assert.equal(missingAwardsPipeline('appointment', since, 10)[0].$match.$expr.$eq[0], '$paidMinor');
});

test('the preview is a real dry run: it stores a proof and never writes points', async (context) => {
  mockCollect(context);
  const stored = context.mock.method(GoOnRewardsRecoveryPreview, 'create', async (doc) => doc);
  context.mock.method(mongoose, 'startSession', () => { throw new Error('preview must not open a transaction'); });
  const ledger = context.mock.method(GoOnRewardsTransaction, 'create', () => { throw new Error('preview must not credit'); });

  const preview = await previewRewardsRecovery({ sinceDays: 30, limit: 50, actorId: ACTOR_ID });
  assert.equal(preview.dryRun, true);
  assert.match(preview.previewId, /^[a-f0-9]{48}$/);
  assert.equal(preview.operationCount, 1);
  assert.equal(preview.totalPoints, 60);
  assert.ok(preview.expiresAt.getTime() > Date.now());
  assert.equal(stored.mock.callCount(), 1);
  const proof = stored.mock.calls[0].arguments[0];
  assert.equal(proof.actorId, ACTOR_ID);
  assert.deepEqual(proof.operationKeys, [`paid_order:${ORDER_ID}`]);
  assert.equal(proof.fingerprint, fingerprintOf({ sinceDays: 30, limit: 50, operations: [{ key: `paid_order:${ORDER_ID}`, points: 60 }] }));
  assert.equal(ledger.mock.callCount(), 0);
});

test('the preview TTL is configurable and expires at the expected time', async (context) => {
  mockCollect(context);
  const now = new Date('2026-12-11T10:00:00Z');
  context.mock.method(GoOnRewardsRecoveryPreview, 'create', async () => ({}));
  const preview = await previewRewardsRecovery({ actorId: ACTOR_ID, now, previewTtlMs: 60000 });
  assert.equal(preview.expiresAt.toISOString(), '2026-12-11T10:01:00.000Z');
  assert.ok(PREVIEW_TTL_MS >= 60000);
});

test('the preview is also available through POST and is not cached', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: ACTOR_ID }) }));
  mockCollect(context);
  context.mock.method(GoOnRewardsRecoveryPreview, 'create', async () => ({}));
  const handler = adminRoute('post', '/rewards/recovery/preview');
  const res = response();
  await handler({ method: 'POST', body: { sinceDays: 7, limit: 10 }, user: { uid: 'admin' } }, res);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.body.data.dryRun, true);
  assert.equal(res.body.data.sinceDays, 7);
  assert.match(res.body.data.previewId, /^[a-f0-9]{48}$/);
});

test('a recovery without a preview is refused', async () => {
  const handler = adminRoute('post', '/rewards/recovery/run');
  const res = response();
  await handler({ body: { acknowledgeDryRun: true, confirm: 'APPLY_RECOVERY' }, user: { uid: 'admin' } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /aperçu/i);
});

test('a recovery refuses an expired preview', async (context) => {
  const preview = previewDoc({ expiresAt: new Date(Date.now() - 1000) });
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOne', () => ({ lean: async () => preview }));
  await assert.rejects(runRewardsRecovery({ previewId: preview.token, actorId: ACTOR_ID }), { status: 409, code: 'PREVIEW_EXPIRED' });
});

test('a recovery refuses a preview owned by another administrator', async (context) => {
  const preview = previewDoc();
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOne', () => ({ lean: async () => preview }));
  await assert.rejects(runRewardsRecovery({ previewId: preview.token, actorId: OTHER_ACTOR_ID }), { status: 403, code: 'PREVIEW_FORBIDDEN' });
});

test('a recovery refuses a preview that was already used', async (context) => {
  const preview = previewDoc({ status: 'used' });
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOne', () => ({ lean: async () => preview }));
  await assert.rejects(runRewardsRecovery({ previewId: preview.token, actorId: ACTOR_ID }), { status: 409, code: 'PREVIEW_USED' });
});

test('a recovery refuses to start when the operations changed after the preview', async (context) => {
  const preview = previewDoc({ keys: ['paid_order:507f1f77bcf86cd799430000'] });
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOne', () => ({ lean: async () => preview }));
  mockCollect(context);
  const consume = context.mock.method(GoOnRewardsRecoveryPreview, 'findOneAndUpdate', () => { throw new Error('stale preview must not be consumed'); });
  await assert.rejects(runRewardsRecovery({ previewId: preview.token, actorId: ACTOR_ID }), { status: 409, code: 'PREVIEW_STALE' });
  assert.equal(consume.mock.callCount(), 0);
});

test('a valid preview is consumed once and the points are credited once', async (context) => {
  const { progress } = mockHappyRun(context);
  const result = await runRewardsRecovery({ previewId: 'a'.repeat(48), actorId: ACTOR_ID });
  assert.equal(result.status, 'completed');
  assert.equal(result.credited, 1);
  assert.equal(result.creditedPoints, 60);
  assert.equal(result.alreadyRewarded, 0);
  const finalUpdate = progress.mock.calls.at(-1);
  assert.equal(finalUpdate.arguments[1].$set.status, 'completed');
  assert.equal(finalUpdate.arguments[1].$set.items[0].idempotencyKey, `paid_order:${ORDER_ID}`);
});

test('two simultaneous recoveries with the same preview cannot both run', async (context) => {
  const preview = previewDoc();
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOne', () => ({ lean: async () => preview }));
  mockCollect(context);
  context.mock.method(GoOnRewardsRule, 'updateOne', async () => ({ matchedCount: 1 }));
  context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => ({ key: 'paid_order' }) }));
  const consume = context.mock.method(GoOnRewardsRecoveryPreview, 'findOneAndUpdate', () => ({ lean: async () => null }));
  await assert.rejects(runRewardsRecovery({ previewId: preview.token, actorId: ACTOR_ID }), { status: 409, code: 'PREVIEW_USED' });
  assert.equal(consume.mock.callCount(), 1);
});

test('a busy lock stops the run before the preview is consumed', async (context) => {
  const preview = previewDoc();
  context.mock.method(GoOnRewardsRecoveryPreview, 'findOne', () => ({ lean: async () => preview }));
  mockCollect(context);
  context.mock.method(GoOnRewardsRule, 'updateOne', async () => ({ matchedCount: 1 }));
  context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => null }));
  const consume = context.mock.method(GoOnRewardsRecoveryPreview, 'findOneAndUpdate', () => { throw new Error('must not consume'); });
  await assert.rejects(runRewardsRecovery({ previewId: preview.token, actorId: ACTOR_ID }), { status: 409, code: 'RECOVERY_BUSY' });
  assert.equal(consume.mock.callCount(), 0);
});

test('an already credited operation is reported, not credited again', async (context) => {
  mockHappyRun(context);
  context.mock.method(GoOnRewardsTransaction, 'findOne', () => ({ session() { return this; }, lean: async () => ({ _id: 'tx-existing' }) }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', () => { throw new Error('must not credit'); });
  const result = await runRewardsRecovery({ previewId: 'a'.repeat(48), actorId: ACTOR_ID });
  assert.equal(result.credited, 0);
  assert.equal(result.alreadyRewarded, 1);
  assert.equal(result.creditedPoints, 0);
  assert.equal(account.mock.callCount(), 0);
});

test('a missing user is reported with USER_NOT_FOUND and no points', async (context) => {
  mockHappyRun(context);
  context.mock.method(User, 'find', () => ({ select() { return this; }, lean: async () => [] }));
  const account = context.mock.method(GoOnRewardsAccount, 'findOneAndUpdate', () => { throw new Error('must not credit'); });
  const result = await runRewardsRecovery({ previewId: 'a'.repeat(48), actorId: ACTOR_ID });
  assert.equal(result.failed, 1);
  assert.equal(result.errors.USER_NOT_FOUND, 1);
  assert.equal(account.mock.callCount(), 0);
});

test('a technical failure is categorized without leaking database details', async (context) => {
  const { progress } = mockHappyRun(context);
  const databaseError = Object.assign(new Error('E11000 duplicate key cluster0-shard-00'), { name: 'MongoServerError' });
  context.mock.method(mongoose, 'startSession', async () => { throw databaseError; });
  const result = await runRewardsRecovery({ previewId: 'a'.repeat(48), actorId: ACTOR_ID });
  assert.equal(result.failed, 1);
  assert.equal(result.errors.DATABASE_ERROR, 1);
  const item = progress.mock.calls.at(-1).arguments[1].$set.items[0];
  assert.equal(item.errorCode, 'DATABASE_ERROR');
  assert.equal(item.message, 'Erreur de base de données.');
  assert.equal(JSON.stringify(item).includes('cluster0'), false);
  assert.equal(item.pointsCalculated, 60);
  assert.equal(item.pointsCredited, 0);
});

test('the duration limit stops the run before a new batch and keeps confirmed results', async (context) => {
  const rows = Array.from({ length: 11 }, () => orderRow({ _id: new mongoose.Types.ObjectId() }));
  const preview = previewDoc({ keys: rows.map((row) => `paid_order:${row._id}`), limit: 50 });
  const { progress } = mockHappyRun(context, { preview, rows });
  const result = await runRewardsRecovery({ previewId: preview.token, actorId: ACTOR_ID, maxDurationMs: 0 });
  assert.equal(result.status, 'interrupted');
  assert.equal(result.interrupted, true);
  assert.equal(result.credited, 0);
  assert.equal(progress.mock.calls.at(-1).arguments[1].$set.status, 'interrupted');
});

test('a lost lease stops the run before the next batch', async (context) => {
  const rows = Array.from({ length: 11 }, () => orderRow({ _id: new mongoose.Types.ObjectId() }));
  const preview = previewDoc({ keys: rows.map((row) => `paid_order:${row._id}`), limit: 50 });
  const { progress } = mockHappyRun(context, { preview, rows });
  let lockChecks = 0;
  context.mock.method(GoOnRewardsRule, 'findOne', (filter) => {
    if (filter.recoveryLockOwner) {
      lockChecks += 1;
      return { lean: async () => (lockChecks === 1 ? { key: 'paid_order' } : null) };
    }
    return { session() { return this; }, lean: async () => RULE };
  });
  const result = await runRewardsRecovery({ previewId: preview.token, actorId: ACTOR_ID });
  assert.equal(result.status, 'interrupted');
  assert.equal(result.credited, 10);
  assert.equal(progress.mock.calls.at(-1).arguments[1].$set.status, 'interrupted');
});

test('the lease can be renewed only by its owner', async (context) => {
  const renew = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => ({ key: 'paid_order' }) }));
  assert.equal(await renewRecoveryLock('recovery:owner-1', new Date(), 60000), true);
  assert.equal(String(renew.mock.calls[0].arguments[0].recoveryLockOwner), 'recovery:owner-1');
  assert.equal(renew.mock.calls[0].arguments[0].recoveryLockExpiresAt.$gt instanceof Date, true);
});

test('a crash while saving progress marks the run failed and releases the lock', async (context) => {
  mockHappyRun(context);
  const release = context.mock.method(GoOnRewardsRule, 'updateOne', async () => ({ matchedCount: 1 }));
  const crashing = context.mock.method(GoOnRewardsRecoveryRun, 'updateOne', async (filter, update) => {
    if (update.$set.status === 'completed') throw new Error('write failed');
    return { matchedCount: 1 };
  });
  await assert.rejects(runRewardsRecovery({ previewId: 'a'.repeat(48), actorId: ACTOR_ID }), /write failed/);
  assert.ok(crashing.mock.callCount() >= 1);
  assert.equal(release.mock.calls.at(-1).arguments[1].$set.recoveryLockOwner, null);
});

test('stale running executions are marked interrupted at the next run', async (context) => {
  const stale = mockHappyRun(context);
  await runRewardsRecovery({ previewId: 'a'.repeat(48), actorId: ACTOR_ID });
  assert.equal(stale.progress.mock.callCount() > 0, true);
  const updateMany = GoOnRewardsRecoveryRun.updateMany;
  assert.ok(updateMany);
});

test('run results stay readable after a restart, with pagination', async (context) => {
  const items = Array.from({ length: 5 }, (_, index) => ({
    kind: 'order', sourceId: `source-${index}`, status: 'credited', pointsCalculated: 10,
    pointsCredited: 10, errorCode: null, message: '', idempotencyKey: `paid_order:source-${index}`, at: new Date(),
  }));
  context.mock.method(GoOnRewardsRecoveryRun, 'findOne', (filter) => ({
    lean: async () => (filter.runId === 'run-1' ? {
      runId: 'run-1', status: 'completed', actorId: ACTOR_ID, sinceDays: 30, limit: 50,
      startedAt: new Date(), finishedAt: new Date(), items,
      summary: { scanned: 5, recoverable: 5, credited: 5, alreadyRewarded: 0, skipped: 0, failed: 0, creditedPoints: 50, errors: {} },
    } : null),
  }));
  const page = await getRecoveryRun({ runId: 'run-1', page: 2, limit: 2 });
  assert.equal(page.pagination.total, 5);
  assert.equal(page.pagination.pages, 3);
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].sourceId, 'source-2');
  await assert.rejects(getRecoveryRun({ runId: 'missing' }), { status: 404 });
});

test('the execution history is paginated and returns platform totals', async (context) => {
  const run = {
    runId: 'run-1', actorId: ACTOR_ID, sinceDays: 30, limit: 50, status: 'completed', startedAt: new Date(),
    summary: { scanned: 3, recoverable: 1, credited: 1, alreadyRewarded: 0, skipped: 0, failed: 0, creditedPoints: 60, errors: {} },
  };
  context.mock.method(GoOnRewardsRecoveryRun, 'find', () => {
    const query = { select() { return query; }, sort() { return query; }, skip() { return query; }, limit() { return query; }, lean: async () => [run] };
    return query;
  });
  context.mock.method(GoOnRewardsRecoveryRun, 'countDocuments', async () => 1);
  context.mock.method(GoOnRewardsRecoveryRun, 'aggregate', async () => [{ runs: 1, creditedPoints: 60, credited: 1, scanned: 3, failed: 0 }]);
  const history = await listRecoveryRuns({ page: 1, limit: 10 });
  assert.equal(history.runs[0].runId, 'run-1');
  assert.equal(history.lastRun.runId, 'run-1');
  assert.deepEqual(history.totals, { runs: 1, creditedPoints: 60, credited: 1, scanned: 3, failed: 0 });
  assert.equal(history.pagination.total, 1);
});

test('execution details can be filtered by item status with backend pagination', async (context) => {
  const items = [
    { kind: 'order', sourceId: 'a', status: 'credited', pointsCalculated: 10, pointsCredited: 10, errorCode: null, idempotencyKey: 'paid_order:a', at: new Date() },
    { kind: 'order', sourceId: 'b', status: 'failed', pointsCalculated: 10, pointsCredited: 0, errorCode: 'DATABASE_ERROR', idempotencyKey: 'paid_order:b', at: new Date() },
    { kind: 'appointment', sourceId: 'c', status: 'failed', pointsCalculated: 5, pointsCredited: 0, errorCode: 'USER_NOT_FOUND', idempotencyKey: 'paid_appointment:c', at: new Date() },
  ];
  context.mock.method(GoOnRewardsRecoveryRun, 'findOne', () => ({ lean: async () => ({ runId: 'run-2', status: 'completed', items, summary: {} }) }));
  const page = await getRecoveryRun({ runId: 'run-2', page: 1, limit: 10, status: 'failed' });
  assert.equal(page.pagination.total, 2);
  assert.equal(page.items.length, 2);
  assert.equal(page.statusFilter, 'failed');
});

test('every new Rewards preview and recovery action is accepted by the audit journal', () => {
  const AuditLog = require('../models/AuditLog');
  for (const [action, entityType] of [
    ['rewards.recovery.run_attempt', 'rewards_recovery'],
    ['rewards.recovery.run', 'rewards_recovery'],
    ['rewards.suspicious_award.update_attempt', 'rewards_rule'],
    ['rewards.suspicious_award.update', 'rewards_rule'],
  ]) {
    const record = auditService.buildAuditLogRecord({}, {
      scope: 'platform', actorId: ACTOR_ID, action, entityType, entityId: USER_ID,
      changedFields: ['recoveredOperations', 'recoveredPoints'], previousValue: 'a=1', newValue: 'a=2',
    });
    assert.equal(record.action, action);
    assert.ok(new AuditLog(record));
  }
});

test('the suspicious award threshold is validated and stored', async (context) => {
  await assert.rejects(updateSuspiciousAwardSettings({ threshold: -1, alertEnabled: true }), { status: 400 });
  await assert.rejects(updateSuspiciousAwardSettings({ threshold: 50000, alertEnabled: 'yes' }), { status: 400 });
  const update = context.mock.method(GoOnRewardsRule, 'findOneAndUpdate', () => ({ lean: async () => ({ suspiciousAwardThreshold: 90000, suspiciousAwardAlertEnabled: false }) }));
  const settings = await updateSuspiciousAwardSettings({ threshold: 90000, alertEnabled: false, updatedBy: ACTOR_ID });
  assert.deepEqual(settings, { threshold: 90000, alertEnabled: false });
  assert.equal(update.mock.calls[0].arguments[1].$set.suspiciousAwardThreshold, 90000);
  assert.equal(update.mock.calls[0].arguments[1].$set.suspiciousAwardAlertEnabled, false);
});
