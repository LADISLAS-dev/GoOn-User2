const Company = require('../models/company');
const enterpriseMemoryService = require('./enterpriseMemoryService');
const {
  applyRedactionIfNeeded,
  asArray,
  invalidInput,
  isValidObjectId,
  normalizeNow,
  normalizeSearchText,
  requireObjectId,
  resolveModels,
  safeFindLean,
  textScore,
  toPlain,
} = require('./aiExperience/experienceCore');

const SEARCH_TYPES = Object.freeze(['meetings', 'tasks', 'memory', 'crm', 'documents', 'customers', 'companies', 'notes']);
const PRIORITIES = Object.freeze(['low', 'normal', 'high', 'urgent']);
const MAX_QUERY_LENGTH = 500;
const MAX_RESULTS = 100;

function parseDateFilter(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw invalidInput(`${label} invalide.`);
  return date;
}

function normalizeFilters(filters = {}) {
  const source = filters && typeof filters === 'object' ? filters : {};
  const typeList = Array.isArray(source.types)
    ? source.types
    : String(source.types || source.type || '').split(',');
  const types = [...new Set(typeList.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean))];
  const invalidTypes = types.filter((type) => !SEARCH_TYPES.includes(type));
  if (invalidTypes.length) throw invalidInput(`Type de recherche invalide : ${invalidTypes.join(', ')}.`);
  const priority = String(source.priority || '').trim().toLowerCase();
  if (priority && !PRIORITIES.includes(priority)) throw invalidInput('Priorité de recherche invalide.');
  const dateFrom = parseDateFilter(source.dateFrom || source.from, 'Date de début');
  const dateTo = parseDateFilter(source.dateTo || source.to, 'Date de fin');
  if (dateFrom && dateTo && dateFrom.getTime() > dateTo.getTime()) throw invalidInput('Période de recherche invalide.');
  const userId = source.userId ? String(source.userId).trim() : '';
  if (userId && !isValidObjectId(userId)) throw invalidInput('Filtre utilisateur invalide.');
  const customerId = source.customerId ? String(source.customerId).trim() : '';
  if (customerId && !isValidObjectId(customerId)) throw invalidInput('Filtre client invalide.');
  const companyId = source.companyId ? String(source.companyId).trim() : '';
  if (companyId && !isValidObjectId(companyId)) throw invalidInput('Filtre entreprise invalide.');
  return {
    types: types.length ? types : [...SEARCH_TYPES],
    dateFrom,
    dateTo,
    userId,
    customerId,
    companyId,
    project: String(source.project || '').trim().slice(0, 120),
    priority,
  };
}

function inDateRange(date, filters) {
  if (!filters.dateFrom && !filters.dateTo) return true;
  if (!date) return false;
  const time = new Date(date).getTime();
  if (!Number.isFinite(time)) return false;
  if (filters.dateFrom && time < filters.dateFrom.getTime()) return false;
  if (filters.dateTo && time > filters.dateTo.getTime()) return false;
  return true;
}

function itemPassesCommonFilters(item, filters) {
  if (!inDateRange(item.date || item.updatedAt || item.createdAt, filters)) return false;
  if (filters.userId && String(item.ownerId || item.createdBy || item.userId || '') !== filters.userId) return false;
  if (filters.priority && String(item.priority || '').toLowerCase() !== filters.priority) return false;
  if (filters.project) {
    const project = normalizeSearchText(filters.project);
    const haystack = normalizeSearchText(`${item.title || ''} ${item.snippet || ''} ${asArray(item.tags).join(' ')}`);
    if (!haystack.includes(project)) return false;
  }
  return true;
}

