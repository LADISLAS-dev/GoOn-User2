const { asArray, normalizeNow } = require('./aiAction/actionCore');

const AI_AUTHOR = 'GoOn AI';
const DOCUMENT_TYPES = ['meeting_summary', 'proposal', 'quote_draft', 'report', 'synthesis'];

function normalizeDocumentType(value) {
  const type = String(value || 'report').trim().toLowerCase();
  return DOCUMENT_TYPES.includes(type) ? type : 'report';
}

function linesFrom(items, fallback = 'Non renseigné.') {
  const rows = asArray(items)
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (!item || typeof item !== 'object') return '';
      return String(item.task || item.decision || item.description || item.title || item.label || item.text || '').trim();
    })
    .filter(Boolean);
  if (!rows.length) return `- ${fallback}`;
  return rows.map((row) => `- ${row.slice(0, 500)}`).join('\n');
}

function defaultTitle(type, customerName = '') {
  const suffix = customerName ? ` — ${customerName}` : '';
  const map = {
    meeting_summary: 'Compte rendu de réunion',
    proposal: 'Proposition commerciale',
    quote_draft: 'Devis brouillon',
    report: 'Rapport GoOn AI',
    synthesis: 'Synthèse GoOn AI',
  };
  return `${map[type] || map.report}${suffix}`.slice(0, 120);
}

function buildMetadata({ source = 'manual', type = 'report', version = 1, now = new Date(), extra = {} } = {}) {
  const at = normalizeNow(now);
  return {
    author: AI_AUTHOR,
    aiAuthor: AI_AUTHOR,
    date: at.toISOString(),
    generatedAt: at.toISOString(),
    source: String(source || 'manual').slice(0, 200),
    version: Number.isInteger(Number(version)) && Number(version) > 0 ? Number(version) : 1,
    documentType: type,
    ...extra,
  };
}

function metadataHeader(metadata) {
  return [
    `Auteur IA : ${metadata.aiAuthor || AI_AUTHOR}`,
    `Date : ${metadata.date}`,
    `Source : ${metadata.source}`,
    `Version : ${metadata.version}`,
  ].join('\n');
}

