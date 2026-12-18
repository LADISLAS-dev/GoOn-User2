'use strict';

const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const { rateLimit } = require('express-rate-limit');

const RATE_WINDOW_MS = Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000);
const RATE_MAX = Math.max(1, Number(process.env.RATE_LIMIT_MAX) || 600);

function allowedOrigins() {
  return String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

// Local web consoles (admin-web, merchant-web) run on Vite during development.
const LOCAL_DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function buildCorsOptions() {
  const origins = allowedOrigins();
  const production = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  return {
    origin(origin, callback) {
      // Mobile apps and server-to-server calls do not send an Origin header.
      if (!origin) return callback(null, true);
      // Production must fail closed: an empty allowlist must never mean "all origins".
      if (!origins.length) {
        if (production) return callback(new Error('CORS_ORIGINS must be configured in production.'));
        return callback(null, true);
      }
      const normalized = String(origin).replace(/\/$/, '');
      if (origins.includes(normalized)) return callback(null, true);
      if (!production && LOCAL_DEV_ORIGIN.test(normalized)) return callback(null, true);
      return callback(new Error('Origin not allowed by CORS.'));
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Request-Id', 'X-Correlation-Id', 'X-Admin-Assistance-Session', 'X-API-Key', 'X-GoOn-Signature', 'X-GoOn-Event', 'X-App-Language', 'X-Country-Code', 'X-Timezone', 'X-Device-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  };
}

const helmetMiddleware = helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
});

const compressionMiddleware = compression({ threshold: 1024 });

const corsMiddleware = cors(buildCorsOptions());

const rateLimiter = rateLimit({
  windowMs: RATE_WINDOW_MS,
  max: RATE_MAX,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) => req.path === '/health'
    || req.path.startsWith('/health/')
    || req.path === '/metrics'
    || req.path.startsWith('/online-payments/webhooks/')
    || req.path.startsWith('/api/payments/stripe/webhook')
    || req.path.startsWith('/api/payments/paypal/webhook')
    || req.path.startsWith('/subscriptions/webhooks/'),
  message: { error: 'Too many requests. Try again later.' },
});

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValue(value, depth = 0) {
  if (depth > 8 || value == null) return value;
  if (Buffer.isBuffer(value)) return value;
  if (Array.isArray(value)) return value.map((entry) => sanitizeValue(entry, depth + 1));
  if (typeof value !== 'object') return value;
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    if (BLOCKED_KEYS.has(key) || key.startsWith('$') || key.includes('.')) continue;
    clean[key] = sanitizeValue(entry, depth + 1);
  }
  return clean;
}

function sanitizeRequest(req, res, next) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeValue(req.query);
  }
  next();
}

module.exports = {
  buildCorsOptions,
  allowedOrigins,
  helmetMiddleware,
  compressionMiddleware,
  corsMiddleware,
  rateLimiter,
  sanitizeRequest,
  sanitizeValue,
  RATE_WINDOW_MS,
  RATE_MAX,
};
