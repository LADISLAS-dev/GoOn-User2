const { clampUnit, hashId, normalizeArray, safeText, splitSentences } = require('./utils');

const RISK_CATEGORIES = {
  budget: {
    keywords: ['budget', 'coût', 'coûts', 'prix', 'dépassement', 'trop cher', 'onéreux', 'économies', 'dépense', 'enveloppe'],
    label: 'Budget',
    impact: 'Pression possible sur le budget ou la rentabilité.',
  },
  retard: {
    keywords: ['retard', 'retardé', 'en retard', 'délai', 'deadline', 'pas prêt', 'manque de temps', 'glissement', 'reporté', 'après la date'],
    label: 'Retard',
    impact: 'Risque de glissement du planning ou des engagements.',
  },
  conflit: {
    keywords: ['conflit', 'désaccord', 'colère', 'tension', 'dispute', 'opposition', 'blocage relationnel', 'insatisfaction interne'],
    label: 'Conflit',
    impact: 'Risque d’altération de la relation ou de la collaboration.',
  },
  juridique: {
    keywords: ['juridique', 'avocat', 'clause', 'litige', 'tribunal', 'rgpd', 'conformité', 'non conforme', 'illégal', 'contentieux', 'responsabilité'],
    label: 'Problème juridique',
    impact: 'Exposition juridique ou conformité à vérifier.',
  },
  insatisfaction_client: {
    keywords: ['insatisfait', 'mécontent', 'déçu', 'plainte', 'réclamation', 'pas satisfait', 'mauvais retour', 'colère client', 'perte de confiance'],
    label: 'Insatisfaction client',
    impact: 'Risque de perte de confiance ou de renouvellement.',
  },
  blocage_technique: {
    keywords: ['bug', 'panne', 'technique', 'bloqué', 'blocage', 'indisponible', 'erreur', 'ne fonctionne pas', 'dysfonctionnement', 'incident'],
    label: 'Blocage technique',
    impact: 'Risque de ralentissement technique ou de non-livraison.',
  },
  dependance: {
    keywords: ['dépend', 'dépendance', 'dépend de', 'prestataire', 'fournisseur', 'sous-traitant', 'tiers', 'attente de', 'bloqué par'],
    label: 'Dépendance',
    impact: 'Dépendance externe pouvant bloquer l’avancement.',
  },
  risque_financier: {
    keywords: ['financier', 'trésorerie', 'impayé', 'paiement', 'facture', 'perte financière', 'rentabilité', 'marge', 'financement'],
    label: 'Risque financier',
    impact: 'Impact financier potentiel à quantifier.',
  },
};

const SEVERITY_RULES = [
  { regex: /\b(critique|catastrophique|immédiat|inacceptable|très grave|bloquant total)\b/i, severity: 'critical' },
  { regex: /\b(urgent|grave|majeur|important|fort|beaucoup de retard|dépassement)\b/i, severity: 'high' },
  { regex: /\b(minime|faible|léger|peu|éventuel|potentiel)\b/i, severity: 'low' },
];

function detectSeverity(sentence, category) {
  for (const rule of SEVERITY_RULES) {
    if (rule.regex.test(sentence)) return rule.severity;
  }
  if (category === 'juridique' || category === 'insatisfaction_client' || category === 'risque_financier') return 'high';
  if (category === 'retard' || category === 'blocage_technique') return 'medium';
  return 'medium';
}

function matchRiskCategories(sentence) {
  const lower = sentence.toLowerCase();
  const matched = [];
  for (const [category, config] of Object.entries(RISK_CATEGORIES)) {
    const hits = config.keywords.reduce((sum, keyword) => sum + (lower.includes(keyword) ? 1 : 0), 0);
    if (hits > 0) matched.push({ category, hits });
  }
  return matched.sort((a, b) => b.hits - a.hits);
}

function extractRisks({ preprocessing = {} } = {}) {
  const sentences = splitSentences(preprocessing.cleanedText || '');
  const risks = [];
  const seen = new Set();
  for (const sentence of sentences) {
    if (sentence.length < 8) continue;
    const categories = matchRiskCategories(sentence);
    if (!categories.length) continue;
    // A sentence can contain at most two distinct risk categories.
    for (const { category } of categories.slice(0, 2)) {
      const key = `${category}:${sentence.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const config = RISK_CATEGORIES[category];
      const severity = detectSeverity(sentence, category);
      const explicitRisk = /\b(risque|problème|attention|inquiétude|bloqué|insatisfait|retard|litige)\b/i.test(sentence);
      const confidence = clampUnit(
        0.5
        + (explicitRisk ? 0.18 : 0)
        + (categories[0].category === category ? 0.1 : 0)
        + Math.min(0.12, categories[0].hits * 0.05)
        - (sentence.length > 400 ? 0.05 : 0)
      );
      risks.push({
        riskId: hashId('rsk', key),
        category,
        description: safeText(sentence, 400),
        severity,
        impact: config.impact,
        confidence,
        evidence: safeText(sentence, 500),
      });
      if (risks.length >= 30) break;
    }
    if (risks.length >= 30) break;
  }
  return risks;
}

function normalizeRisks(aiValue = [], fallback = []) {
  const source = Array.isArray(aiValue) ? aiValue : (Array.isArray(aiValue?.risks) ? aiValue.risks : []);
  const items = source.length ? source : fallback;
  const byText = new Map();
  for (const entry of items) {
    const raw = entry && typeof entry === 'object' ? entry : { description: String(entry || '') };
    const description = safeText(raw.description || raw.risk || raw.title || '', 400);
    if (!description) continue;
    const categoryKey = String(raw.category || raw.type || 'autre').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const category = Object.prototype.hasOwnProperty.call(RISK_CATEGORIES, categoryKey) ? categoryKey : 'autre';
    const severity = ['low', 'medium', 'high', 'critical'].includes(String(raw.severity || '').toLowerCase())
      ? String(raw.severity).toLowerCase()
      : 'medium';
    const key = `${category}:${description.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, ' ').trim()}`;
    if (byText.has(key)) continue;
    byText.set(key, {
      riskId: safeText(raw.riskId, 80) || hashId('rsk', key),
      category,
      description,
      severity,
      impact: safeText(raw.impact || RISK_CATEGORIES[category]?.impact || '', 300),
      confidence: clampUnit(raw.confidence, 0.6),
      evidence: safeText(raw.evidence || raw.source || '', 500),
    });
  }
  return [...byText.values()].slice(0, 35);
}

module.exports = {
  RISK_CATEGORIES,
  extractRisks,
  normalizeRisks,
  detectSeverity,
  matchRiskCategories,
};