function generateDocumentDraft({
  type = 'report',
  title = '',
  source = 'manual',
  data = {},
  language = 'fr',
  version = 1,
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const docType = normalizeDocumentType(type);
  const sourceData = data && typeof data === 'object' ? data : {};
  const customerName = String(sourceData.customer?.name || sourceData.customerName || sourceData.meeting?.customerName || '').trim().slice(0, 120);
  const resolvedTitle = String(title || sourceData.title || defaultTitle(docType, customerName)).trim().slice(0, 120);
  const metadata = buildMetadata({ source, type: docType, version, now: at, extra: { language: String(language || 'fr').slice(0, 2) } });
  const summary = String(sourceData.summary || sourceData.meeting?.summary || '').trim().slice(0, 2000);
  const header = metadataHeader(metadata);
  const sections = [];
  sections.push(header);
  sections.push('');
  sections.push(`# ${resolvedTitle}`);
  sections.push('');
  if (docType === 'meeting_summary') {
    sections.push(`Client : ${customerName || 'Non renseigné'}`);
    sections.push(`Réunion : ${String(sourceData.meeting?.title || sourceData.meetingTitle || resolvedTitle).slice(0, 160)}`);
    sections.push('');
    sections.push('## Résumé');
    sections.push(summary || 'Résumé non disponible.');
    sections.push('');
    sections.push('## Décisions');
    sections.push(linesFrom(sourceData.decisions, 'Aucune décision renseignée.'));
    sections.push('');
    sections.push('## Actions');
    sections.push(linesFrom(sourceData.actions, 'Aucune action renseignée.'));
    sections.push('');
    sections.push('## Risques et points de vigilance');
    sections.push(linesFrom(sourceData.risks, 'Aucun risque renseigné.'));
    sections.push('');
    sections.push('## Opportunités');
    sections.push(linesFrom(sourceData.opportunities, 'Aucune opportunité renseignée.'));
  } else if (docType === 'proposal') {
    sections.push(`Destinataire : ${customerName || 'Non renseigné'}`);
    sections.push('');
    sections.push('## Contexte et besoins');
    sections.push(summary || linesFrom(sourceData.needs, 'Besoins à préciser.'));
    sections.push('');
    sections.push('## Proposition');
    sections.push(linesFrom(sourceData.items || sourceData.offers, 'Périmètre à définir.'));
    sections.push('');
    sections.push('## Valeur et bénéfices');
    sections.push(linesFrom(sourceData.opportunities || sourceData.benefits, 'Bénéfices à compléter.'));
    sections.push('');
    sections.push('## Conditions');
    sections.push(String(sourceData.conditions || 'Conditions commerciales à valider avant diffusion.').slice(0, 2000));
  } else if (docType === 'quote_draft') {
    sections.push('BROUILLON — Ne pas diffuser sans validation humaine.');
    sections.push(`Client : ${customerName || 'Non renseigné'}`);
    sections.push('');
    sections.push('## Prestations');
    sections.push(linesFrom(sourceData.items || sourceData.services, 'Prestation à définir.'));
    sections.push('');
    sections.push('## Montants indicatifs');
    sections.push(linesFrom(sourceData.amounts || sourceData.items, 'Montants à confirmer.'));
    sections.push('');
    sections.push('## Validité et conditions');
    sections.push(String(sourceData.validity || 'Devis brouillon soumis à validation avant envoi au client.').slice(0, 2000));
  } else if (docType === 'synthesis') {
    sections.push('## Synthèse');
    sections.push(summary || linesFrom(sourceData.points, 'Aucun élément à synthétiser.'));
    sections.push('');
    sections.push('## Points clés');
    sections.push(linesFrom(sourceData.points || sourceData.decisions, 'Aucun point clé renseigné.'));
    sections.push('');
    sections.push('## Suites proposées');
    sections.push(linesFrom(sourceData.actions || sourceData.nextSteps, 'Aucune suite proposée.'));
  } else {
    sections.push('## Résumé exécutif');
    sections.push(summary || 'Résumé à compléter.');
    sections.push('');
    sections.push('## Analyse');
    sections.push(linesFrom(sourceData.points || sourceData.sections || sourceData.items, 'Analyse à compléter.'));
    sections.push('');
    sections.push('## Recommandations');
    sections.push(linesFrom(sourceData.recommendations || sourceData.actions, 'Aucune recommandation renseignée.'));
    sections.push('');
    sections.push('## Limites');
    sections.push(String(sourceData.limits || 'Document généré par GoOn AI à partir des données accessibles. Vérifiez les informations avant usage.').slice(0, 1500));
  }
  sections.push('');
  sections.push('Document généré par GoOn AI. Validation humaine requise avant diffusion externe.');
  const content = sections.join('\n').trim().slice(0, 20000);

  return {
    title: resolvedTitle,
    category: 'note',
    content,
    metadata,
    language: String(language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr',
    requiresValidation: true,
    externalSendPerformed: false,
    autoSend: false,
    aiAuthor: AI_AUTHOR,
    generatedAt: at.toISOString(),
    aiDisclosure: 'Document généré par GoOn AI. Auteur, date, source et version sont conservés dans le contenu.',
  };
}

function ensureDocumentMetadata({ title = '', content = '', source = 'AI action', now = new Date(), version = 1, type = 'report' } = {}) {
  const metadata = buildMetadata({ source, type, version, now });
  const header = metadataHeader(metadata);
  const text = String(content || '').trim();
  const withHeader = text.includes('Auteur IA :') && text.includes('Version :')
    ? text
    : `${header}\n\n# ${String(title || 'Document GoOn AI').slice(0, 120)}\n\n${text}`;
  return { content: withHeader.slice(0, 20000), metadata };
}

module.exports = {
  AI_AUTHOR,
  DOCUMENT_TYPES,
  buildMetadata,
  ensureDocumentMetadata,
  generateDocumentDraft,
  normalizeDocumentType,
};