function makeItem({ type, id, title, snippet, date, score, metadata = {}, priority = '', ownerId = '', createdBy = '', customerId = null, tags = [], policy = null }) {
  return {
    type,
    id: String(id || ''),
    title: String(title || '').slice(0, 220),
    snippet: applyRedactionIfNeeded(String(snippet || '').slice(0, 340), policy),
    date: date || null,
    score: score === null || score === undefined ? null : Math.round(Number(score) * 1000) / 1000,
    priority: priority || null,
    metadata: {
      ...metadata,
      priority: priority || null,
      ownerId: ownerId ? String(ownerId) : null,
      createdBy: createdBy ? String(createdBy) : null,
      customerId: customerId ? String(customerId) : null,
      tags: asArray(tags),
    },
  };
}

async function globalSearch({
  companyId,
  userId = null,
  query = '',
  filters = {},
  teamId = '',
  teamIds = [],
  isManager = false,
  levels = [],
  models = {},
  policy = null,
  now = new Date(),
  limit = 60,
} = {}) {
  const M = resolveModels(models);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedQuery = String(query || '').trim().slice(0, MAX_QUERY_LENGTH);
  const normalized = normalizeFilters(filters);
  if (!normalizedQuery && !normalized.project && !normalized.userId && !normalized.customerId && !normalized.dateFrom && !normalized.dateTo && !normalized.priority && !String(filters?.types || filters?.type || '')) {
    throw invalidInput('Une requête ou au moins un filtre est obligatoire.');
  }
  if (normalized.companyId && normalized.companyId !== normalizedCompanyId) {
    const error = new Error('Accès refusé : la recherche est limitée à votre entreprise.');
    error.status = 403;
    error.code = 'TENANT_SCOPE_VIOLATION';
    throw error;
  }
  const at = normalizeNow(now);
  const results = [];

  const wants = (type) => normalized.types.includes(type);
  const needsCommon = wants('meetings') || wants('tasks') || wants('documents') || wants('customers') || wants('companies') || wants('notes') || wants('crm');
  const customerFilter = normalized.customerId || null;

  const [
    sessions,
    intelligence,
    tasks,
    customers,
    documents,
    interactions,
    company,
    memories,
  ] = await Promise.all([
    wants('meetings') || wants('notes') ? safeFindLean(M.MeetingSession, {
      companyId: normalizedCompanyId,
      ...(normalized.userId ? { ownerId: normalized.userId } : {}),
      ...(customerFilter ? { customerId: customerFilter } : {}),
    }, { sort: { scheduledAt: -1, createdAt: -1 }, limit: 300 }) : Promise.resolve([]),
    wants('meetings') ? safeFindLean(M.MeetingIntelligence, { companyId: normalizedCompanyId, ...(customerFilter ? { customerId: customerFilter } : {}) }, { sort: { generatedAt: -1 }, limit: 300 }) : Promise.resolve([]),
    wants('tasks') ? safeFindLean(M.BusinessTask, {
      companyId: normalizedCompanyId,
      ...(normalized.userId ? { $or: [{ createdBy: normalized.userId }, { assigneeId: normalized.userId }] } : {}),
    }, { sort: { updatedAt: -1 }, limit: 300 }) : Promise.resolve([]),
    wants('customers') || wants('notes') || customerFilter ? safeFindLean(M.Customer, {
      companyId: normalizedCompanyId,
      ...(customerFilter ? { _id: customerFilter } : {}),
    }, { sort: { updatedAt: -1 }, limit: 300 }) : Promise.resolve([]),
    wants('documents') || wants('notes') ? safeFindLean(M.BusinessDocument, {
      companyId: normalizedCompanyId,
      archivedAt: null,
      ...(normalized.userId ? { createdBy: normalized.userId } : {}),
    }, { sort: { updatedAt: -1 }, limit: 250 }) : Promise.resolve([]),
    wants('crm') ? safeFindLean(M.MeetingCRMInteraction, {
      companyId: normalizedCompanyId,
      ...(customerFilter ? { customerId: customerFilter } : {}),
      ...(normalized.userId ? { createdBy: normalized.userId } : {}),
    }, { sort: { createdAt: -1 }, limit: 250 }) : Promise.resolve([]),
    wants('companies') ? safeFindLean(M.Company || Company, { _id: normalizedCompanyId }, { limit: 1 }) : Promise.resolve([]),
    wants('memory') ? enterpriseMemoryService.listMemories({
      companyId: normalizedCompanyId,
      userId,
      teamId,
      teamIds,
      isManager,
      levels,
      customerId: customerFilter,
      limit: 300,
      models: M,
      decrypt: true,
    }) : Promise.resolve([]),
  ]);

  if (wants('meetings')) {
    const intelByMeeting = new Map(asArray(intelligence).map((item) => [String(item.meetingId || item.meetingId), toPlain(item) || {}]));
    const seenSessions = new Set();
    for (const raw of asArray(sessions)) {
      const session = toPlain(raw) || {};
      seenSessions.add(String(session._id));
      const intel = intelByMeeting.get(String(session._id)) || null;
      const score = normalizedQuery ? textScore(normalizedQuery, session.title, session.objectives, intel?.understanding?.mainTopic, intel?.summaries?.executive, intel?.summaries?.quick) : 0.5;
      if (normalizedQuery && score <= 0) continue;
      const item = makeItem({
        type: 'meetings',
        id: session._id,
        title: session.title || intel?.understanding?.mainTopic || 'Réunion',
        snippet: intel?.summaries?.executive || intel?.summaries?.quick || session.objectives || `Statut : ${session.status || 'planifié'}`,
        date: session.scheduledAt || session.startedAt || session.endedAt || intel?.generatedAt || session.createdAt,
        score,
        priority: '',
        ownerId: session.ownerId || session.createdBy || '',
        createdBy: session.createdBy || '',
        customerId: session.customerId || intel?.customerId || null,
        metadata: { status: session.status || 'scheduled', kind: session.kind || 'other', intelligenceStatus: intel?.status || null, source: 'meeting' },
        policy,
      });
      if (itemPassesCommonFilters(item, normalized.filters ? normalized : normalized)) results.push(item);
    }
    // Also return intelligence insights when a meeting search matches decisions/actions/summaries.
    for (const raw of asArray(intelligence)) {
      const intel = toPlain(raw) || {};
      if (seenSessions.has(String(intel.meetingId))) continue;
      const score = normalizedQuery ? textScore(normalizedQuery, intel.understanding?.mainTopic, intel.summaries?.executive, intel.summaries?.quick, ...asArray(intel.decisions).map((decision) => decision.decision), ...asArray(intel.actions).map((action) => action.task)) : 0;
      if (score <= 0) continue;
      const item = makeItem({
        type: 'meetings',
        id: intel.meetingId || intel._id,
        title: intel.understanding?.mainTopic || 'Réunion analysée',
        snippet: intel.summaries?.executive || intel.summaries?.quick || '',
        date: intel.generatedAt || intel.createdAt,
        score,
        ownerId: '',
        createdBy: '',
        customerId: intel.customerId || null,
        metadata: { intelligenceId: String(intel._id || ''), source: 'intelligence' },
        policy,
      });
      if (itemPassesCommonFilters(item, normalized)) results.push(item);
    }
  }

  if (wants('tasks')) {
    for (const raw of asArray(tasks)) {
      const task = toPlain(raw) || {};
      const score = normalizedQuery ? textScore(normalizedQuery, task.title, task.description) : 0.5;
      if (normalizedQuery && score <= 0) continue;
      const item = makeItem({
        type: 'tasks',
        id: task._id,
        title: task.title || 'Tâche',
        snippet: `${task.title || ''}${task.description ? ` — ${task.description}` : ''} — statut ${task.status || 'todo'}`,
        date: task.dueAt || task.updatedAt || task.createdAt,
        score,
        priority: task.priority || 'normal',
        ownerId: task.assigneeId || task.createdBy || '',
        createdBy: task.createdBy || '',
        metadata: { status: task.status || 'todo', dueAt: task.dueAt || null },
        policy,
      });
      if (itemPassesCommonFilters(item, normalized)) results.push(item);
    }
  }

  if (wants('memory')) {
    for (const memory of asArray(memories)) {
      const score = normalizedQuery ? textScore(normalizedQuery, memory.title, memory.content, ...(memory.tags || [])) : 0.5;
      if (normalizedQuery && score <= 0) continue;
      const item = makeItem({
        type: 'memory',
        id: memory._id,
        title: memory.title || 'Mémoire',
        snippet: String(memory.content || '').slice(0, 340),
        date: memory.validFrom || memory.createdAt,
        score,
        priority: memory.importance >= 0.8 ? 'high' : '',
        ownerId: memory.ownerId || '',
        customerId: memory.customerId || null,
        tags: memory.tags || [],
        metadata: { memoryLevel: memory.memoryLevel || 'company', kind: memory.kind || 'other', encrypted: Boolean(memory.encrypted), sensitive: Boolean(memory.sensitive) },
        policy,
      });
      if (itemPassesCommonFilters(item, normalized)) results.push(item);
    }
  }

  if (wants('customers')) {
    for (const raw of asArray(customers)) {
      const customer = toPlain(raw) || {};
      const score = normalizedQuery ? textScore(normalizedQuery, customer.name, customer.email, customer.phone, customer.notes, ...(customer.tags || [])) : 0.5;
      if (normalizedQuery && score <= 0) continue;
      const item = makeItem({
        type: 'customers',
        id: customer._id,
        title: customer.name || 'Client',
        snippet: `${customer.name || ''}${customer.email ? ` — ${customer.email}` : ''}${customer.notes ? ` — ${String(customer.notes).slice(0, 200)}` : ''}`,
        date: customer.updatedAt || customer.createdAt,
        score,
        ownerId: customer.createdBy || '',
        createdBy: customer.createdBy || '',
        customerId: customer._id,
        tags: customer.tags || [],
        metadata: { status: customer.status || 'active', isFavorite: Boolean(customer.isFavorite) },
        policy,
      });
      if (itemPassesCommonFilters(item, normalized)) results.push(item);
    }
  }

  if (wants('documents') || wants('notes')) {
    for (const raw of asArray(documents)) {
      const doc = toPlain(raw) || {};
      const isNote = doc.category === 'note' || String(doc.category || '').includes('note');
      if (wants('documents') || (wants('notes') && isNote)) {
        const score = normalizedQuery ? textScore(normalizedQuery, doc.title, doc.content) : 0.5;
        if (!normalizedQuery || score > 0) {
          const item = makeItem({
            type: isNote && wants('notes') && !wants('documents') ? 'notes' : 'documents',
            id: doc._id,
            title: doc.title || 'Document',
            snippet: String(doc.content || '').slice(0, 340),
            date: doc.updatedAt || doc.createdAt,
            score,
            ownerId: doc.createdBy || '',
            createdBy: doc.createdBy || '',
            metadata: { category: doc.category || 'note', source: 'business_document' },
            policy,
          });
          if (itemPassesCommonFilters(item, normalized)) results.push(item);
        }
      }
      if (wants('notes') && !isNote) {
        // Include non-note documents only when the documents type is also requested; notes also search customer notes below.
      }
    }
    if (wants('notes')) {
      for (const raw of asArray(customers)) {
        const customer = toPlain(raw) || {};
        if (!customer.notes) continue;
        const score = normalizedQuery ? textScore(normalizedQuery, customer.name, customer.notes) : 0.5;
        if (normalizedQuery && score <= 0) continue;
        const item = makeItem({
          type: 'notes',
          id: `customer-note:${customer._id}`,
          title: `Note client — ${customer.name || 'Client'}`,
          snippet: String(customer.notes).slice(0, 340),
          date: customer.updatedAt || customer.createdAt,
          score,
          ownerId: customer.createdBy || '',
          createdBy: customer.createdBy || '',
          customerId: customer._id,
          metadata: { source: 'customer_note', customerId: String(customer._id || '') },
          policy,
        });
        if (itemPassesCommonFilters(item, normalized)) results.push(item);
      }
    }
  }

  if (wants('crm')) {
    for (const raw of asArray(interactions)) {
      const interaction = toPlain(raw) || {};
      const score = normalizedQuery ? textScore(normalizedQuery, interaction.title, interaction.content, interaction.type) : 0.5;
      if (normalizedQuery && score <= 0) continue;
      const item = makeItem({
        type: 'crm',
        id: interaction._id,
        title: interaction.title || `Interaction CRM — ${interaction.type || 'note'}`,
        snippet: String(interaction.content || '').slice(0, 340),
        date: interaction.createdAt,
        score,
        priority: ['risk', 'follow_up'].includes(interaction.type) ? (interaction.metadata?.priority || 'normal') : '',
        ownerId: interaction.createdBy || '',
        createdBy: interaction.createdBy || '',
        customerId: interaction.customerId || null,
        metadata: { interactionType: interaction.type || 'note', status: interaction.status || 'applied', meetingId: interaction.meetingId || null },
        policy,
      });
      if (itemPassesCommonFilters(item, normalized)) results.push(item);
    }
  }

  if (wants('companies')) {
    for (const raw of asArray(company)) {
      const entry = toPlain(raw) || {};
      if (!entry._id) continue;
      const score = normalizedQuery ? textScore(normalizedQuery, entry.name, entry.description, entry.email) : 0.5;
      if (normalizedQuery && score <= 0) continue;
      const item = makeItem({
        type: 'companies',
        id: entry._id,
        title: entry.name || 'Entreprise',
        snippet: `${entry.name || ''}${entry.description ? ` — ${String(entry.description).slice(0, 220)}` : ''}`,
        date: entry.updatedAt || entry.createdAt,
        score,
        metadata: { source: 'tenant_company' },
        policy,
      });
      if (inDateRange(item.date, normalized)) results.push(item);
    }
  }

  results.sort((left, right) => {
    const scoreDiff = Number(right.score || 0) - Number(left.score || 0);
    if (scoreDiff !== 0) return scoreDiff;
    return new Date(right.date || 0).getTime() - new Date(left.date || 0).getTime();
  });
  const safeLimit = Math.min(Math.max(Number(limit) || 60, 1), MAX_RESULTS);
  const sliced = results.slice(0, safeLimit);
  const countsByType = Object.fromEntries(SEARCH_TYPES.map((type) => [type, 0]));
  for (const item of results) {
    if (countsByType[item.type] !== undefined) countsByType[item.type] += 1;
  }
  const missingSources = [];
  if (wants('memory') && !asArray(memories).length) missingSources.push('memory');
  if (wants('documents') && !asArray(documents).length) missingSources.push('documents');
  return {
    query: normalizedQuery,
    filters: {
      types: normalized.types,
      userId: normalized.userId || null,
      customerId: normalized.customerId || null,
      project: normalized.project || null,
      priority: normalized.priority || null,
      dateFrom: normalized.dateFrom ? normalized.dateFrom.toISOString() : null,
      dateTo: normalized.dateTo ? normalized.dateTo.toISOString() : null,
      companyId: normalizedCompanyId,
    },
    results: sliced,
    total: results.length,
    returned: sliced.length,
    countsByType,
    completeness: {
      complete: missingSources.length === 0,
      missing: missingSources,
      note: sliced.length
        ? 'Résultats limités aux données accessibles dans GoOn pour votre entreprise et vos droits. Les données non enregistrées ou non autorisées ne sont pas incluses.'
        : 'Aucun résultat accessible. Vérifiez les filtres ou l’exhaustivité des données dans GoOn.',
    },
    privacy: {
      scope: 'tenant',
      memoryLevelsEnforced: true,
      note: 'Les mémoires personnelles, d’équipe, d’entreprise et client sont filtrées selon vos droits ; les contenus sensibles restent chiffrés au repos.',
    },
    generatedAt: at.toISOString(),
  };
}

module.exports = {
  MAX_QUERY_LENGTH,
  MAX_RESULTS,
  PRIORITIES,
  SEARCH_TYPES,
  globalSearch,
  normalizeFilters,
};
