'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
const logger = require('../utils/structuredLogger');
const metrics = require('../utils/metrics');

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const SLOW_REQUEST_MS = Math.max(100, Number(process.env.SLOW_REQUEST_MS) || 1000);

function requestContext(req, res, next) {
  const incoming = String(req.get('x-request-id') || req.get('x-correlation-id') || '').trim();
  req.id = REQUEST_ID_PATTERN.test(incoming) ? incoming : crypto.randomUUID();
  res.locals.requestId = req.id;
  res.setHeader('x-request-id', req.id);
  next();
}

function accessLog(req, res, next) {
  const startedAt = process.hrtime.bigint();
  metrics.beginRequest();
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    metrics.endRequest();
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    metrics.recordRequest(req, res, durationMs);
    const meta = {
      requestId: req.id,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs),
    };
    if (durationMs >= SLOW_REQUEST_MS) logger.warn('Slow request', meta);
    else logger.info('Request', meta);
  };
  res.on('finish', finish);
  res.on('close', finish);
  next();
}

function metricsEndpoint(req, res) {
  const token = String(process.env.METRICS_TOKEN || '').trim();
  if (token) {
    const provided = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (provided !== token) return res.status(401).json({ error: 'Metrics token required.' });
  }
  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  return res.status(200).send(metrics.renderMetrics());
}

function healthLive(req, res) {
  return res.status(200).json({ status: 'ok', uptime: process.uptime() });
}

function healthReady(req, res) {
  const dbReady = mongoose.connection.readyState === 1;
  const workers = metrics.getWorkerStatuses();
  const workersReady = Object.values(workers).every(Boolean);
  const ready = dbReady && workersReady;
  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    db: dbReady ? 'connected' : 'disconnected',
    workers,
    uptime: process.uptime(),
  });
}

function health(req, res) {
  return res.status(200).json({
    status: 'ok',
    uptime: process.uptime(),
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    workers: metrics.getWorkerStatuses(),
  });
}

function notFound(req, res) {
  return res.status(404).json({ error: 'Not found', requestId: req.id });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status = Number(error?.status || error?.statusCode) || (error?.name === 'MulterError' ? 400 : 500);
  const safeStatus = status >= 400 && status < 600 ? status : 500;
  logger.error('Request failed', {
    requestId: req.id,
    method: req.method,
    path: req.path,
    status: safeStatus,
    error: String(error?.message || error).slice(0, 300),
  });
  const message = safeStatus >= 500 ? 'Internal server error' : String(error?.message || 'Invalid request');
  return res.status(safeStatus).json({ error: message, requestId: req.id });
}

module.exports = {
  requestContext,
  accessLog,
  metricsEndpoint,
  healthLive,
  healthReady,
  health,
  notFound,
  errorHandler,
  SLOW_REQUEST_MS,
};
