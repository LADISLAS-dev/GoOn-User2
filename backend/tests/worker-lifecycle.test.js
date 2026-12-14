'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { merchantCampaignService } = require('../services/merchantCampaignService');
const {
  runOnce,
  startMerchantCampaignWorker,
  stopMerchantCampaignWorker,
} = require('../services/merchantCampaignWorker');
const { stopAppointmentReminderService } = require('../services/appointmentReminderService');
const { stopNotificationDigestService } = require('../services/notificationDigestService');
const { stopAdminCommunicationWorker } = require('../services/adminCommunicationService');
const { stopRewardsMaintenanceService } = require('../services/rewardsMaintenanceService');

test('merchant campaign worker refuses overlapping runs', async () => {
  const original = merchantCampaignService.processDueCampaigns;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  merchantCampaignService.processDueCampaigns = async () => {
    await gate;
    return { processed: 1 };
  };
  try {
    const first = runOnce();
    const second = await runOnce();
    assert.deepEqual(second, { skipped: 'busy' });
    release();
    assert.deepEqual(await first, { processed: 1 });
  } finally {
    merchantCampaignService.processDueCampaigns = original;
  }
});

test('merchant campaign worker starts once and stops cleanly', () => {
  const first = startMerchantCampaignWorker();
  const second = startMerchantCampaignWorker();
  assert.equal(first, second);
  stopMerchantCampaignWorker();
  stopMerchantCampaignWorker();
  const restarted = startMerchantCampaignWorker();
  assert.ok(restarted);
  stopMerchantCampaignWorker();
});

test('worker stop functions are safe when workers never started', () => {
  assert.doesNotThrow(() => stopAppointmentReminderService());
  assert.doesNotThrow(() => stopNotificationDigestService());
  assert.doesNotThrow(() => stopAdminCommunicationWorker());
  assert.doesNotThrow(() => stopRewardsMaintenanceService());
});
