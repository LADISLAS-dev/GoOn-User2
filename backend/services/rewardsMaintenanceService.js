'use strict';

const { releaseAllExpiredRewardRedemptions } = require('./goOnRewardOfferService');
const { reconcileCancelledOrderRewards } = require('./goOnRewardsService');
const { notifyExpiringRewardReservations, notifyDailyRewardsDigest } = require('./rewardsNotificationService');

// Runs inside the web service, so it works on Render without an external cron.
// One run releases expired reward reservations and retries missing point reversals.
const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;
const INTERVAL_MS = Number(process.env.REWARDS_MAINTENANCE_INTERVAL_MS) > 0
  ? Number(process.env.REWARDS_MAINTENANCE_INTERVAL_MS)
  : DEFAULT_INTERVAL_MS;

let timer = null;
let isRunning = false;

async function runRewardsMaintenance(now = new Date()) {
  if (isRunning) return { skipped: true, released: 0, reversed: 0 };
  isRunning = true;
  try {
    const released = await releaseAllExpiredRewardRedemptions(now);
    const reversed = await reconcileCancelledOrderRewards();
    const expiring = await notifyExpiringRewardReservations(now);
    const digests = await notifyDailyRewardsDigest(now);
    if (released || reversed || expiring || digests) {
      console.log(`[REWARDS] released ${released} expired reservation(s), reversed ${reversed} cancelled order(s), warned ${expiring} reservation(s), sent ${digests} digest(s)`);
    }
    return { skipped: false, released, reversed, expiring, digests };
  } catch (error) {
    console.error('[REWARDS] maintenance failed:', error?.message || error);
    return { skipped: false, released: 0, reversed: 0, error: error?.message || String(error) };
  } finally {
    isRunning = false;
  }
}

function startRewardsMaintenanceService() {
  if (timer) return;
  if (String(process.env.REWARDS_MAINTENANCE_DISABLED || '').toLowerCase() === 'true') {
    console.log('[REWARDS] maintenance disabled by REWARDS_MAINTENANCE_DISABLED');
    return;
  }
  void runRewardsMaintenance();
  timer = setInterval(() => { void runRewardsMaintenance(); }, INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();
  console.log(`[REWARDS] maintenance started (every ${Math.round(INTERVAL_MS / 60000)} min)`);
}

function stopRewardsMaintenanceService() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

module.exports = { runRewardsMaintenance, startRewardsMaintenanceService, stopRewardsMaintenanceService };
