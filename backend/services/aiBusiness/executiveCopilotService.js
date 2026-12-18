const executiveAnalyticsService = require('../executiveAnalyticsService');
const businessBrainService = require('../businessBrainService');
const actionHistoryService = require('../aiAction/actionHistoryService');
const businessMemoryGraphService = require('./businessMemoryGraphService');
const memoryRetrievalService = require('./memoryRetrievalService');
const {
  asArray, normalizeNow, requireObjectId, resolveModels, round, safeFindLean, truncate,
} = require('./phase5Core');

const CEO_BRIEF_SECTIONS = Object.freeze([
  'revenue',
  'importantClients',
  'problems',
  'opportunities',
  'urgentActions',
  'risks',
]);

function moneyFromMinor(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return round(number / 100, 2);
}

function isWithinPeriod(dateValue, start, end) {
  const time = new Date(dateValue).getTime();
  if (!Number.isFinite(time)) return false;
  return time >= start.getTime() && time <= end.getTime();
}

function normalizePeriodDays(value, fallback = 30) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.min(Math.max(Math.round(number), 1), 365);
}

async function loadRevenue({ companyId, start, end, models }) {
  const M = resolveModels(models);
  const invoices = await safeFindLean(M.Invoice, { companyId }, { limit: 1000 });
  const relevant = invoices.filter((invoice) => String(invoice.companyId) === String(companyId)
    && isWithinPeriod(invoice.issuedAt || invoice.createdAt, start, end));
  let invoicedMinor = 0;
  let paidMinor = 0;
  let overdueMinor = 0;
  const overdue = [];
  for (const invoice of relevant) {
    if (invoice.status === 'void') continue;
    const total = Number(invoice.totalMinor || 0);
    const paid = Number(invoice.paidMinor || 0);
    invoicedMinor += total;
    paidMinor += paid;
    const dueAt = invoice.dueAt || invoice.createdAt;
    const isOverdue = invoice.status !== 'paid' && dueAt && new Date(dueAt).getTime() < end.getTime();
    if (isOverdue) {
      overdueMinor += Math.max(0, total - paid);
      overdue.push({
        invoiceId: String(invoice._id || ''),
        customerName: invoice.customer?.name || invoice.customerName || 'Client',
        amount: moneyFromMinor(Math.max(0, total - paid)),
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
      });
    }
  }
  return {
    invoiced: moneyFromMinor(invoicedMinor),
    collected: moneyFromMinor(paidMinor),
    outstanding: moneyFromMinor(Math.max(0, invoicedMinor - paidMinor)),
    overdue: moneyFromMinor(overdueMinor),
    invoiceCount: relevant.length,
    overdueInvoices: overdue.slice(0, 8),
    currency: relevant[0]?.currency || 'USD',
    summary: relevant.length
      ? `${moneyFromMinor(paidMinor)} ${relevant[0]?.currency || 'USD'} collectés sur ${moneyFromMinor(invoicedMinor)} facturés.`
      : 'Aucune facture sur la période.',
  };
}

async function loadImportantClients({ companyId, models, memoryNodes = [] }) {
  const M = resolveModels(models);
  const customers = await safeFindLean(M.Customer, { companyId }, { sort: { isFavorite: -1, updatedAt: -1 }, limit: 50 });
  const clients = customers
    .filter((customer) => String(customer.companyId) === String(companyId))
    .slice(0, 8)
    .map((customer) => ({
      customerId: String(customer._id || ''),
      name: customer.name || 'Client',
      status: customer.status || 'active',
      isFavorite: customer.isFavorite === true,
      email: customer.email || '',
      updatedAt: customer.updatedAt ? new Date(customer.updatedAt).toISOString() : null,
    }));
  const clientNodes = asArray(memoryNodes).filter((node) => node.nodeType === 'client').slice(0, 5);
  return {
    count: clients.length,
    favorites: clients.filter((client) => client.isFavorite).length,
    clients,
    memoryHighlights: clientNodes.map((node) => ({ id: node._id, title: node.title, summary: node.summary || '' })),
    summary: clients.length
      ? `${clients.length} client(s) suivis, dont ${clients.filter((client) => client.isFavorite).length} favori(s).`
      : 'Aucun client enregistré.',
  };
}

