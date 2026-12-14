'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnterpriseSnapshotWorker } = require('../services/enterprise/enterpriseSnapshotWorker');

test('le worker de snapshot rafraîchit sans chevauchement et s’arrête proprement', async () => {
  let calls = 0;
  const worker = createEnterpriseSnapshotWorker({
    metricsService: { getExecutiveOverview: async () => { calls += 1; return { generatedAt: new Date('2026-12-12T00:00:00Z') }; } },
    intervalMs: 60000,
    logger: { warn: () => {} },
  });
  const result = await worker.tick();
  assert.equal(result.skipped, false);
  assert.equal(calls, 1);
  const stop = worker.start();
  assert.equal(worker.isRunning(), true);
  worker.start();
  stop();
  stop();
  assert.equal(worker.isRunning(), false);
});

test('le worker ne masque pas un échec de snapshot', async () => {
  const worker = createEnterpriseSnapshotWorker({
    metricsService: { getExecutiveOverview: async () => { throw new Error('db down'); } },
    logger: { warn: () => {} },
  });
  const result = await worker.tick();
  assert.equal(result.error, 'db down');
  assert.equal(worker.isRunning(), false);
});
