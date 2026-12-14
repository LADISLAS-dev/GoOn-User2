'use strict';

const mongoose = require('mongoose');
const { webhookService } = require('./webhookService');
const { svixWebhookService } = require('./svixWebhookService');
const { registerConsumer } = require('./businessEventEngine');
const logger = require('../utils/structuredLogger');

async function publishIntegrationEvent({ companyId, eventType, data = {}, idempotencyKey = '', source = 'goon' } = {}) {
  if (!companyId) return null;
  try {
    const published = await webhookService.publishEvent({ companyId, eventType, data, idempotencyKey, source });
    // Svix signs (Standard Webhooks), retries and logs the delivery to customer endpoints.
    if (svixWebhookService.enabled()) {
      await svixWebhookService.sendWebhookEventSafe({ companyId, eventType, data, idempotencyKey });
    }
    return published;
  } catch (error) {
    if (error?.status) throw error;
    logger.warn('Integration event publish failed', {
      eventType,
      companyId: String(companyId),
      error: String(error?.message || error),
    });
    return null;
  }
}

async function publishIntegrationEventSafe(input) {
  // Do not buffer events while the database is disconnected (tests, maintenance).
  if (mongoose.connection.readyState !== 1) return null;
  try {
    return await publishIntegrationEvent(input);
  } catch (_) {
    return null;
  }
}

function registerOrderEventBridge() {
  return registerConsumer({
    key: 'integration-webhooks-orders',
    eventTypes: ['ORDER_CREATED'],
    startFrom: 'latest',
    maxAttempts: 5,
    retryDelayMs: 2000,
    handle: async (event) => {
      const eventType = 'order.created';
      await publishIntegrationEvent({
        companyId: event.businessId,
        eventType,
        idempotencyKey: `${eventType}:${event.eventId}`,
        source: 'business-events',
        data: {
          order_id: String(event.metadata?.orderId || ''),
          order_number: String(event.metadata?.orderNumber || ''),
          channel: String(event.metadata?.channel || ''),
          total_minor: Number(event.metadata?.totalMinor || 0),
          currency: String(event.metadata?.currency || ''),
          line_count: Number(event.metadata?.lineCount || 0),
          fulfillment_type: String(event.metadata?.fulfillmentType || ''),
          occurred_at: new Date(event.occurredAt || Date.now()).toISOString(),
        },
      });
    },
  });
}

module.exports = {
  publishIntegrationEvent,
  publishIntegrationEventSafe,
  registerOrderEventBridge,
};
