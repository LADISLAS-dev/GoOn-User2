const { createBaseWorker } = require('./workerRuntime');
const dailyBriefService = require('../services/dailyBriefService');
const smartAutomationService = require('../services/smartAutomationService');

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;

function createAIExperienceWorker({
  intervalMs = Number(process.env.AI_EXPERIENCE_WORKER_INTERVAL_MS) || DEFAULT_INTERVAL_MS,
  runMorningBriefSweep = dailyBriefService.runMorningBriefSweep,
  runAutomationSweep = smartAutomationService.runAutomationSweep,
  enabled = String(process.env.AI_EXPERIENCE_WORKER_ENABLED || 'true').toLowerCase() !== 'false',
  persistHealth = true,
  healthModel = null,
  logger = console,
  now = () => new Date(),
} = {}) {
  return createBaseWorker({
    name: 'aiExperience',
    intervalMs,
    enabled,
    persistHealth,
    healthModel,
    logger,
    now,
    tick: async ({ now: tickNow }) => {
      const briefs = await runMorningBriefSweep({ now: tickNow, trigger: 'scheduled' });
      let automations = null;
      try {
        automations = await runAutomationSweep({ now: tickNow });
      } catch (error) {
        automations = { checked: 0, processed: 0, error: String(error?.message || error).slice(0, 200) };
      }
      return { briefs, automations };
    },
  });
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  createAIExperienceWorker,
};
