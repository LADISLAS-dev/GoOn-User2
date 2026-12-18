const {
  clampUnit,
  extractKeywords,
  normalizeArray,
  normalizeSummaryText,
  safeText,
  splitSentences,
} = require('./utils');

const SUMMARY_KINDS = ['executive', 'detailed', 'chronological', 'sales', 'client', 'technical', 'quick'];

const COMMERCIAL_WORDS = ['client', 'vente', 'devis', 'contrat', 'tarif', 'prix', 'offre', 'budget', 'commande', 'signature', 'prospect', 'opportunité'];
const CLIENT_WORDS = ['client', 'demande', 'besoin', 'satisfait', 'mécontent', 'attente', 'engagement', 'promesse', 'livraison', 'support'];
const TECHNICAL_WORDS = ['technique', 'serveur', 'api', 'bug', 'intégration', 'données', 'sécurité', 'performance', 'architecture', 'déploiement', 'code', 'fonctionnalité'];

function scoreSentence(sentence, index, total, keywords) {
  const lower = sentence.toLowerCase();
  let score = 0;
  if (index === 0) score += 2;
  if (index === total - 1) score += 1;
  for (const keyword of keywords) {
    if (lower.includes(keyword)) score += 1.5;
  }
  if (/\b(décidé|décision|validé|accord|action|prochaine|objectif|important|risque|problème|merci)\b/i.test(sentence)) score += 1.5;
  if (sentence.length > 25 && sentence.length < 300) score += 1;
  if (sentence.length > 500) score -= 1;
  return score;
}

function selectSentences(sentences, keywords, limit = 4) {
  const ranked = sentences
    .map((sentence, index) => ({ sentence, index, score: scoreSentence(sentence, index, sentences.length, keywords) }))
    .sort((a, b) => (b.score === a.score ? a.index - b.index : b.score - a.score))
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.sentence);
  return ranked;
}

function filterSentencesByKeywords(sentences, words) {
  return sentences.filter((sentence) => {
    const lower = sentence.toLowerCase();
    return words.some((word) => lower.includes(word));
  });
}

function formatTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function truncateText(text, maxLength) {
  const value = String(text || '').trim();
  if (value.length <= maxLength) return value;
  const cut = value.slice(0, maxLength - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function buildSummaries({ preprocessing = {}, understanding = {}, session = {} } = {}) {
  const text = String(preprocessing.cleanedText || '').trim();
  const sentences = splitSentences(text);
  const keywords = understanding.keywords?.length ? understanding.keywords : extractKeywords(text, 8);
  const title = safeText(session?.title || understanding.mainTopic || 'Réunion', 160);
  const noContent = 'Aucun contenu exploitable n’a été détecté dans la transcription.';

  if (!sentences.length) {
    return {
      executive: noContent,
      detailed: noContent,
      chronological: noContent,
      sales: noContent,
      client: noContent,
      technical: noContent,
      quick: noContent,
    };
  }

  const important = selectSentences(sentences, keywords, 4);
  const detailed = selectSentences(sentences, keywords, 12);
  const executive = truncateText(important.join(' '), 900) || truncateText(sentences[0], 900);

  const topics = normalizeArray(preprocessing.topics);
  const chronological = topics.length
    ? topics.map((topic) => {
      const extracts = (Array.isArray(topic.keywords) ? topic.keywords : []).slice(0, 3).join(', ');
      const first = splitSentences(topic.text || '')[0] || topic.text || '';
      return `[${formatTimestamp(topic.startTime)} → ${formatTimestamp(topic.endTime)}] ${topic.title}${extracts ? ` (${extracts})` : ''} : ${truncateText(first, 260)}`;
    }).join('\n').slice(0, 4000)
    : detailed.map((sentence, index) => `${index + 1}. ${sentence}`).join('\n').slice(0, 4000);

  const commercialSentences = filterSentencesByKeywords(sentences, COMMERCIAL_WORDS);
  const sales = commercialSentences.length
    ? truncateText(selectSentences(commercialSentences, keywords, 6).join(' '), 1600)
    : truncateText(`Aucun élément commercial explicite détecté. Synthèse : ${executive}`, 1600);

  const clientSentences = filterSentencesByKeywords(sentences, CLIENT_WORDS);
  const client = clientSentences.length
    ? truncateText(selectSentences(clientSentences, keywords, 6).join(' '), 1600)
    : truncateText(`Attentes client à confirmer. Synthèse : ${executive}`, 1600);

  const technicalSentences = filterSentencesByKeywords(sentences, TECHNICAL_WORDS);
  const technical = technicalSentences.length
    ? truncateText(selectSentences(technicalSentences, keywords, 6).join(' '), 1600)
    : truncateText(`Aucun détail technique explicite détecté. Contexte : ${understanding.mainTopic || title}.`, 1600);

  const quick = truncateText(`${understanding.mainTopic || title} — ${important[0] || sentences[0]}`, 320);

  return {
    executive: executive.slice(0, 4000),
    detailed: detailed.join(' ').slice(0, 12000),
    chronological: chronological.slice(0, 6000),
    sales: sales.slice(0, 4000),
    client: client.slice(0, 4000),
    technical: technical.slice(0, 4000),
    quick: quick.slice(0, 500),
  };
}

function normalizeSummaries(aiValue = {}, fallback = {}) {
  const source = aiValue && typeof aiValue === 'object' && !Array.isArray(aiValue) ? aiValue : {};
  const nested = source.summaries && typeof source.summaries === 'object'
    ? { ...source, ...source.summaries }
    : source;
  const normalized = {};
  for (const kind of SUMMARY_KINDS) {
    const candidate = normalizeSummaryText(nested[kind], kind === 'detailed' ? 12000 : 6000);
    normalized[kind] = candidate || fallback[kind] || '';
  }
  return normalized;
}

module.exports = {
  SUMMARY_KINDS,
  buildSummaries,
  normalizeSummaries,
  selectSentences,
  truncateText,
};
