'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnterpriseWorkflowService } = require('../services/enterprise/enterpriseWorkflowService');

const IDs = {
  workflow: '64b000000000000000000001',
  company: '64b000000000000000000002',
  owner: '64b000000000000000000003',
  actor: '64b000000000000000000004',
  run: '64b000000000000000000005',
  task: '64b000000000000000000006',
  notification: '64b000000000000000000007',
};

function createFakes({ status = 'active' } = {}) {
  const workflow = {
    _id: IDs.workflow, companyId: IDs.company, name: 'Relance Gold', version: 3, status,
    conditions: [
      { field: 'segment', operator: 'eq', value: 'gold' },
      { field: 'days_since_purchase', operator: 'gte', value: 30 },
    ],
    actions: [
      { type: 'create_task', title: 'Appeler le client', message: 'Relance', delayMinutes: 0 },
      { type: 'notify_merchant', title: 'Relance à faire', message: 'Un client Gold est inactif', delayMinutes: 0 },
      { type: 'send_email', title: 'Réactivation', message: 'Email proposé', delayMinutes: 0 },
    ],
  };
  let existingRun = null;
  const savedTasks = [];
  const savedNotifications = [];
  const updatedWorkflows = [];
  const workflows = {
    findOne: () => ({ lean: async () => ({ ...workflow }) }),
    updateOne: async (filter, update) => { updatedWorkflows.push({ filter, update }); return { modifiedCount: 1 }; },
  };
  const runs = {
    findOne: () => ({ lean: async () => existingRun }),
    create: async (doc) => {
      const record = {
        ...doc,
        _id: IDs.run,
        save: async () => record,
        toObject: () => ({ ...record, save: undefined, toObject: undefined }),
      };
      existingRun = record;
      return record;
    },
  };
  const companies = {
    findById: () => ({ select: () => ({ lean: async () => ({ _id: IDs.company, name: 'Salon', ownerId: IDs.owner }) }) }),
  };
  const tasks = { create: async (doc) => { savedTasks.push(doc); return { _id: IDs.task }; } };
  const notifications = { create: async (doc) => { savedNotifications.push(doc); return { _id: IDs.notification }; } };
  return {
    service: createEnterpriseWorkflowService({ workflows, runs, companies, tasks, notifications, now: () => new Date('2026-12-12T10:00:00Z') }),
    savedTasks, savedNotifications, updatedWorkflows,
  };
}

test('exécution refusée sans confirmation explicite', async () => {
  const { service } = createFakes();
  await assert.rejects(
    () => service.execute({ workflowId: IDs.workflow, companyId: IDs.company, actorId: IDs.actor, idempotencyKey: 'run-1', context: {}, confirm: false }),
    /Confirmation explicite requise/,
  );
  await assert.rejects(
    () => service.execute({ workflowId: IDs.workflow, companyId: IDs.company, actorId: IDs.actor, idempotencyKey: '', context: {}, confirm: true }),
    /idempotence requise/,
  );
});

test('exécution confirmée crée tâche et notification, met les emails en file sans envoi', async () => {
  const { service, savedTasks, savedNotifications, updatedWorkflows } = createFakes();
  const result = await service.execute({
    workflowId: IDs.workflow, companyId: IDs.company, actorId: IDs.actor,
    idempotencyKey: 'run-ok-1', confirm: true,
    context: { segment: 'gold', days_since_purchase: 45 },
  });
  assert.equal(result.executed, true);
  assert.equal(result.replayed, false);
  assert.equal(result.actions[0].status, 'executed');
  assert.equal(result.actions[1].status, 'executed');
  assert.equal(result.actions[2].status, 'queued_adapter_required');
  assert.equal(savedTasks.length, 1);
  assert.equal(savedTasks[0].workflowTitle, 'Relance Gold');
  assert.equal(savedTasks[0].createdBy, IDs.actor);
  assert.equal(savedNotifications.length, 1);
  assert.equal(savedNotifications[0].receiverId, IDs.owner);
  assert.equal(savedNotifications[0].senderType, 'system');
  assert.equal(updatedWorkflows.length, 1);
  assert.equal(updatedWorkflows[0].update.$inc.runCount, 1);
});

test('la même clé d’idempotence rejoue le résultat sans doublon', async () => {
  const { service, savedTasks, savedNotifications } = createFakes();
  const first = await service.execute({
    workflowId: IDs.workflow, companyId: IDs.company, actorId: IDs.actor,
    idempotencyKey: 'same-key', confirm: true,
    context: { segment: 'gold', days_since_purchase: 45 },
  });
  const second = await service.execute({
    workflowId: IDs.workflow, companyId: IDs.company, actorId: IDs.actor,
    idempotencyKey: 'same-key', confirm: true,
    context: { segment: 'gold', days_since_purchase: 45 },
  });
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(savedTasks.length, 1);
  assert.equal(savedNotifications.length, 1);
});

test('conditions non remplies : run ignoré, aucune action', async () => {
  const { service, savedTasks, savedNotifications } = createFakes();
  const result = await service.execute({
    workflowId: IDs.workflow, companyId: IDs.company, actorId: IDs.actor,
    idempotencyKey: 'skip-1', confirm: true,
    context: { segment: 'bronze', days_since_purchase: 5 },
  });
  assert.equal(result.executed, false);
  assert.equal(result.run.status, 'skipped');
  assert.equal(savedTasks.length, 0);
  assert.equal(savedNotifications.length, 0);
});
