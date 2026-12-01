const test = require('node:test');
const assert = require('node:assert/strict');
const SalesOrder = require('../models/SalesOrder');
const User = require('../models/User');
const assistance = require('../services/adminAssistanceService');

const orderId = '507f1f77bcf86cd799439011';
const companyId = '507f1f77bcf86cd799439012';

function response() {
  return { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('Super Admin order transition refuses a missing or invalid assistance session before mutation', async (context) => {
  const previousUids = process.env.SUPER_ADMIN_UIDS;
  process.env.SUPER_ADMIN_UIDS = 'admin-firebase-uid';
  context.after(() => {
    if (previousUids === undefined) delete process.env.SUPER_ADMIN_UIDS;
    else process.env.SUPER_ADMIN_UIDS = previousUids;
    delete require.cache[require.resolve('../routes/salesOrderRoutes')];
  });

  context.mock.method(SalesOrder, 'findById', () => ({ select: async () => ({ companyId }) }));
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: 'admin-user-id' }) }));
  const sessionLookup = context.mock.method(assistance, 'findActiveAssistanceSession', async () => null);
  const routePath = require.resolve('../routes/salesOrderRoutes');
  delete require.cache[routePath];
  const router = require(routePath);
  const route = router.stack.find((layer) => layer.route?.path === '/:orderId/confirm').route;
  const handler = route.stack.at(-1).handle;
  const res = response();
  await handler({ params: { orderId }, user: { uid: 'admin-firebase-uid' }, get: () => 'expired-session' }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, 'Session d’assistance invalide, expirée ou terminée.');
  assert.equal(sessionLookup.mock.callCount(), 1);
});