async function loadProblemsAndRisks({ companyId, start, end, models, invoices, pendingActions }) {
  const M = resolveModels(models);
  const tasks = await safeFindLean(M.BusinessTask, { companyId }, { limit: 500 });
  const openTasks = tasks.filter((task) => String(task.companyId) === String(companyId)
    && !['done', 'completed', 'cancelled', 'archived'].includes(String(task.status || ''))
    && (task.dueAt || task.deadline)
    && new Date(task.dueAt || task.deadline).getTime() < end.getTime());
  const pendingCustomers = await safeFindLean(M.Customer, { companyId, status: 'lead' }, { limit: 200 });
  const problems = [];
  const risks = [];
  for (const task of openTasks.slice(0, 6)) {
    problems.push({
      type: 'overdue_task',
      id: String(task._id || ''),
      title: task.title || 'Tâche en retard',
      detail: `Échéance dépassée : ${task.dueAt || task.deadline ? new Date(task.dueAt || task.deadline).toISOString() : 'inconnue'}`,
      severity: 'high',
    });
  }
  for (const item of asArray(invoices.overdueInvoices).slice(0, 6)) {
    problems.push({
      type: 'overdue_invoice',
      id: item.invoiceId,
      title: `Facture impayée — ${item.customerName}`,
      detail: `${item.amount} en retard d’échéance.`,
      severity: 'high',
    });
    risks.push({
      type: 'cash_risk',
      id: item.invoiceId,
      title: `Risque de trésorerie — ${item.customerName}`,
      detail: `${item.amount} impayés.`,
      severity: invoices.overdue > 0 ? 'high' : 'medium',
    });
  }
  if (pendingActions.length >= 5) {
    risks.push({
      type: 'pending_actions_backlog',
      id: 'pending_actions',
      title: 'Accumulation d’actions IA à valider',
      detail: `${pendingActions.length} actions attendent une décision humaine.`,
      severity: pendingActions.length >= 15 ? 'high' : 'medium',
    });
  }
  if (pendingCustomers.length > 0) {
    risks.push({
      type: 'unconverted_leads',
      id: 'leads',
      title: 'Opportunités non converties',
      detail: `${pendingCustomers.length} prospect(s) au statut lead.`,
      severity: 'medium',
    });
  }
  return { overdueTasks: openTasks.length, leads: pendingCustomers.length, problems: problems.slice(0, 12), risks: risks.slice(0, 12) };
}

function buildOpportunities({ memoryNodes = [], analytics = null, clients = null }) {
  const opportunities = [];
  for (const node of asArray(memoryNodes)) {
    if (node.nodeType === 'insight' || node.nodeType === 'decision') {
      opportunities.push({
        type: node.nodeType,
        id: node._id,
        title: node.title,
        detail: truncate(node.summary || '', 240),
        confidence: Number(node.confidence || 0.7),
      });
    }
  }
  const sales = analytics?.salesPerformance;
  if (sales && Number(sales.opportunitiesDetected || 0) > 0) {
    opportunities.push({
      type: 'sales',
      id: 'sales_performance',
      title: 'Réunions commerciales détectées',
      detail: `${sales.opportunitiesDetected} opportunité(s) détectée(s) sur la période.`,
      confidence: 0.75,
    });
  }
  if (clients?.favorites > 0) {
    opportunities.push({
      type: 'client',
      id: 'favorite_clients',
      title: 'Clients prioritaires à développer',
      detail: `${clients.favorites} client(s) favori(s) à relancer.`,
      confidence: 0.7,
    });
  }
  return opportunities.slice(0, 10);
}

async function loadUrgentActions({ companyId, models }) {
  const M = resolveModels(models);
  const pending = await safeFindLean(M.AIAgentAction, { companyId, status: 'waiting_approval' }, { limit: 50 });
  const filtered = pending.filter((action) => String(action.companyId) === String(companyId)
    && String(action.status || '') === 'waiting_approval');
  return filtered.map((action) => ({
    actionId: String(action._id || ''),
    actionType: action.actionType,
    title: action.title || action.actionType,
    summary: action.summary || '',
    confidence: Number(action.confidence || 0),
    scheduledAt: action.scheduledAt ? new Date(action.scheduledAt).toISOString() : null,
    status: action.status,
  }));
}

