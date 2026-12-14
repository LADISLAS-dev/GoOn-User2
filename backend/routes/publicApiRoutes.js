'use strict';

const express = require('express');
const mongoose = require('mongoose');
const Company = require('../models/company');
const Customer = require('../models/Customer');
const SalesOrder = require('../models/SalesOrder');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const IntegrationRequestLog = require('../models/IntegrationRequestLog');
const IntegrationApplication = require('../models/IntegrationApplication');
const { authenticateApiKey, enforceQuota, requireScopes } = require('../services/apiKeyService');
const { normalizeCustomerInput, normalizePagination } = require('../services/customerService');
const { buildOpenApi } = require('../services/integrationOpenApi');
const { publishIntegrationEventSafe } = require('../services/integrationEventService');
const metrics = require('../utils/metrics');

const router = express.Router();

function apiError(res, status, message, code = '') {
  return res.status(status).json({ error: message, ...(code ? { code } : {}), request_id: res.locals.requestId || null });
}

function requestApiKey(req) {
  const headerKey = String(req.get('x-api-key') || '').trim();
  if (headerKey) return headerKey;
  const bearer = String(req.get('authorization') || '').match(/^Bearer\s+(goon_\S+)$/i);
  return bearer ? bearer[1] : '';
}

function logRequest(req, res, startedAt, errorCode = '') {
  const application = req.integration?.application;
  const key = req.integration?.key;
  if (!application) return;
  const durationMs = Date.now() - startedAt;
  const payload = {
    applicationId: application._id,
    apiKeyId: key?._id || null,
    companyId: application.companyId,
    requestId: res.locals.requestId || '',
    method: req.method,
    path: String(req.originalUrl || req.path || '').split('?')[0].slice(0, 300),
    status: res.statusCode,
    durationMs,
    ip: String(req.ip || '').slice(0, 64),
    userAgent: String(req.get('user-agent') || '').slice(0, 300),
    errorCode,
  };
  metrics.increment('goon_api_requests_total', { method: req.method, status: String(res.statusCode) });
  IntegrationRequestLog.create(payload).catch(() => {});
  IntegrationApplication.updateOne(
    { _id: application._id },
    { $inc: { requestCount: 1 }, $set: { lastRequestAt: new Date() } },
  ).catch(() => {});
}

async function apiAuth(req, res, next) {
  const startedAt = Date.now();
  const rawKey = requestApiKey(req);
  if (!rawKey) return apiError(res, 401, 'Clé API requise. Envoyez X-API-Key.', 'API_KEY_REQUIRED');
  try {
    const { key, application } = await authenticateApiKey(rawKey);
    await enforceQuota(application);
    req.integration = { key, application };
    res.setHeader('X-GoOn-App', String(application.slug || application._id));
    res.setHeader('X-GoOn-Environment', application.environment);
    res.setHeader('X-RateLimit-Limit', String(application.rateLimitPerMinute));
    res.on('finish', () => logRequest(req, res, startedAt));
    return next();
  } catch (error) {
    if (error?.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
    const status = Number(error?.status) || 503;
    return apiError(res, status, error?.message || 'Authentification API indisponible.', error?.code || 'API_AUTH_FAILED');
  }
}

function scoped(...scopes) {
  return (req, res, next) => {
    if (!requireScopes(req.integration?.key?.scopes || req.integration?.application?.scopes, scopes)) {
      return apiError(res, 403, 'Scope insuffisant pour cette ressource.', 'INSUFFICIENT_SCOPE');
    }
    return next();
  };
}

function tenant(req, res) {
  const companyId = String(req.params.companyId || '');
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    apiError(res, 400, 'Identifiant d’entreprise invalide.', 'INVALID_COMPANY');
    return null;
  }
  if (String(req.integration.application.companyId) !== companyId) {
    apiError(res, 403, 'Cette clé ne donne pas accès à cette entreprise.', 'COMPANY_SCOPE_DENIED');
    return null;
  }
  return companyId;
}

function commonError(res, error, fallback, code = 'INTERNAL_ERROR') {
  const status = Number(error?.status) || 500;
  return apiError(res, status, status >= 500 ? fallback : error.message, error.code || code);
}

router.get('/', (req, res) => {
  res.json({
    success: true,
    data: {
      name: 'GoOn Public API',
      version: 'v1',
      status: 'stable',
      docs: '/api/v1/docs',
      openapi: '/api/v1/openapi.json',
      authentication: 'X-API-Key or Authorization: Bearer',
      resources: ['companies', 'customers', 'orders', 'rewards'],
    },
  });
});

router.get('/health', (req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      version: 'v1',
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      time: new Date().toISOString(),
    },
  });
});

router.get('/openapi.json', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(buildOpenApi());
});

