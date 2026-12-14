'use strict';

const aiEngine = require('./aiEngine');
const { buildUserRecommendations } = require('./aiUserRecommendationService');
const { buildMerchantAssistant } = require('./aiMerchantAssistantService');
const { generateCampaignDraft } = require('./aiCampaignGeneratorService');
const { buildAnalyticsForecasts } = require('./aiAnalyticsService');
const { buildGamificationSuggestions } = require('./aiGamificationSuggestionService');

let registered = false;

function registerAIModules() {
  if (registered) return;
  registered = true;
  aiEngine.registerModule({
    key: 'user_recommendations',
    run: (context) => buildUserRecommendations(context),
  });
  aiEngine.registerModule({
    key: 'merchant_assistant',
    run: (context) => buildMerchantAssistant(context),
  });
  aiEngine.registerModule({
    key: 'campaign_generator',
    run: (context) => generateCampaignDraft(context),
  });
  aiEngine.registerModule({
    key: 'analytics_forecast',
    run: (context) => buildAnalyticsForecasts(context),
  });
  aiEngine.registerModule({
    key: 'gamification_suggestions',
    run: (context) => buildGamificationSuggestions(context),
  });
}

registerAIModules();

module.exports = { registerAIModules };
