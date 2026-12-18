const { normalizeArray, normalizeNow, safeText } = require('./utils');

function formatDueDate(date) {
  if (!date) return '';
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) return '';
  return value.toISOString().slice(0, 10);
}

function firstName(value) {
  return safeText(String(value || '').split('@')[0].split(/[._\s-]/)[0] || '', 60);
}

function buildFollowUpDrafts({
  meeting = {},
  customer = null,
  understanding = {},
  summaries = {},
  actions = [],
  decisions = [],
  risks = [],
  opportunities = [],
  now = new Date(),
  language = 'fr',
} = {}) {
  const at = normalizeNow(now);
  const title = safeText(meeting.title || understanding.mainTopic || 'Réunion', 180);
  const clientName = safeText(customer?.name || meeting.customerName || '', 120);
  const greeting = clientName ? `Bonjour ${clientName},` : 'Bonjour,';
  const isEnglish = String(language || '').toLowerCase().startsWith('en');
  const summaryText = safeText(summaries.quick || summaries.executive || understanding.objective || '', 420);
  const topActions = normalizeArray(actions).slice(0, 5);
  const topDecisions = normalizeArray(decisions).slice(0, 5);

  const actionLines = topActions.length
    ? topActions.map((action) => `- ${action.task}${action.owner ? ` (${action.owner})` : ''}${action.deadline ? ` — ${action.deadline}` : ''}`)
    : ['- Aucune action explicite à confirmer pour le moment.'];
  const decisionLines = topDecisions.length
    ? topDecisions.map((decision) => `- ${decision.decision}`)
    : ['- Aucune décision formalisée à confirmer.'];

  const emailSubject = isEnglish
    ? `Follow-up: ${title}`
    : `Suivi de réunion — ${title}`;
  const emailBody = [
    greeting,
    '',
    isEnglish ? `Thank you for the meeting "${title}". Here is a quick summary:` : `Merci pour la réunion « ${title} ». Voici une synthèse rapide :`,
    summaryText || (isEnglish ? 'Summary to be completed.' : 'Synthèse à compléter.'),
    '',
    isEnglish ? 'Decisions' : 'Décisions',
    ...decisionLines,
    '',
    isEnglish ? 'Next steps' : 'Actions à venir',
    ...actionLines,
    '',
    isEnglish ? 'Do not hesitate to reply if anything needs adjustment.' : 'N’hésitez pas à revenir vers moi si un point doit être ajusté.',
    '',
    isEnglish ? 'Best regards,' : 'Bien cordialement,',
  ].join('\n').slice(0, 4000);

  const smsBody = (isEnglish
    ? `Hi${clientName ? ` ${firstName(clientName)}` : ''}, summary of "${title}": ${summaryText}`
    : `Bonjour${clientName ? ` ${firstName(clientName)}` : ''}, compte rendu de « ${title} » : ${summaryText}`).slice(0, 320);

  const notificationTitle = isEnglish ? 'Meeting summary ready' : 'Compte rendu prêt';
  const notificationBody = (isEnglish
    ? `"${title}" has been analyzed. ${topActions.length} action(s), ${topDecisions.length} decision(s) detected.`
    : `« ${title} » a été analysée. ${topActions.length} action(s), ${topDecisions.length} décision(s) détectée(s).`).slice(0, 300);

  const nextWeek = new Date(at.getTime() + 7 * 86400000);
  nextWeek.setHours(10, 0, 0, 0);
  const reminderBody = topActions.length
    ? `Rappel des engagements de « ${title} » : ${topActions.map((action) => action.task).join(' ; ')}`.slice(0, 400)
    : `Relancer les points ouverts de « ${title} ».`.slice(0, 400);

  const checklist = [
    ...topDecisions.map((decision) => `Confirmer : ${decision.decision}`),
    ...topActions.map((action) => `Suivre : ${action.task}${action.owner ? ` — ${action.owner}` : ''}`),
    ...(normalizeArray(risks).slice(0, 3).map((risk) => `Surveiller le risque : ${risk.description}`)),
    ...(normalizeArray(opportunities).slice(0, 3).map((opportunity) => `Creuser l’opportunité : ${opportunity.description}`)),
  ].slice(0, 12);
  if (!checklist.length) checklist.push('Valider la synthèse de la réunion avec les participants.', 'Planifier un point de suivi.');

  const agenda = [
    ...(topDecisions.length ? ['Retour sur les décisions prises'] : []),
    ...(topActions.length ? ['Avancement des actions'] : []),
    ...(normalizeArray(risks).length ? ['Points de vigilance et risques'] : []),
    ...(normalizeArray(opportunities).length ? ['Opportunités à explorer'] : []),
    'Prochaines étapes',
  ];

  return {
    validated: false,
    requiresValidation: true,
    autoSend: false,
    email: { subject: emailSubject, body: emailBody, draft: true, status: 'draft', validated: false, to: customer?.email || '' },
    sms: { body: smsBody, draft: true, status: 'draft', validated: false, to: customer?.phone || '' },
    notification: { title: notificationTitle, body: notificationBody, draft: true, status: 'draft', validated: false },
    reminder: { body: reminderBody, suggestedAt: nextWeek.toISOString(), draft: true, status: 'draft', validated: false },
    nextMeeting: {
      title: isEnglish ? `Next steps: ${title}` : `Point de suivi — ${title}`,
      suggestedAt: nextWeek.toISOString(),
      durationMinutes: 30,
      agenda,
      draft: true,
      status: 'draft',
      validated: false,
    },
    checklist: checklist.map((item) => ({ label: item, done: false })),
    generatedAt: at.toISOString(),
    language: isEnglish ? 'en' : 'fr',
  };
}

module.exports = {
  buildFollowUpDrafts,
  formatDueDate,
};
