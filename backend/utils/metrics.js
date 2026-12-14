'use strict';

const BUCKETS = [25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const counters = new Map();
const histograms = new Map();
const workerStatus = new Map();
let inFlight = 0;

function keyFor(labels) {
  return Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}="${String(value).replace(/["\\]/g, '')}"`)
    .join(',');
}

function increment(name, labels = {}, value = 1) {
  const key = `${name}{${keyFor(labels)}}`;
  counters.set(key, (counters.get(key) || 0) + value);
}

function observe(name, labels = {}, value = 0) {
  const key = `${name}{${keyFor(labels)}}`;
  if (!histograms.has(key)) {
    histograms.set(key, { count: 0, sum: 0, buckets: BUCKETS.map(() => 0) });
  }
  const histogram = histograms.get(key);
  histogram.count += 1;
  histogram.sum += Number(value) || 0;
  BUCKETS.forEach((bucket, index) => {
    if (value <= bucket) histogram.buckets[index] += 1;
  });
}

function normalizeRoute(req) {
  if (req.route?.path) return `${req.baseUrl || ''}${req.route.path}`;
  return String(req.path || '/')
    .replace(/[0-9a-f]{24}/gi, ':id')
    .replace(/\/\d+/g, '/:number')
    .slice(0, 160);
}

function recordRequest(req, res, durationMs) {
  const labels = {
    method: String(req.method || 'GET').toUpperCase(),
    route: normalizeRoute(req),
    status: String(res.statusCode || 500),
  };
  increment('goon_http_requests_total', labels);
  observe('goon_http_request_duration_ms', {
    method: labels.method,
    route: labels.route,
  }, durationMs);
  if (res.statusCode >= 500) increment('goon_http_server_errors_total', { route: labels.route });
}

function setWorkerStatus(name, status) {
  workerStatus.set(String(name), Boolean(status));
}

function getWorkerStatuses() {
  return Object.fromEntries([...workerStatus.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function renderMetrics() {
  const lines = [
    '# HELP goon_http_requests_total Total HTTP requests.',
    '# TYPE goon_http_requests_total counter',
  ];
  for (const [key, value] of [...counters.entries()].sort()) lines.push(`${key} ${value}`);

  lines.push('# HELP goon_http_request_duration_ms HTTP request duration in milliseconds.');
  lines.push('# TYPE goon_http_request_duration_ms histogram');
  for (const [key, histogram] of [...histograms.entries()].sort()) {
    const braceIndex = key.indexOf('{');
    const metricName = key.slice(0, braceIndex);
    const labels = key.slice(braceIndex + 1, -1);
    const withLabels = (suffix, extra = '') => `${metricName}${suffix}{${labels}${extra}}`;
    BUCKETS.forEach((bucket, index) => {
      lines.push(`${withLabels('_bucket', `,le="${bucket}"`)} ${histogram.buckets[index]}`);
    });
    lines.push(`${withLabels('_bucket', ',le="+Inf"')} ${histogram.count}`);
    lines.push(`${withLabels('_sum')} ${histogram.sum}`);
    lines.push(`${withLabels('_count')} ${histogram.count}`);
  }

  lines.push('# HELP goon_http_requests_in_flight Current in-flight HTTP requests.');
  lines.push('# TYPE goon_http_requests_in_flight gauge');
  lines.push(`goon_http_requests_in_flight ${inFlight}`);
  lines.push('# HELP goon_process_uptime_seconds Process uptime in seconds.');
  lines.push('# TYPE goon_process_uptime_seconds gauge');
  lines.push(`goon_process_uptime_seconds ${process.uptime().toFixed(3)}`);
  lines.push('# HELP goon_process_resident_memory_bytes Resident memory in bytes.');
  lines.push('# TYPE goon_process_resident_memory_bytes gauge');
  lines.push(`goon_process_resident_memory_bytes ${process.memoryUsage().rss}`);
  lines.push('# HELP goon_worker_up Background worker status (1 up, 0 down).');
  lines.push('# TYPE goon_worker_up gauge');
  for (const [name, up] of Object.entries(getWorkerStatuses())) {
    lines.push(`goon_worker_up{worker="${name}"} ${up ? 1 : 0}`);
  }
  return `${lines.join('\n')}\n`;
}

function beginRequest() {
  inFlight += 1;
}

function endRequest() {
  inFlight = Math.max(0, inFlight - 1);
}

function getSnapshot() {
  const requests = [...counters.entries()]
    .filter(([key]) => key.startsWith('goon_http_requests_total'))
    .reduce((sum, [, value]) => sum + Number(value || 0), 0);
  const serverErrors = [...counters.entries()]
    .filter(([key]) => key.startsWith('goon_http_server_errors_total'))
    .reduce((sum, [, value]) => sum + Number(value || 0), 0);
  const crashes = [...counters.entries()]
    .filter(([key]) => key.startsWith('goon_process_crashes_total'))
    .reduce((sum, [, value]) => sum + Number(value || 0), 0);
  const durationRows = [...histograms.entries()]
    .filter(([key]) => key.startsWith('goon_http_request_duration_ms'))
    .map(([, histogram]) => histogram);
  const durationCount = durationRows.reduce((sum, row) => sum + row.count, 0);
  const durationSum = durationRows.reduce((sum, row) => sum + row.sum, 0);
  return {
    requests,
    serverErrors,
    crashes,
    averageResponseMs: durationCount ? Number((durationSum / durationCount).toFixed(1)) : 0,
    errorRate: requests ? (serverErrors / requests) * 100 : 0,
    inFlight,
    uptimeSeconds: process.uptime(),
    memoryRssBytes: process.memoryUsage().rss,
    workers: getWorkerStatuses(),
  };
}

module.exports = {
  BUCKETS,
  increment,
  observe,
  recordRequest,
  normalizeRoute,
  setWorkerStatus,
  getWorkerStatuses,
  getSnapshot,
  renderMetrics,
  beginRequest,
  endRequest,
};
