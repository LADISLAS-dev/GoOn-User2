const { merchantCampaignService } = require('./merchantCampaignService');

const INTERVAL_MS = 60 * 1000;
let timer = null;
let running = false;

async function runOnce() {
  if (running) return { skipped: 'busy' };
  running = true;
  try {
    return await merchantCampaignService.processDueCampaigns({ limit: 5 });
  } finally {
    running = false;
  }
}

function startMerchantCampaignWorker() {
  if (timer) return timer;
  timer = setInterval(() => {
    runOnce().catch((error) => {
      console.error('Merchant campaign worker failed:', error?.message || error);
    });
  }, INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

function stopMerchantCampaignWorker() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

module.exports = { INTERVAL_MS, runOnce, startMerchantCampaignWorker, stopMerchantCampaignWorker };
