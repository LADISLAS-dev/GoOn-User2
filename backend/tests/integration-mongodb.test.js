'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const uri = process.env.GOON_INTEGRATION_TEST_MONGO_URI || process.env.MONGODB_TEST_URI;
const skip = !uri ? 'Set MONGODB_TEST_URI to a local/test database.' : false;

test('MongoDB integration: application, key, quota and webhook persistence', { skip }, async (t) => {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const IntegrationApplication = require('../models/IntegrationApplication');
  const IntegrationApiKey = require('../models/IntegrationApiKey');
  const IntegrationEvent = require('../models/IntegrationEvent');
  const WebhookEndpoint = require('../models/WebhookEndpoint');
  const WebhookDelivery = require('../models/WebhookDelivery');
  const { createApplication } = require('../services/integrationAppService');
  const { authenticateApiKey, createApiKey, enforceQuota } = require('../services/apiKeyService');
  const { webhookService } = require('../services/webhookService');

  const companyId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  try {
    await Promise.all([
      IntegrationApplication.deleteMany({ companyId }),
      IntegrationApiKey.deleteMany({}),
      IntegrationEvent.deleteMany({ companyId }),
      WebhookEndpoint.deleteMany({ companyId }),
      WebhookDelivery.deleteMany({ companyId }),
    ]);
    const application = await createApplication({
      ownerId,
      companyId,
      input: {
        name: `Integration Test ${Date.now()}`,
        scopes: ['companies:read', 'customers:read'],
        environment: 'sandbox',
        rateLimitPerMinute: 5,
        monthlyQuota: 1000,
      },
    });
    assert.ok(application._id);
    const created = await createApiKey({ applicationId: application._id, name: 'Integration key', scopes: ['companies:read'] });
    const authenticated = await authenticateApiKey(created.rawKey);
    assert.equal(String(authenticated.application._id), String(application._id));
    assert.deepEqual(authenticated.key.scopes, ['companies:read']);
    const quota = await enforceQuota(authenticated.application);
    assert.equal(quota.minute, 1);

    const endpoint = await webhookService.createEndpoint({
      applicationId: application._id,
      url: 'https://example.com/goon-test',
      eventTypes: ['order.created'],
      actorId: ownerId,
    });
    assert.match(endpoint.secret, /^whsec_/);
    const savedEndpoint = await WebhookEndpoint.findById(endpoint.endpoint._id).select('+secretCiphertext').lean();
    assert.ok(savedEndpoint.secretCiphertext);
    assert.notEqual(savedEndpoint.secretCiphertext, endpoint.secret);

    const published = await webhookService.publishEvent({
      companyId,
      eventType: 'order.created',
      data: { order_id: 'order-1' },
      idempotencyKey: `integration:${Date.now()}`,
    });
    assert.equal(published.deliveries, 1);
    const deliveries = await WebhookDelivery.find({ companyId }).lean();
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].status, 'pending');
    assert.equal(deliveries[0].payload.data.order_id, 'order-1');
  } finally {
    await Promise.all([
      IntegrationApplication.deleteMany({ companyId }),
      IntegrationApiKey.deleteMany({}),
      IntegrationEvent.deleteMany({ companyId }),
      WebhookEndpoint.deleteMany({ companyId }),
      WebhookDelivery.deleteMany({ companyId }),
    ]);
    await mongoose.disconnect();
  }
});