function buildRecommendations({ revenue, problems, risks, opportunities, urgentActions }) {
  const recommendations = [];
  if (urgentActions.length) recommendations.push(`Valider ou refuser les ${urgentActions.length} action(s) IA en attente dans le centre de validation.`);
  if (revenue.overdue > 0) recommendations.push('Lancer une relance des factures échues et prioriser les montants les plus élevés.');
  if (problems.length) recommendations.push('Traiter les tâches en retard et les problèmes opérationnels signalés.');
  if (opportunities.length) recommendations.push('Préparer une proposition pour les opportunités identifiées dans les sources.');
  if (risks.length) recommendations.push('Surveiller les risques listés et assigner un responsable à chacun.');
  if (!recommendations.length) recommendations.push('Aucun signal critique : poursuivez le suivi des indicateurs et indexez de nouvelles sources.');
  return recommendations.slice(0, 5);
}

function buildHeadline({ revenue, urgentActions, risks, opportunities }) {
  const parts = [];
  parts.push(`${revenue.collected} collectés`);
  if (urgentActions.length) parts.push(`${urgentActions.length} action(s) urgente(s)`);
  if (risks.length) parts.push(`${risks.length} risque(s) détecté(s)`);
  if (opportunities.length) parts.push(`${opportunities.length} opportunité(s)`);
  return parts.join(' · ');
}

