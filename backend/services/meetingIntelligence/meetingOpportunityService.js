const { clampUnit, hashId, safeText, splitSentences } = require('./utils');

const OPPORTUNITY_TYPES = {
  vente: {
    keywords: ['acheter', 'commander', 'devis', 'offre', 'signature', 'contrat', 'intéressé', 'proposition commerciale', 'budget pour', 'investir'],
    label: 'Vente',
  },
  upsell: {
    keywords: ['upgrade', 'upsell', 'option supplémentaire', 'fonctionnalité en plus', 'passer à', 'pack supérieur', 'extension', 'module additionnel', 'plus de licences'],
    label: 'Upsell',
  },
  partenariat: {
    keywords: ['partenariat', 'partenaire', 'collaboration', 'alliance', 'revendeur', 'intégration partenaire', 'co-développement'],
    label: 'Partenariat',
  },
  nouveau_projet: {
    keywords: ['nouveau projet', 'nouvelle phase', 'lancement', 'prochaine phase', 'chantier', 'nouveau besoin', 'autre projet', 'future version'],
    label: 'Nouveau projet',
  },
  fidelisation: {
    keywords: ['fidélisation', 'renouvellement', 'renouveler', 'satisfait', 'confiance', 'suivi régulier', 'accompagnement', 'long terme', 'reconduction'],
    label: 'Fidélisation',
  },
  recommandation: {
    keywords: ['recommandation', 'recommander', 'référence', 'témoignage', 'avis positif', 'bouche à oreille', 'présenter à'],
    label: 'Recommandation',
  },
  expansion: {
    keywords: ['expansion', 'nouveau marché', 'international', 'nouvelle région', 'ouvrir', 'croissance', 'scalabilité', 'déploiement international'],
    label: 'Expansion',
  },
};

function matchOpportunityTypes(sentence) {
  const lower = sentence.toLowerCase();
  const matched = [];
  for (const [type, config] of Object.entries(OPPORTUNITY_TYPES)) {
    const hits = config.keywords.reduce((sum, keyword) => sum + (lower.includes(keyword) ? 1 : 0), 0);
    if (hits > 0) matched.push({ type, hits });
  }
  return matched.sort((a, b) => b.hits - a.hits);
}

function extractPotentialValue(sentence) {
  const match = sentence.match(/(\d[\d\s.,]*\s?(?:€|eur(?:os?)?|k€|M€|\$|usd))/i);
  return match ? safeText(match[0], 80) : '';
}

function extractOpportunities({ preprocessing = {} } = {}) {
  const sentences = splitSentences(preprocessing.cleanedText || '');
  const opportunities = [];
  const seen = new Set();
  for (const sentence of sentences) {
    if (sentence.length < 8) continue;
    const matches = matchOpportunityTypes(sentence);
    if (!matches.length) continue;
    for (const { type } of matches.slice(0, 2)) {
      const key = `${type}:${sentence.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const positive = /\b(satisfait|intéressé|accord|opportunité|super|parfait|merci|confiance|réussi)\b/i.test(sentence);
      const confidence = clampUnit(0.5 + (positive ? 0.16 : 0) + Math.min(0.16, matches[0].hits * 0.07));
      opportunities.push({
        opportunityId: hashId('opp', key),
        type,
        description: safeText(sentence, 400),
        potentialValue: extractPotentialValue(sentence),
        confidence,
        evidence: safeText(sentence, 500),
      });
      if (opportunities.length >= 25) break;
    }
    if (opportunities.length >= 25) break;
  }
  return opportunities;
}

function normalizeOpportunities(aiValue = [], fallback = []) {
  const source = Array.isArray(aiValue) ? aiValue : (Array.isArray(aiValue?.opportunities) ? aiValue.opportunities : []);
  const items = source.length ? source : fallback;
  const byText = new Map();
  for (const entry of items) {
    const raw = entry && typeof entry === 'object' ? entry : { description: String(entry || '') };
    const description = safeText(raw.description || raw.opportunity || raw.title || '', 400);
    if (!description) continue;
    const rawType = String(raw.type || raw.category || 'autre').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const aliases = { nouveau_projet: ['nouveau_projet', 'new_project', 'projet'], fidelisation: ['fidelisation', 'fidélisation', 'loyalty'] };
    let type = Object.prototype.hasOwnProperty.call(OPPORTUNITY_TYPES, rawType) ? rawType : 'autre';
    for (const [canonical, candidates] of Object.entries(aliases)) {
      if (candidates.includes(rawType)) type = canonical;
    }
    const key = `${type}:${description.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim()}`;
    if (byText.has(key)) continue;
    byText.set(key, {
      opportunityId: safeText(raw.opportunityId, 80) || hashId('opp', key),
      type,
      description,
      potentialValue: safeText(raw.potentialValue || raw.value || '', 160),
      confidence: clampUnit(raw.confidence, 0.6),
      evidence: safeText(raw.evidence || raw.source || '', 500),
    });
  }
  return [...byText.values()].slice(0, 30);
}

module.exports = {
  OPPORTUNITY_TYPES,
  extractPotentialValue,
  extractOpportunities,
  matchOpportunityTypes,
  normalizeOpportunities,
};
