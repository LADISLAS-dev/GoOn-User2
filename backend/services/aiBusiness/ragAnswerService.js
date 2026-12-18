const aiCostGuardService = require('../aiCostGuardService');
const aiSecurityService = require('./aiSecurityService');
const vectorSearchService = require('./vectorSearchService');
const {
  clamp, normalizeNow, requireObjectId, resolveModels, round, truncate,
} = require('./phase5Core');

const STOPWORDS_FOR_RECS = new Set(['client', 'clients', 'cette', 'semaine', 'quels', 'quelles', 'pour', 'dans', 'avec', 'sans', 'risque', 'risques']);

function buildLocalAnswer(question, results) {
  if (!results.length) {
    return 'Aucune donnée indexée ne correspond à cette question pour le moment. Indexez des réunions, documents ou fiches clients pour enrichir la recherche.';
  }
  const lines = results.slice(0, 4).map((result, index) => {
    const excerpt = truncate(result.excerpt || result.content || '', 260);
    return `[${index + 1}] ${result.title} (${result.sourceType}) : ${excerpt}`;
  });
  return `D’après les sources internes disponibles (${results.length} extrait${results.length > 1 ? 's' : ''}) :\n${lines.join('\n')}`;
}

function buildRecommendations(question, results) {
  const recommendations = [];
  const q = String(question || '').toLowerCase();
  if (/risque|risk|retard|impay|bloqu/.test(q)) recommendations.push('Contacter en priorité les clients identifiés comme à risque et créer une action de suivi.');
  if (/opportunit|vente|devis|upsell|revenu/.test(q)) recommendations.push('Préparer une proposition commerciale pour les opportunités citées dans les sources.');
  if (/réunion|reunion|compte rendu|suivi/.test(q)) recommendations.push('Partager le compte rendu et valider les actions proposées dans le centre de validation.');
  const seenTypes = new Set(results.map((item) => item.sourceType));
  if (seenTypes.has('customer')) recommendations.push('Vérifier la fiche CRM du client concerné avant toute communication.');
  if (!recommendations.length) recommendations.push('Vérifier les sources citées et valider toute action avant exécution.');
  return recommendations.slice(0, 4);
}

function computeConfidence(results, fallbackUsed) {
  if (!results.length) return 0;
  const top = results.slice(0, 4);
  const averageScore = top.reduce((sum, item) => sum + Number(item.score || 0), 0) / top.length;
  const coverage = Math.min(1, top.length / 3);
  const confidence = averageScore * 0.75 + coverage * 0.2 + (top[0]?.lexicalScore > 0 ? 0.05 : 0);
  return round(clamp(confidence * (fallbackUsed ? 0.9 : 1), 0, 1, 0), 2);
}

