'use strict';

const LEVEL_WEIGHT = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN_LEVEL = String(process.env.LOG_LEVEL || 'info').toLowerCase();
const JSON_LOGS = String(process.env.LOG_FORMAT || '').toLowerCase() === 'json'
  || String(process.env.NODE_ENV || '').toLowerCase() === 'production';

function shouldLog(level) {
  return (LEVEL_WEIGHT[level] || 20) >= (LEVEL_WEIGHT[MIN_LEVEL] || 20);
}

function write(level, message, meta = {}) {
  if (!shouldLog(level)) return;
  const entry = {
    time: new Date().toISOString(),
    level,
    message: String(message || ''),
    ...meta,
  };
  if (JSON_LOGS) {
    const line = JSON.stringify(entry);
    if (level === 'error') process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
    return;
  }
  const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log';
  console[method](`[${level.toUpperCase()}] ${entry.time} ${entry.message}`, Object.keys(meta).length ? meta : '');
}

module.exports = {
  debug: (message, meta) => write('debug', message, meta),
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),
  write,
  JSON_LOGS,
};
