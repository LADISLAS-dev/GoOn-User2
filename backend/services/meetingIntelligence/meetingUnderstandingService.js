const {
  clampUnit,
  countWords,
  extractKeywords,
  normalizeArray,
  normalizeNow,
  round,
  safeText,
  splitSentences,
} = require('./utils');

const MEETING_TYPES = [
  'commercial',
  'support',
  'recrutement',
  'medical',
  'juridique',
  'interne',
  'projet',
  'personnel',
  'autre',
];

const TYPE_KEYWORDS = Object.freeze({
  commercial: ['client', 'vente', 'vendre', 'devis', 'contrat', 'tarif', 'prix', 'prospect', 'offre', 'commande', 'signature', 'budget'],
  support: ['ticket', 'bug', 'problème', 'incident', 'assistance', 'support', 'panne', 'erreur', 'réclamation', 'plainte'],
  recrutement: ['candidat', 'recrutement', 'entretien', 'cv', 'poste', 'embauche', 'profil', 'expérience', 'salaire'],
  medical: ['patient', 'symptôme', 'traitement', 'ordonnance', 'médecin', 'santé', 'consultation', 'diagnostic', 'douleur'],
  juridique: ['juridique', 'avocat', 'clause', 'rgpd', 'conformité', 'litige', 'tribunal', 'légal', 'confidentiel', 'ndа'],
  interne: ['équipe', 'interne', 'réunion interne', 'point équipe', 'collègues', 'service', 'organisation', 'process'],
  projet: ['projet', 'sprint', 'jalon', 'livrable', 'roadmap', 'planning', 'tâche', 'développement', 'lancement', 'recette'],
  personnel: ['personnel', 'famille', 'amis', 'rendez-vous personnel', 'privé', 'projet personnel'],
});

const POSITIVE_WORDS = ['merci', 'parfait', 'super', 'excellent', 'satisfait', 'content', 'accord', 'validé', 'réussi', 'bonne', 'heureux', 'bravo', 'impeccable', 'confiance', 'opportunité', 'progrès'];
const NEGATIVE_WORDS = ['problème', 'retard', 'insatisfait', 'mécontent', 'déçu', 'colère', 'conflit', 'plainte', 'échec', 'bloqué', 'bug', 'panne', 'inquiétude', 'risque', 'difficile', 'impossible'];
const URGENT_WORDS = ['urgent', 'urgence', 'aujourd’hui', 'aujourd hui', 'immédiatement', 'asap', 'critique', 'rapidement', 'ce soir', 'dernier délai', 'bloquant'];
const MEDIUM_URGENCY_WORDS = ['cette semaine', 'bientôt', 'rapidement', 'prochainement', 'demain', 'avant la fin'];

function countMatches(tokens, list) {
  const set = new Set(tokens);
  return list.reduce((sum, word) => sum + (tokens.includes(word) || set.has(word) ? 1 : 0), 0);
}

function detectMeetingType(text, fallback = 'autre') {
  const lower = ` ${String(text || '').toLowerCase()} `;
  const words = lower.match(/[a-zàâçéèêëîïôûùüÿñæœ0-9'-]+/gi) || [];
  const scores = {};
  for (const [type, keywords] of Object.entries(TYPE_KEYWORDS)) {
    scores[type] = keywords.reduce((sum, keyword) => {
      if (keyword.includes(' ')) return sum + (lower.includes(keyword) ? 2 : 0);
      return sum + (words.includes(keyword) ? 1 : 0);
    }, 0);
  }
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] === 0) return MEETING_TYPES.includes(fallback) ? fallback : 'autre';
  return best[0];
}

