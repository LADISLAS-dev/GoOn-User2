'use strict';

const { Svix } = require('svix');
const { EVENT_LABELS, EVENT_TYPES } = require('./integrationRegistry');
const logger = require('../utils/structuredLogger');

const APPLICATION_UID_PREFIX = 'goon-company-';

function isSvixEnabled(env = process.env) {
  return Boolean(String(env?.SVIX_API_KEY || '').trim());
}

function createSvixClient({ apiKey = process.env.SVIX_API_KEY, serverUrl = process.env.SVIX_SERVER_URL } = {}) {
  const token = String(apiKey || '').trim();
  if (!token) return null;
  const serverUrlValue = String(serverUrl || '').trim();
  return new Svix(token, serverUrlValue ? { serverUrl: serverUrlValue } : {});
}

function applicationUid(companyId) {
  return `${APPLICATION_UID_PREFIX}${String(companyId)}`;
}

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

/**
 * Svix handles signing (Standard Webhooks), retries and delivery logs.
 * Customer endpoints are registered on the Svix application of the company.
 */
function createSvixWebhookService({ client, env = process.env, log = logger } = {}) {
  let svix = client;
  const eventTypes = new Set();
  const applications = new Map();

  function getClient() {
    if (svix === undefined) {
      svix = createSvixClient({ apiKey: env.SVIX_API_KEY, serverUrl: env.SVIX_SERVER_URL });
    }
    return svix;
  }

  function enabled() {
    return Boolean(getClient());
  }

  async function ensureApplication(companyId) {
    const uid = applicationUid(companyId);
    const cached = applications.get(uid);
    if (cached) return cached;
    const application = await getClient().application.getOrCreate({
      name: `GoOn ${String(companyId)}`,
      uid,
    });
    applications.set(uid, application);
    return application;
  }

  async function ensureEventType(eventType) {
    if (eventTypes.has(eventType)) return;
    try {
      await getClient().eventType.create({
        name: eventType,
        description: EVENT_LABELS[eventType] || eventType,
        schemas: {},
      });
    } catch (error) {
      // 409: the event type already exists in this Svix environment.
      if (Number(error?.code) !== 409) throw error;
    }
    eventTypes.add(eventType);
  }

  async function sendWebhookEvent({ companyId, eventType, data = {}, idempotencyKey = '' } = {}) {
    const instance = getClient();
    if (!instance) return null;
    if (!companyId) throw invalid('companyId requis pour envoyer un webhook Svix.');
    const type = String(eventType || '').trim().toLowerCase();
    if (!EVENT_TYPES.includes(type)) throw invalid('Type d’événement inconnu.');
    const application = await ensureApplication(companyId);
    await ensureEventType(type);
    const options = {};
    if (idempotencyKey) options.idempotencyKey = String(idempotencyKey).slice(0, 256);
    const message = await instance.message.create(
      application.id,
      { eventType: type, payload: data },
      options,
    );
    log.info('Svix webhook message sent', {
      companyId: String(companyId),
      eventType: type,
      messageId: String(message?.id || ''),
    });
    return message;
  }

  async function sendWebhookEventSafe(input = {}) {
    try {
      return await sendWebhookEvent(input);
    } catch (error) {
      log.warn('Svix webhook message failed', {
        companyId: input.companyId ? String(input.companyId) : '',
        eventType: String(input.eventType || ''),
        error: String(error?.message || error),
      });
      return null;
    }
  }

  return {
    enabled,
    ensureApplication,
    ensureEventType,
    sendWebhookEvent,
    sendWebhookEventSafe,
  };
}

const svixWebhookService = createSvixWebhookService();

module.exports = {
  APPLICATION_UID_PREFIX,
  applicationUid,
  createSvixClient,
  createSvixWebhookService,
  isSvixEnabled,
  svixWebhookService,
};
