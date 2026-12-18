const { clampUnit, normalizeArray, normalizeNow, safeText, splitSentences } = require('./utils');

const SUGGESTION_PREFIX = 'Suggestion : ';

function asSuggestion(value) {
  let text = safeText(value, 400);
  if (!text) return '';
  const lower = text.toLowerCase();
  if (lower.startsWith('suggestion') || lower.startsWith('vous pourriez') || lower.startsWith('il pourrait') || lower.startsWith('peut-être') || lower.startsWith('essayez')) {
    return text;
  }
  if (/^(il faut|vous devez|tu dois|il est obligatoire|vous n['’]avez pas|vous avez oublié)/i.test(text)) {
    text = text.replace(/^(il faut|vous devez|tu dois|il est obligatoire|vous n['’]avez pas|vous avez oublié)/i, (match) => {
      const replacements = {
        'il faut': 'vous pourriez',
        'vous devez': 'vous pourriez',
        'tu dois': 'tu pourrais',
        'il est obligatoire': 'il pourrait être utile de',
        'vous n’avez pas': 'il semblerait que vous n’ayez pas',
        "vous n'avez pas": "il semblerait que vous n'ayez pas",
        'vous avez oublié': 'il semblerait que vous ayez oublié',
      };
      return replacements[match.toLowerCase()] || replacements[match] || 'vous pourriez';
    });
  }
  return `${SUGGESTION_PREFIX}${text.charAt(0).toLowerCase()}${text.slice(1)}`.slice(0, 420);
}

function buildCoach({ understanding = {}, summaries = {}, actions = [], decisions = [], risks = [], opportunities = [], insights = {}, preprocessing = {}, now = new Date() } = {}) {
  const at = normalizeNow(now);
  const actionList = normalizeArray(actions);
  const decisionList = normalizeArray(decisions);
  const riskList = normalizeArray(risks);
  const opportunityList = normalizeArray(opportunities);
  const text = String(preprocessing.cleanedText || '');
  const sentences = splitSentences(text);

  const strengths = [];
  const mistakes = [];
  const improvements = [];
  const missedObjections = [];
  const questionsToAsk = [];
  const recommendations = [];

  if (decisionList.length) {
    strengths.push(asSuggestion(`La réunion a permis de formaliser ${decisionList.length} décision(s), ce qui donne un cadre clair à la suite.`));
  }
  if (actionList.filter((action) => action.owner && action.deadline).length) {
    strengths.push(asSuggestion('Plusieurs actions ont un responsable et une échéance identifiés ; c’est un bon point pour le suivi.'));
  }
  if (understanding.sentiment === 'positive') {
    strengths.push(asSuggestion('Le ton général semble positif et favorable à la collaboration.'));
  }
  if (understanding.objective && understanding.outcome) {
    strengths.push(asSuggestion('Un objectif et un résultat ont été exprimés, ce qui facilite la compréhension partagée.'));
  }
  if (insights.participationLevel === 'élevée') {
    strengths.push(asSuggestion('La participation semble équilibrée entre les intervenants.'));
  }

  const noOwner = actionList.filter((action) => !action.owner);
  const noDeadline = actionList.filter((action) => !action.deadline);
  if (noOwner.length) {
    mistakes.push(asSuggestion(`${noOwner.length} action(s) n’ont pas de responsable explicite ; vous pourriez clarifier qui pilote chacune.`));
    improvements.push(asSuggestion('Attribuer un responsable nommé à chaque action pour éviter les zones d’ombre.'));
  }
  if (noDeadline.length) {
    mistakes.push(asSuggestion(`${noDeadline.length} action(s) n’ont pas d’échéance ; il pourrait être utile de fixer une date.`));
    improvements.push(asSuggestion('Associer une échéance à chaque engagement pris pendant la réunion.'));
  }
  if (!decisionList.length) {
    mistakes.push(asSuggestion('Aucune décision formalisée n’a été détectée ; vous pourriez vérifier si des accords implicites méritent d’être actés.'));
    questionsToAsk.push(asSuggestion('Quelle décision souhaitez-vous acter formellement à l’issue de cette réunion ?'));
  }
  if (decisionList.some((decision) => !normalizeArray(decision.participants).length)) {
    improvements.push(asSuggestion('Mentionner les participants associés à chaque décision pour renforcer la traçabilité.'));
  }
  if (understanding.sentiment === 'negative' || understanding.tone === 'tendu') {
    mistakes.push(asSuggestion('Le ton semble tendu ; vous pourriez prévoir un échange de clarification avant la prochaine étape.'));
    improvements.push(asSuggestion('Reformuler les points de désaccord de façon factuelle pour apaiser la discussion.'));
  }
  const dominantShare = normalizeArray(insights.speakingTime).reduce((max, item) => Math.max(max, Number(item.percentage) || 0), 0);
  if (dominantShare >= 70) {
    mistakes.push(asSuggestion(`Un intervenant semble avoir monopolisé environ ${Math.round(dominantShare)} % du temps de parole ; vous pourriez ouvrir davantage les échanges.`));
    improvements.push(asSuggestion('Poser des questions ouvertes aux participants les plus silencieux.'));
  }
  if (actionList.length + decisionList.length === 0) {
    mistakes.push(asSuggestion('La réunion ne contient ni action ni décision explicite ; vous pourriez conclure par un tour de table sur les prochaines étapes.'));
  }
  const questionCount = sentences.filter((sentence) => sentence.trim().endsWith('?')).length;
  if (questionCount === 0 && sentences.length > 2) {
    improvements.push(asSuggestion('Intégrer quelques questions ouvertes pour vérifier la compréhension et les attentes.'));
  }

  const isCommercialOrClient = ['commercial', 'support', 'projet'].includes(understanding.meetingType) || /client|contrat|devis|offre|budget/i.test(text);
  if (isCommercialOrClient) {
    const lower = text.toLowerCase();
    if (!/budget|prix|co[uû]t|tarif/.test(lower)) {
      missedObjections.push(asSuggestion('L’objection budget n’a pas été abordée explicitement ; vous pourriez anticiper une question sur le coût ou le retour sur investissement.'));
    }
    if (!/d[ée]lai|planning|quand|date|retard/.test(lower)) {
      missedObjections.push(asSuggestion('La question des délais n’a pas été discutée ; vous pourriez clarifier le calendrier attendu.'));
    }
    if (!/concurrent|concurrence|alternative|comparatif/.test(lower)) {
      missedObjections.push(asSuggestion('La concurrence ou les alternatives n’ont pas été évoquées ; vous pourriez préparer un argumentaire comparatif.'));
    }
  }
  for (const risk of riskList.slice(0, 3)) {
    questionsToAsk.push(asSuggestion(`Comment souhaitez-vous traiter le point suivant : ${safeText(risk.description, 120)} ?`));
  }
  for (const opportunity of opportunityList.slice(0, 3)) {
    questionsToAsk.push(asSuggestion(`Souhaitez-vous explorer plus en détail cette opportunité : ${safeText(opportunity.description, 120)} ?`));
  }
  if (!actionList.length && !questionsToAsk.length) {
    questionsToAsk.push(asSuggestion('Quelle est la prochaine étape prioritaire que nous devrions planifier ?'));
  }

  if (!actionList.filter((action) => action.owner && action.deadline).length && (actionList.length || decisionList.length)) {
    recommendations.push(asSuggestion('Envoyer un compte rendu court avec les décisions et les actions à confirmer.'));
  }
  if (understanding.urgency === 'high') {
    recommendations.push(asSuggestion('Prioriser les actions urgentes et fixer un point de suivi rapproché.'));
  }
  if (riskList.some((risk) => risk.severity === 'high' || risk.severity === 'critical')) {
    recommendations.push(asSuggestion('Mettre en place un plan de vigilance pour les risques les plus élevés.'));
  }
  if (opportunityList.length) {
    recommendations.push(asSuggestion('Creuser les opportunités détectées avec un responsable dédié.'));
  }
  if (!recommendations.length) {
    recommendations.push(asSuggestion('Partager le compte rendu avec les participants et planifier un suivi.'));
  }
  if (!improvements.length) {
    improvements.push(asSuggestion('Continuer à formaliser les décisions et actions en fin de réunion.'));
  }

  const dedupe = (items) => [...new Set(items.filter(Boolean))].slice(0, 8);
  return {
    certainty: 'suggestion',
    disclaimer: 'Ces éléments sont des suggestions générées automatiquement, à valider avec votre jugement.',
    summary: asSuggestion(understanding.outcome || summaries.quick || 'La réunion a été analysée pour identifier des pistes d’amélioration.'),
    strengths: dedupe(strengths),
    mistakes: dedupe(mistakes),
    improvements: dedupe(improvements),
    missedObjections: dedupe(missedObjections),
    questionsToAsk: dedupe(questionsToAsk),
    recommendations: dedupe(recommendations),
    confidence: clampUnit(0.55 + (actionList.length ? 0.08 : 0) + (decisionList.length ? 0.08 : 0) + (riskList.length ? 0.05 : 0), 0.55),
    generatedAt: at.toISOString(),
  };
}

function normalizeCoach(aiValue = {}, fallback = {}) {
  const source = aiValue && typeof aiValue === 'object' && !Array.isArray(aiValue) ? aiValue : {};
  const list = (key) => {
    const value = source[key] || source[key === 'mistakes' ? 'errors' : key];
    if (Array.isArray(value) && value.length) return value.map(asSuggestion).filter(Boolean).slice(0, 8);
    return normalizeArray(fallback[key]);
  };
  return {
    certainty: 'suggestion',
    disclaimer: 'Ces éléments sont des suggestions générées automatiquement, à valider avec votre jugement.',
    summary: asSuggestion(source.summary || fallback.summary || ''),
    strengths: list('strengths'),
    mistakes: list('mistakes'),
    improvements: list('improvements'),
    missedObjections: list('missedObjections'),
    questionsToAsk: list('questionsToAsk'),
    recommendations: list('recommendations'),
    confidence: clampUnit(source.confidence, fallback.confidence ?? 0.55),
    generatedAt: fallback.generatedAt || new Date().toISOString(),
  };
}

module.exports = {
  asSuggestion,
  buildCoach,
  normalizeCoach,
};