function detectSentiment(text) {
  const words = String(text || '').toLowerCase().match(/[a-zàâçéèêëîïôûùüÿñæœ'-]+/gi) || [];
  const positive = countMatches(words, POSITIVE_WORDS);
  const negative = countMatches(words, NEGATIVE_WORDS);
  let label = 'neutral';
  if (positive > negative) label = 'positive';
  else if (negative > positive) label = 'negative';
  const total = positive + negative;
  const tone = label === 'positive'
    ? 'positif'
    : label === 'negative'
      ? (countMatches(words, ['conflit', 'colère', 'tension', 'désaccord']) > 0 ? 'tendu' : 'négatif')
      : 'neutre';
  return {
    sentiment: label,
    tone,
    score: total ? round((positive - negative) / total, 2) : 0,
    positiveHits: positive,
    negativeHits: negative,
  };
}

function detectUrgency(text) {
  const lower = String(text || '').toLowerCase();
  const urgent = URGENT_WORDS.some((word) => lower.includes(word));
  if (urgent) return 'high';
  const medium = MEDIUM_URGENCY_WORDS.some((word) => lower.includes(word));
  return medium ? 'medium' : 'low';
}

function extractObjective({ text, session, keywords }) {
  const explicit = safeText(session?.objectives || '', 500);
  if (explicit) return explicit;
  const sentences = splitSentences(text);
  const objectiveSentence = sentences.find((sentence) => /objectif|but|pourquoi|besoin|souhait|viser|obtenir|présenter|signer|valider|décider/i.test(sentence));
  if (objectiveSentence) return safeText(objectiveSentence, 400);
  if (keywords.length) return `Échanger sur ${keywords.slice(0, 3).join(', ')}.`;
  return safeText(session?.title || '', 300) || 'Comprendre les besoins et définir les prochaines étapes.';
}

function extractOutcome({ text, session, sentiment }) {
  const sentences = splitSentences(text);
  const outcomeSentence = [...sentences].reverse().find((sentence) => /décidé|validé|accord|conclusion|prochaine étape|retenu|approuvé|signer|planifié|d’accord|ok pour/i.test(sentence));
  if (outcomeSentence) return safeText(outcomeSentence, 400);
  if (sentiment.sentiment === 'positive') return 'Échange constructif avec alignement sur les prochaines étapes.';
  if (sentiment.sentiment === 'negative') return 'Points de désaccord ou risques identifiés à traiter.';
  return 'Points discutés et prochaines étapes à confirmer.';
}

function buildUnderstanding({ preprocessing = {}, session = {}, now = null, meetingTypeFallback = 'autre' } = {}) {
  const text = String(preprocessing.cleanedText || '');
  const keywords = extractKeywords(text, 8);
  const topics = normalizeArray(preprocessing.topics);
  const sentiment = detectSentiment(text);
  const urgency = detectUrgency(text);
  const meetingType = detectMeetingType(
    [session?.title, session?.objectives, text].filter(Boolean).join(' '),
    meetingTypeFallback
  );
  const mainTopic = topics[0]?.title || keywords.slice(0, 3).join(', ') || safeText(session?.title || '', 160) || 'Réunion sans sujet explicite';
  const contextParts = [];
  if (session?.title) contextParts.push(`Réunion « ${safeText(session.title, 120)} »`);
  if (session?.kind) contextParts.push(`format ${String(session.kind).replace(/_/g, ' ')}`);
  if (preprocessing.segments?.length) contextParts.push(`${preprocessing.segments.length} segments`);
  if (preprocessing.languages?.length) contextParts.push(`langue ${preprocessing.languages[0]}`);
  const wordCount = countWords(text);
  const confidence = clampUnit(
    0.62 + (wordCount > 40 ? 0.08 : 0) + (topics.length > 1 ? 0.05 : 0) - (wordCount < 10 ? 0.15 : 0),
    0.55
  );
  return {
    mainTopic: safeText(mainTopic, 200),
    context: safeText(contextParts.join(', ') || 'Contexte non disponible.', 500),
    objective: extractObjective({ text, session, keywords }),
    outcome: extractOutcome({ text, session, sentiment }),
    confidence,
    tone: sentiment.tone,
    sentiment: sentiment.sentiment,
    urgency,
    meetingType,
    keywords,
    topics: topics.map((topic) => topic.title),
    generatedAt: normalizeNow(now).toISOString(),
  };
}

function normalizeUnderstanding(aiValue = {}, fallback = {}) {
  const source = aiValue && typeof aiValue === 'object' && !Array.isArray(aiValue) ? aiValue : {};
  const meetingTypeRaw = String(source.meetingType || fallback.meetingType || 'autre').trim().toLowerCase();
  return {
    mainTopic: safeText(source.mainTopic || source.topic || fallback.mainTopic || '', 200),
    context: safeText(source.context || fallback.context || '', 500),
    objective: safeText(source.objective || fallback.objective || '', 500),
    outcome: safeText(source.outcome || source.result || fallback.outcome || '', 500),
    confidence: clampUnit(source.confidence, fallback.confidence ?? 0.6),
    tone: safeText(source.tone || fallback.tone || 'neutre', 40),
    sentiment: ['positive', 'neutral', 'negative'].includes(String(source.sentiment || '').toLowerCase())
      ? String(source.sentiment).toLowerCase()
      : (fallback.sentiment || 'neutral'),
    urgency: ['low', 'medium', 'high'].includes(String(source.urgency || '').toLowerCase())
      ? String(source.urgency).toLowerCase()
      : (fallback.urgency || 'low'),
    meetingType: MEETING_TYPES.includes(meetingTypeRaw) ? meetingTypeRaw : (fallback.meetingType || 'autre'),
    keywords: Array.isArray(source.keywords) && source.keywords.length
      ? source.keywords.map((keyword) => safeText(keyword, 48)).filter(Boolean).slice(0, 12)
      : (fallback.keywords || []),
    topics: Array.isArray(source.topics) && source.topics.length
      ? source.topics.map((topic) => safeText(topic, 120)).filter(Boolean).slice(0, 12)
      : (fallback.topics || []),
    generatedAt: fallback.generatedAt || new Date().toISOString(),
  };
}

module.exports = {
  MEETING_TYPES,
  TYPE_KEYWORDS,
  buildUnderstanding,
  detectMeetingType,
  detectSentiment,
  detectUrgency,
  normalizeUnderstanding,
};