router.get('/docs', (req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="fr"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>GoOn API v1</title><link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
<style>body{margin:0;background:#faf9f6}.top{font:600 16px system-ui;padding:18px 24px;background:#10251c;color:#fff}.top a{color:#bde8cc}</style></head>
<body><div class="top">GoOn API v1 — <a href="/api/v1/openapi.json">OpenAPI JSON</a></div><div id="swagger-ui"></div>
<script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url:'/api/v1/openapi.json',dom_id:'#swagger-ui',deepLinking:true,persistAuthorization:true});</script></body></html>`);
});

router.use(apiAuth);

router.get('/me', scoped(), (req, res) => {
  const { application, key } = req.integration;
  res.json({
    success: true,
    data: {
      application: {
        id: application._id, name: application.name, slug: application.slug,
        environment: application.environment, company_id: application.companyId,
        rate_limit_per_minute: application.rateLimitPerMinute, monthly_quota: application.monthlyQuota,
      },
      key: { id: key._id, name: key.name, prefix: key.prefix, last4: key.last4, scopes: key.scopes, expires_at: key.expiresAt },
    },
  });
});

router.get('/companies/:companyId', scoped('companies:read'), async (req, res) => {
  const companyId = tenant(req, res);
  if (!companyId) return;
  try {
    const company = await Company.findById(companyId)
      .select('name description phone email website location neighborhood city state country openingHours logo backgroundImage galleryImages isVerified createdAt')
      .lean();
    if (!company) return apiError(res, 404, 'Entreprise introuvable.', 'COMPANY_NOT_FOUND');
    return res.json({ success: true, data: company });
  } catch (error) {
    return commonError(res, error, 'Impossible de charger l’entreprise.', 'COMPANY_READ_FAILED');
  }
});

router.get('/companies/:companyId/customers', scoped('customers:read'), async (req, res) => {
  const companyId = tenant(req, res);
  if (!companyId) return;
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { companyId };
    if (req.query.status && ['lead', 'active', 'inactive'].includes(String(req.query.status))) filter.status = String(req.query.status);
    const [customers, total] = await Promise.all([
      Customer.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Customer.countDocuments(filter),
    ]);
    return res.json({ success: true, data: customers, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return commonError(res, error, 'Impossible de charger les clients.', 'CUSTOMERS_READ_FAILED');
  }
});

router.post('/companies/:companyId/customers', scoped('customers:write'), async (req, res) => {
  const companyId = tenant(req, res);
  if (!companyId) return;
  try {
    const input = normalizeCustomerInput(req.body || {});
    const customer = await Customer.create({
      ...input,
      companyId,
      createdBy: req.integration.application.ownerId,
    });
    void publishIntegrationEventSafe({
      companyId,
      eventType: 'customer.created',
      idempotencyKey: `customer.created:${customer._id}`,
      source: 'public-api',
      data: {
        customer_id: String(customer._id),
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        status: customer.status,
        tags: customer.tags,
        created_at: customer.createdAt,
      },
    });
    return res.status(201).json({ success: true, data: customer });
  } catch (error) {
    if (error?.name === 'ValidationError') return apiError(res, 400, error.message, 'VALIDATION_ERROR');
    return commonError(res, error, 'Impossible de créer le client.', 'CUSTOMERS_WRITE_FAILED');
  }
});

router.get('/companies/:companyId/orders', scoped('orders:read'), async (req, res) => {
  const companyId = tenant(req, res);
  if (!companyId) return;
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { companyId };
    if (req.query.status) filter.status = String(req.query.status);
    const [orders, total] = await Promise.all([
      SalesOrder.find(filter)
        .select('orderNumber status channel fulfillmentType paymentMethod paymentStatus totalMinor paidMinor currency lines createdAt confirmedAt fulfilledAt cancelledAt')
        .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      SalesOrder.countDocuments(filter),
    ]);
    return res.json({ success: true, data: orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return commonError(res, error, 'Impossible de charger les commandes.', 'ORDERS_READ_FAILED');
  }
});

router.get('/companies/:companyId/rewards', scoped('rewards:read'), async (req, res) => {
  const companyId = tenant(req, res);
  if (!companyId) return;
  try {
    const { page, limit } = normalizePagination(req.query.page, req.query.limit);
    const filter = { companyId };
    if (req.query.status) filter.status = String(req.query.status);
    const [rewards, total] = await Promise.all([
      GoOnRewardOffer.find(filter)
        .select('title description pointsCost quantityLimit reservedQuantity redeemedQuantity status startsAt expiresAt conditions createdAt')
        .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      GoOnRewardOffer.countDocuments(filter),
    ]);
    return res.json({ success: true, data: rewards, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return commonError(res, error, 'Impossible de charger les récompenses.', 'REWARDS_READ_FAILED');
  }
});

module.exports = router;
