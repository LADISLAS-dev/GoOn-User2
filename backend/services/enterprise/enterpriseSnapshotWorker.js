'use strict';

const { enterpriseMetricsService } = require('./enterpriseMetricsService');

const DEFAULT_INTERVAL_MS = 30 * 60 * 1000;

function createEnterpriseSnapshotWorker({ metricsService = enterpriseMetricsService, intervalMs = DEFAULT_INTERVAL_MS, logger = console } = {}) {
  let timer = null;
  let running = false;
  async function tick() {
    if (running) return { skipped: true, reason: 'overlap' };
    running = true;
    try {
      const data = await metricsService.getExecutiveOverview({ days: 30, force: true });
      return { skipped: false, generatedAt: data.generatedAt };
    } catch (error) {
      logger.warn?.('[ENTERPRISE] snapshot refresh failed', { error: String(error?.message || error) });
      return { skipped: false, error: String(error?.message || error) };
    } finally {
      running = false;
    }
  }
  function start() {
    if (timer) return stop;
    timer = setInterval(() => { tick().catch(() => {}); }, Math.max(60000, Number(intervalMs) || DEFAULT_INTERVAL_MS));
    timer.unref?.();
    return stop;
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  return { start, stop, tick, isRunning: () => Boolean(timer) };
}

const enterpriseSnapshotWorker = createEnterpriseSnapshotWorker();

module.exports = { DEFAULT_INTERVAL_MS, createEnterpriseSnapshotWorker, enterpriseSnapshotWorker };
