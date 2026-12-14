'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const router = require('../routes/enterpriseRoutes');
const EnterpriseSnapshot = require('../models/EnterpriseSnapshot');
const EnterpriseWorkflow = require('../models/EnterpriseWorkflow');
const EnterpriseWorkflowRun = require('../models/EnterpriseWorkflowRun');
const EnterpriseGoal = require('../models/EnterpriseGoal');

function registeredRoutes() {
  return router.stack
    .filter((layer) => layer.route)
    .map((layer) => ({ path: layer.route.path, methods: Object.keys(layer.route.methods) }));
}

test('les routes Enterprise sont enregistrées sans doublon', () => {
  const routes = registeredRoutes();
  const keys = routes.flatMap((row) => row.methods.map((method) => `${method} ${row.path}`));
  assert.equal(new Set(keys).size, keys.length);
  for (const expected of [
    'get /admin/overview', 'get /admin/health', 'get /admin/export', 'post /admin/copilot',
    'get /admin/customers/:userId/360', 'get /admin/goals', 'post /admin/goals',
    'patch /admin/goals/:goalId', 'post /admin/goals/sync', 'get /admin/monitoring',
    'get /merchant/:companyId/overview', 'get /merchant/:companyId/export',
    'post /merchant/:companyId/copilot', 'get /merchant/:companyId/workflows',
    'post /merchant/:companyId/workflows', 'post /merchant/:companyId/workflows/:workflowId/simulate',
    'post /merchant/:companyId/workflows/:workflowId/run', 'get /merchant/:companyId/workflows/:workflowId/runs',
    'get /me/360', 'post /me/copilot', 'get /me/goals', 'post /me/goals', 'get /me/export',
  ]) assert.ok(keys.includes(expected), `route manquante: ${expected}`);
});

test('les modèles Enterprise déclarent les index critiques', () => {
  const snapshotIndexes = EnterpriseSnapshot.schema.indexes();
  const snapshotKeys = snapshotIndexes.map(([fields]) => JSON.stringify(fields));
  assert.ok(snapshotKeys.includes(JSON.stringify({ scope: 1, subjectKey: 1, kind: 1, periodDays: 1 })));
  const ttl = snapshotIndexes.find(([fields]) => fields.expiresAt === 1);
  assert.equal(ttl[1].expireAfterSeconds, 7 * 24 * 60 * 60);
  assert.ok(EnterpriseWorkflowRun.schema.indexes().some(([fields, options]) => fields.idempotencyKey === 1 && options.unique));
  assert.ok(EnterpriseWorkflow.schema.indexes().some(([fields]) => fields.companyId === 1 && fields.status === 1));
  assert.ok(EnterpriseGoal.schema.indexes().some(([fields]) => fields.scope === 1 && fields.subjectKey === 1 && fields.status === 1));
});

test('le modèle workflow impose la version et les types d’actions', () => {
  const actions = EnterpriseWorkflow.schema.path('actions');
  assert.ok(actions);
  const status = EnterpriseWorkflow.schema.path('status');
  assert.deepEqual(status.enumValues.sort(), ['active', 'draft', 'paused']);
  assert.equal(EnterpriseWorkflowRun.schema.path('workflowVersion').isRequired, true);
  assert.equal(EnterpriseWorkflowRun.schema.path('idempotencyKey').isRequired, true);
});

test('aucune route Enterprise ne permet une exécution sans confirmation', () => {
  const runRoute = registeredRoutes().find((row) => row.path === '/merchant/:companyId/workflows/:workflowId/run');
  assert.ok(runRoute);
  assert.deepEqual(runRoute.methods, ['post']);
  const source = require('fs').readFileSync(require.resolve('../routes/enterpriseRoutes'), 'utf8');
  assert.match(source, /confirm: req\.body\?\.confirm === true/);
  assert.match(source, /idempotencyKey/);
  assert.match(source, /superAdminMiddleware/);
});
