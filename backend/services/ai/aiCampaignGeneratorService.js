'use strict';

const mongoose = require('mongoose');
const Company = require('../../models/company');
const { campaignSuggestionService } = require('../campaignSuggestionService');

const TYPES = ['inactive', 'lunch', 'weekend', 'birthday', 'new', 'vip'];

const TYPE_TO_SUGGESTION = {
  inactive: 'reactivate-inactive',
  new: 'welcome-new-customers',
  vip: 'vip-members',
};

function nextWeekday(now, weekday, hour, minute = 0) {
  const date = new Date(now);
  date.setHours(hour, minute, 0, 0);
  const delta = (weekday - date.getDay() + 7) % 7;
  if (delta === 0 && date <= now) date.setDate(date.getDate() + 7);
  else date.setDate(date.getDate() + delta);
  return date;
}

function buildCampaignDraft({ type, suggestion, now = new Date(), companyName = '' } = {}) {
  const key = TYPES.includes(type) ? type : 'inactive';
  const base = suggestion || {};
  const templates = {
    lunch: {
      name: 'Promotion déjeuner',
      audience: 'all',
      messageTitle: 'Votre pause déjeuner nous attend',
      messageBody: 'Profitez de notre offre déjeuner cette semaine. Commandez avant 14 h et récupérez votre repas sur place.',
      reason: 'Créneau déjeuner : les commandes sont souvent concentrées autour de midi.',
      scheduledAt: nextWeekday(now, 1, 11, 30),
    },
    weekend: {
      name: 'Promotion week-end',
      audience: 'all',
      messageTitle: 'Le week-end commence ici',
      messageBody: 'Réservez votre table ou commandez votre menu du week-end. Places limitées.',
      reason: 'Les commandes du week-end peuvent être préparées dès le vendredi.',
      scheduledAt: nextWeekday(now, 5, 17, 0),
    },
    birthday: {
      name: 'Attention anniversaire',
      audience: 'loyal',
      messageTitle: 'Une attention pour votre anniversaire',
      messageBody: 'Signalez votre anniversaire lors de votre prochaine visite pour recevoir une attention de notre part.',
      reason: 'Aucune date d’anniversaire n’est stockée : la campagne invite le client à se signaler, sans supposer une date.',
      scheduledAt: null,
    },
  };
  const template = templates[key] || {
    name: base.title || 'Campagne de réactivation',
    audience: base.audience || 'inactive',
    messageTitle: base.messageTitle || 'Votre commerce vous attend',
    messageBody: base.messageBody || 'Cela fait un moment. Revenez nous voir et découvrez ce qui a changé.',
    reason: base.reason || 'Campagne proposée à partir de votre activité récente.',
    scheduledAt: null,
  };
  return {
    type: key,
    name: String(template.name || base.title || 'Campagne IA').slice(0, 120),
    audience: String(template.audience || base.audience || 'all'),
    messageTitle: String(template.messageTitle || base.messageTitle || '').slice(0, 80),
    messageBody: String(template.messageBody || base.messageBody || '').slice(0, 500),
    scheduledAt: template.scheduledAt ? new Date(template.scheduledAt).toISOString() : null,
    durationDays: 1,
    budgetMinor: 0,
    currency: 'USD',
    reason: String(template.reason || base.reason || '').slice(0, 400),
    confidence: Number(base.expectedOpenRate) > 0 ? 0.62 : 0.55,
    dataSources: ['customers', 'sales_orders', 'rewards'],
    requiresApproval: true,
    companyName: String(companyName || '').slice(0, 120),
    generatedAt: now.toISOString(),
    note: 'Brouillon uniquement. Aucun message n’est envoyé sans validation du commerçant.',
  };
}

async function generateCampaignDraft({ companyId, type = 'inactive' } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
  }
  if (!TYPES.includes(type)) {
    throw Object.assign(new Error('Type de campagne IA invalide.'), { status: 400 });
  }
  const [company, suggestions] = await Promise.all([
    Company.findById(companyId).select('name').lean(),
    campaignSuggestionService.getSuggestions({ companyId }),
  ]);
  if (!company) throw Object.assign(new Error('Entreprise introuvable.'), { status: 404 });
  const wantedKey = TYPE_TO_SUGGESTION[type];
  const suggestion = wantedKey
    ? (suggestions.suggestions || []).find((row) => row.key === wantedKey) || null
    : null;
  return buildCampaignDraft({ type, suggestion, companyName: company.name });
}

module.exports = { TYPES, buildCampaignDraft, generateCampaignDraft, nextWeekday };