async function answerRagQuery({
  companyId,
  userId = null,
  question = '',
  topK = 6,
  mode = 'hybrid',
  models = {},
  now = new Date(),
  embedder = null,
  llm = null,
  sensitiveValues = [],
  culture = 'fr',
  costGuard = true,
  costGuardEnv = null,
  plan = 'pro',
  provider = 'openai',
  model = 'gpt-4o-mini',
  includeMemory = true,
  maxAnswerLength = 2500,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const rawQuestion = String(question || '').trim();
  if (!rawQuestion) {
    const error = new Error('La question est obligatoire.');
    error.status = 400;
    error.code = 'RAG_QUESTION_REQUIRED';
    throw error;
  }
  const at = normalizeNow(now);
  const M = resolveModels(models);
  const scan = aiSecurityService.scanInput(rawQuestion, { source: 'rag_query' });
  if (scan.blocked) {
    const error = new Error('Question bloquée par la passerelle de sécurité IA.');
    error.status = 400;
    error.code = 'AI_SECURITY_INPUT_BLOCKED';
    error.findings = scan.findings;
    throw error;
  }
  const tokensInputEstimate = Math.max(50, Math.ceil((rawQuestion.length + 1800) / 4));
  const tokensOutputEstimate = 450;
  let guardResult = null;
  if (costGuard !== false) {
    const guardInput = {
      companyId: normalizedCompanyId,
      userId: userId || null,
      operation: 'rag_answer',
      provider,
      model,
      tokensInput: tokensInputEstimate,
      tokensOutput: tokensOutputEstimate,
      now: at,
      plan,
      analyticsDoc: {},
      companyCount: 0,
      userCount: 0,
      providerRequestCount: 0,
      ...(costGuardEnv ? { env: { ...process.env, ...costGuardEnv } } : {}),
    };
    guardResult = await aiCostGuardService.blockExpensiveOperation(guardInput);
  } else {
    const estimate = aiCostGuardService.estimateCost({ provider, model, operation: 'rag_answer', tokensInput: tokensInputEstimate, tokensOutput: tokensOutputEstimate });
    guardResult = { allowed: true, estimatedCostUsd: estimate.totalCostUsd, estimate };
  }

  const search = await vectorSearchService.searchKnowledge({
    companyId: normalizedCompanyId,
    query: scan.sanitized,
    topK,
    mode,
    models: M,
    now: at,
    embedder,
  });
  const results = search.results || [];
  let answer = buildLocalAnswer(scan.sanitized, results);
  let llmUsed = false;
  if (typeof llm === 'function' && results.length) {
    try {
      const prompt = [
        'Tu es un assistant entreprise. Réponds uniquement à partir des sources fournies et cite-les avec [n].',
        `Question : ${scan.sanitized}`,
        'Sources :',
        ...results.map((item, index) => `[${index + 1}] ${item.title} (${item.sourceType}) : ${truncate(item.content, 1200)}`),
      ].join('\n');
      const response = await llm({ prompt, question: scan.sanitized, sources: results, culture });
      const text = typeof response === 'string' ? response : response?.text || response?.answer || '';
      if (String(text).trim()) {
        answer = String(text).trim();
        llmUsed = true;
      }
    } catch (_) {
      llmUsed = false;
    }
  }
  const outputScan = aiSecurityService.scanOutput(answer, { sensitiveValues, allowPii: false });
  const outputWasRedacted = outputScan.blocked === true || outputScan.redacted !== answer || outputScan.findings.length > 0;
  answer = truncate(outputScan.redacted, maxAnswerLength);
  const confidence = computeConfidence(results, search.fallbackUsed === true);
  const sources = results.map((item, index) => ({
    index: index + 1,
    documentId: item.documentId,
    chunkId: item.chunkId,
    title: item.title,
    sourceType: item.sourceType,
    sourceId: item.sourceId,
    excerpt: item.excerpt,
    score: item.score,
    citation: `[${index + 1}] ${item.title}`,
  }));
  const recommendations = buildRecommendations(scan.sanitized, results);
  const costUsd = guardResult?.estimatedCostUsd ?? round(aiCostGuardService.estimateCost({ provider, model, operation: 'rag_answer', tokensInput: tokensInputEstimate, tokensOutput: tokensOutputEstimate }).totalCostUsd, 6);
  return {
    companyId: normalizedCompanyId,
    question: scan.sanitized,
    answer,
    sources,
    citations: sources.map((source) => source.citation),
    confidence,
    recommendations,
    mode: search.mode || 'keyword_fallback',
    fallbackUsed: search.fallbackUsed === true,
    semanticUsed: search.semanticUsed === true,
    llmUsed,
    security: {
      inputRisk: scan.riskLevel,
      outputRisk: outputScan.riskLevel,
      redacted: outputWasRedacted,
      findings: outputScan.findings.map((finding) => finding.id),
    },
    cost: {
      provider,
      model,
      tokensInputEstimate,
      tokensOutputEstimate,
      costUsd,
      guardApplied: costGuard !== false,
      guard: guardResult ? { allowed: guardResult.allowed !== false, estimatedCostUsd: guardResult.estimatedCostUsd } : null,
    },
    costUsd,
    tokensInputEstimate,
    tokensOutputEstimate,
    generatedAt: at.toISOString(),
  };
}

module.exports = {
  answerRagQuery,
  buildLocalAnswer,
  buildRecommendations,
  computeConfidence,
};