async function buildDailyCeoBrief({
  companyId, userId = null, periodDays = 30, models = {}, now = new Date(),
  analytics = null, memoryNodes = [], invoices = null, urgentActions = null, problems = null, opportunities = null, clients = null,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  const days = normalizePeriodDays(periodDays);
  const start = new Date(at.getTime() - days * 86400000);
  const resolvedInvoices = invoices || await loadRevenue({ companyId: normalizedCompanyId, start, end: at, models });
  const resolvedClients = clients || await loadImportantClients({ companyId: normalizedCompanyId, models, memoryNodes });
  const pending = urgentActions || await loadUrgentActions({ companyId: normalizedCompanyId, models });
  const resolvedProblems = problems || await loadProblemsAndRisks({
    companyId: normalizedCompanyId, start, end: at, models, invoices: resolvedInvoices, pendingActions: pending,
  });
  const resolvedOpportunities = opportunities || buildOpportunities({ memoryNodes, analytics, clients: resolvedClients });
  const sections = {
    revenue: resolvedInvoices,
    importantClients: resolvedClients,
    problems: resolvedProblems.problems,
    opportunities: resolvedOpportunities,
    urgentActions: pending,
    risks: resolvedProblems.risks,
  };
  const recommendations = buildRecommendations({
    revenue: resolvedInvoices,
    problems: resolvedProblems.problems,
    risks: resolvedProblems.risks,
    opportunities: resolvedOpportunities,
    urgentActions: pending,
  });
  return {
    title: 'Daily CEO Brief — GoOn',
    headline: buildHeadline({
      revenue: resolvedInvoices,
      urgentActions: pending,
      risks: resolvedProblems.risks,
      opportunities: resolvedOpportunities,
    }),
    generatedAt: at.toISOString(),
    period: { days, from: start.toISOString(), to: at.toISOString() },
    sections,
    recommendations,
    notice: 'Brief exécutif généré à partir des données internes accessibles. Aucune action externe n’est déclenchée automatiquement.',
  };
}

async function buildExecutiveCopilot({
  companyId,
  userId = null,
  roleKey = '',
  isOwner = false,
  isManager = false,
  periodDays,
  question = '',
  includeBrief = true,
  includeAnalytics = true,
  includeMemory = true,
  models = {},
  now = new Date(),
  brainQuestion = null,
  analyticsBuilder = executiveAnalyticsService.buildExecutiveAnalytics,
  brainQuery = businessBrainService.askBusinessBrain,
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  const days = normalizePeriodDays(periodDays);
  const start = new Date(at.getTime() - days * 86400000);
  const M = resolveModels(models);

  let analytics = null;
  if (includeAnalytics) {
    try {
      analytics = await analyticsBuilder({
        companyId: normalizedCompanyId,
        userId,
        scope: 'company',
        periodDays: days,
        isManager: true,
        isOwner,
        models: M,
        now: at,
      });
    } catch (_) {
      analytics = null;
    }
  }

  let memoryGraph = null;
  let memoryNodes = [];
  if (includeMemory) {
    try {
      memoryGraph = await businessMemoryGraphService.getMemoryGraph({
        companyId: normalizedCompanyId,
        userId,
        limit: 120,
        models: M,
      });
      memoryNodes = asArray(memoryGraph.nodes);
    } catch (_) {
      memoryGraph = null;
      memoryNodes = [];
    }
  }

  const revenue = await loadRevenue({ companyId: normalizedCompanyId, start, end: at, models: M });
  const clients = await loadImportantClients({ companyId: normalizedCompanyId, models: M, memoryNodes });
  const urgentActions = await loadUrgentActions({ companyId: normalizedCompanyId, models: M });
  const problemsAndRisks = await loadProblemsAndRisks({
    companyId: normalizedCompanyId, start, end: at, models: M, invoices: revenue, pendingActions: urgentActions,
  });
  const opportunities = buildOpportunities({ memoryNodes, analytics, clients });
  const brief = includeBrief ? await buildDailyCeoBrief({
    companyId: normalizedCompanyId,
    userId,
    periodDays: days,
    models: M,
    now: at,
    analytics,
    memoryNodes,
    invoices: revenue,
    urgentActions,
    problems: problemsAndRisks,
    opportunities,
    clients,
  }) : null;
  const recommendations = brief?.recommendations || buildRecommendations({
    revenue, problems: problemsAndRisks.problems, risks: problemsAndRisks.risks, opportunities, urgentActions,
  });

  let brain = null;
  const effectiveQuestion = question || brainQuestion;
  if (effectiveQuestion && typeof brainQuery === 'function') {
    try {
      brain = await brainQuery({
        companyId: normalizedCompanyId,
        userId,
        question: effectiveQuestion,
        isManager: isManager || isOwner,
        models: M,
        now: at,
        useAi: false,
      });
    } catch (_) {
      brain = null;
    }
  }

  let memoryContext = null;
  if (includeMemory && (effectiveQuestion || opportunities.length)) {
    try {
      memoryContext = await memoryRetrievalService.getMemoryContext({
        companyId: normalizedCompanyId,
        userId,
        roleKey,
        isOwner,
        query: effectiveQuestion || 'opportunité risque client décision',
        limit: 5,
        models: M,
        now: at,
      });
    } catch (_) {
      memoryContext = null;
    }
  }

  let actionSummary = null;
  try {
    actionSummary = await actionHistoryService.getActionAnalytics({
      companyId: normalizedCompanyId,
      userId: null,
      periodDays: days,
      models: M,
      now: at,
    });
  } catch (_) {
    actionSummary = null;
  }

  return {
    companyId: normalizedCompanyId,
    generatedAt: at.toISOString(),
    period: { days, from: start.toISOString(), to: at.toISOString() },
    sections: {
      revenue,
      importantClients: clients,
      problems: problemsAndRisks.problems,
      opportunities,
      urgentActions,
      risks: problemsAndRisks.risks,
    },
    dailyCeoBrief: brief,
    analytics,
    actionSummary,
    memory: {
      stats: memoryGraph?.stats || { nodeCount: memoryNodes.length, relationCount: 0, byType: {}, byTier: {} },
      highlights: memoryContext?.items || [],
      mode: memoryContext?.mode || 'none',
    },
    brain: brain
      ? {
        answer: brain.answer,
        intent: brain.intent,
        confidence: brain.confidence,
        sources: asArray(brain.sources).slice(0, 6),
      }
      : null,
    recommendations,
    sources: [
      { type: 'invoices', count: revenue.invoiceCount },
      { type: 'customers', count: clients.count },
      { type: 'memory', count: memoryNodes.length },
      { type: 'pendingActions', count: urgentActions.length },
    ],
    notice: 'Copilot exécutif : GoOn synthétise vos données internes. Toute action proposée reste soumise à validation humaine.',
  };
}

async function getExecutiveCopilot(options = {}) {
  return buildExecutiveCopilot(options);
}

module.exports = {
  CEO_BRIEF_SECTIONS,
  buildDailyCeoBrief,
  buildExecutiveCopilot,
  buildHeadline,
  buildOpportunities,
  buildRecommendations,
  getExecutiveCopilot,
  loadImportantClients,
  loadRevenue,
  loadUrgentActions,
};
