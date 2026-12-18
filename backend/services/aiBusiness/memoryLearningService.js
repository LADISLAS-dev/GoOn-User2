const {
  asArray, isValidObjectId, normalizeNow, requireObjectId, resolveModels,
  safeFindOneLean, truncate, updateRecord,
} = require('./phase5Core');
const graph = require('./businessMemoryGraphService');

async function ensureNode({ payload, models, now }) {
  const existing = await graph.findNodeBySource({
    companyId: payload.companyId,
    nodeType: payload.nodeType,
    sourceType: payload.sourceType,
    sourceId: payload.sourceId,
    models,
  });
  if (existing) return { node: graph.serializeNode(existing, { includeContent: false }), reused: true };
  const node = await graph.createMemoryNode({ ...payload, models, now });
  return { node, reused: false };
}

async function ensureRelation({ payload, models, now }) {
  const relation = await graph.createMemoryRelation({ ...payload, models, now });
  return { relation, reused: relation.reused === true };
}

async function learnFromMeeting({
  companyId, userId = null, meetingId, policy = null, privacyProfileKey = '', models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedMeetingId = requireObjectId(meetingId, 'La réunion');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const session = await safeFindOneLean(M.MeetingSession, { _id: normalizedMeetingId, companyId: normalizedCompanyId });
  if (!session || String(session.companyId) !== normalizedCompanyId) {
    const error = new Error('Séance introuvable.');
    error.status = 404;
    error.code = 'MEETING_NOT_FOUND';
    throw error;
  }
  const intelligence = await safeFindOneLean(M.MeetingIntelligence, { companyId: normalizedCompanyId, meetingId: normalizedMeetingId });
  const customerId = (intelligence?.customerId || session.customerId) && isValidObjectId(intelligence?.customerId || session.customerId)
    ? String(intelligence?.customerId || session.customerId)
    : null;
  const customer = customerId ? await safeFindOneLean(M.Customer, { _id: customerId, companyId: normalizedCompanyId }) : null;
  const intel = intelligence && String(intelligence.companyId) === normalizedCompanyId ? intelligence : {};
  const summary = truncate(intel.summaries?.executive || intel.summaries?.quick || session.title || 'Réunion analysée', 2000);
  const createdNodes = [];
  const reusedNodes = [];
  const createdRelations = [];
  const reusedRelations = [];

  async function addNode(payload) {
    const result = await ensureNode({ payload: { companyId: normalizedCompanyId, userId, policy, privacyProfileKey, ...payload }, models: M, now: at });
    (result.reused ? reusedNodes : createdNodes).push(result.node);
    return result.node;
  }

  async function addRelation(fromNodeId, toNodeId, relationType, evidence = '') {
    if (!fromNodeId || !toNodeId) return null;
    const result = await ensureRelation({
      payload: { companyId: normalizedCompanyId, userId, fromNodeId, toNodeId, relationType, evidence, models: M, now: at },
      models: M,
      now: at,
    });
    (result.reused ? reusedRelations : createdRelations).push(result.relation);
    return result.relation;
  }

  let clientNode = null;
  if (customer) {
    clientNode = await addNode({
      nodeType: 'client',
      memoryTier: 'client',
      title: `Client : ${customer.name || 'Client'}`,
      summary: truncate(customer.notes || `Client ${customer.name || ''}`, 1000),
      content: truncate(`${customer.name || ''} ${customer.email || ''} ${customer.phone || ''} ${customer.notes || ''}`, 4000),
      sourceType: 'customer',
      sourceId: String(customer._id),
      customerId: String(customer._id),
      importance: 0.85,
      tags: ['client', ...(asArray(customer.tags) || [])],
    });
  }

  const meetingNode = await addNode({
    nodeType: 'meeting',
    memoryTier: 'operational',
    title: truncate(session.title || 'Réunion', 200),
    summary,
    content: truncate(`${summary}\n${asArray(intel.decisions).map((item) => item.decision || '').join('\n')}`, 8000),
    sourceType: 'meeting',
    sourceId: normalizedMeetingId,
    meetingId: normalizedMeetingId,
    customerId,
    importance: 0.8,
    tags: ['réunion', intel.understanding?.meetingType || 'meeting'],
  });

  if (clientNode) await addRelation(clientNode._id, meetingNode._id, 'client_meeting', summary);

  let previousNode = meetingNode;
  const decisions = asArray(intel.decisions).slice(0, 12);
  for (const decision of decisions) {
    const decisionText = truncate(decision?.decision || decision?.title || '', 180);
    if (!decisionText) continue;
    const decisionNode = await addNode({
      nodeType: 'decision',
      memoryTier: 'strategic',
      title: `Décision : ${decisionText}`,
      summary: truncate(decision?.context || summary, 1000),
      content: decisionText,
      sourceType: 'meeting',
      sourceId: `${normalizedMeetingId}:decision:${decision.decisionId || decisionText.slice(0, 40)}`,
      meetingId: normalizedMeetingId,
      customerId,
      importance: decision?.impact === 'high' ? 0.9 : 0.8,
      tags: ['décision'],
    });
    await addRelation(previousNode._id, decisionNode._id, previousNode.nodeType === 'meeting' ? 'meeting_decision' : 'follows', decisionText);
    previousNode = decisionNode;
  }

  const tasks = asArray(intel.actions).slice(0, 15);
  let lastTaskNode = null;
  for (const task of tasks) {
    const taskText = truncate(task?.task || task?.title || '', 180);
    if (!taskText) continue;
    const taskNode = await addNode({
      nodeType: 'task',
      memoryTier: 'operational',
      title: `Tâche : ${taskText}`,
      summary: truncate(task?.evidence || taskText, 1000),
      content: truncate(`${taskText}${task?.owner ? ` — ${task.owner}` : ''}`, 2000),
      sourceType: 'meeting',
      sourceId: `${normalizedMeetingId}:task:${task.actionId || taskText.slice(0, 40)}`,
      meetingId: normalizedMeetingId,
      customerId,
      importance: task?.priority === 'high' || task?.priority === 'urgent' ? 0.85 : 0.7,
      tags: ['tâche'],
    });
    const parent = previousNode && previousNode.nodeType === 'decision' ? previousNode : meetingNode;
    await addRelation(parent._id, taskNode._id, parent.nodeType === 'decision' ? 'decision_task' : 'meeting_task', taskText);
    lastTaskNode = taskNode;
  }

  const outcomes = [];
  for (const opportunity of asArray(intel.opportunities).slice(0, 5)) {
    outcomes.push({ kind: 'opportunité', text: opportunity?.description || opportunity?.type || 'Opportunité', severity: opportunity?.confidence });
  }
  for (const risk of asArray(intel.risks).slice(0, 5)) {
    outcomes.push({ kind: 'risque', text: risk?.description || risk?.category || 'Risque', severity: risk?.severity });
  }
  let lastOutcomeNode = null;
  for (const outcome of outcomes) {
    const outcomeText = truncate(outcome.text, 180);
    if (!outcomeText) continue;
    const outcomeNode = await addNode({
      nodeType: 'outcome',
      memoryTier: outcome.kind === 'risque' ? 'strategic' : 'long_term',
      title: `${outcome.kind === 'risque' ? 'Risque' : 'Opportunité'} : ${outcomeText}`,
      summary,
      content: outcomeText,
      sourceType: 'meeting',
      sourceId: `${normalizedMeetingId}:outcome:${outcome.kind}:${outcomeText.slice(0, 40)}`,
      meetingId: normalizedMeetingId,
      customerId,
      outcomeId: `${outcome.kind}:${outcomeText.slice(0, 40)}`,
      importance: outcome.kind === 'risque' ? 0.85 : 0.8,
      tags: ['résultat', outcome.kind],
    });
    if (lastTaskNode) await addRelation(lastTaskNode._id, outcomeNode._id, 'references', outcomeText);
    else await addRelation(meetingNode._id, outcomeNode._id, 'references', outcomeText);
    lastOutcomeNode = outcomeNode;
  }

  const aiActions = M.AIAgentAction
    ? await safeFindListActions({ companyId: normalizedCompanyId, meetingId: normalizedMeetingId, Model: M.AIAgentAction })
    : [];
  for (const action of aiActions.slice(0, 10)) {
    const actionNode = await addNode({
      nodeType: 'action',
      memoryTier: 'operational',
      title: `Action : ${action.title || action.actionType}`,
      summary: truncate(action.summary || '', 1000),
      content: truncate(`${action.actionType} ${action.status}`, 1000),
      sourceType: 'ai_action',
      sourceId: String(action._id),
      meetingId: normalizedMeetingId,
      actionId: String(action._id),
      customerId,
      importance: action.status === 'completed' ? 0.85 : 0.65,
      tags: ['action', action.actionType, action.status],
    });
    await addRelation(meetingNode._id, actionNode._id, 'meeting_action', action.title || '');
    if (lastOutcomeNode && action.status === 'completed') {
      await addRelation(actionNode._id, lastOutcomeNode._id, 'action_outcome', action.result?.externalSendPerformed ? 'Envoi externe validé' : 'Action terminée');
    }
  }

  return {
    companyId: normalizedCompanyId,
    meetingId: normalizedMeetingId,
    createdNodes: createdNodes.length,
    reusedNodes: reusedNodes.length,
    createdRelations: createdRelations.length,
    reusedRelations: reusedRelations.length,
    nodes: [...createdNodes, ...reusedNodes].map((node) => ({ _id: node._id, nodeType: node.nodeType, title: node.title })),
    generatedAt: at.toISOString(),
  };
}

async function safeFindListActions({ companyId, meetingId, Model }) {
  try {
    const query = Model.find({ companyId: String(companyId), meetingId: String(meetingId) });
    const lean = query && typeof query.lean === 'function' ? query.lean() : query;
    const rows = await lean;
    return Array.isArray(rows) ? rows.filter((row) => String(row.companyId) === String(companyId) && String(row.meetingId) === String(meetingId)) : [];
  } catch (_) {
    return [];
  }
}

async function learnFromAction({
  companyId, userId = null, actionId, policy = null, privacyProfileKey = '', models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedActionId = requireObjectId(actionId, 'L’action');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const action = await safeFindOneLean(M.AIAgentAction, { _id: normalizedActionId, companyId: normalizedCompanyId });
  if (!action || String(action.companyId) !== normalizedCompanyId) {
    const error = new Error('Action IA introuvable.');
    error.status = 404;
    error.code = 'AI_ACTION_NOT_FOUND';
    throw error;
  }
  const nodeResult = await ensureNode({
    payload: {
      companyId: normalizedCompanyId,
      userId,
      policy,
      privacyProfileKey,
      nodeType: 'action',
      memoryTier: 'operational',
      title: truncate(action.title || `Action ${action.actionType}`, 200),
      summary: truncate(action.summary || '', 1000),
      content: truncate(`${action.actionType} ${action.status} ${action.summary || ''}`, 4000),
      sourceType: 'ai_action',
      sourceId: normalizedActionId,
      actionId: normalizedActionId,
      customerId: action.customerId || null,
      meetingId: action.meetingId || null,
      importance: action.status === 'completed' ? 0.8 : 0.6,
      tags: ['action', action.actionType, action.status],
    },
    models: M,
    now: at,
  });
  let outcomeNode = null;
  if (action.status === 'completed' && action.result) {
    const outcomeResult = await ensureNode({
      payload: {
        companyId: normalizedCompanyId,
        userId,
        policy,
        privacyProfileKey,
        nodeType: 'outcome',
        memoryTier: 'long_term',
        title: `Résultat de l’action : ${truncate(action.title || action.actionType, 140)}`,
        summary: truncate(action.result.externalSendPerformed ? 'Action externe exécutée après validation.' : 'Action terminée.', 1000),
        content: JSON.stringify(action.result).slice(0, 4000),
        sourceType: 'ai_action',
        sourceId: `${normalizedActionId}:outcome`,
        actionId: normalizedActionId,
        meetingId: action.meetingId || null,
        customerId: action.customerId || null,
        importance: 0.75,
        tags: ['résultat', action.actionType],
      },
      models: M,
      now: at,
    });
    outcomeNode = outcomeResult.node;
  }
  let relation = null;
  if (outcomeNode) {
    const linked = await ensureRelation({
      payload: {
        companyId: normalizedCompanyId, userId, fromNodeId: nodeResult.node._id, toNodeId: outcomeNode._id,
        relationType: 'action_outcome', evidence: truncate(action.title || '', 300), models: M, now: at,
      },
      models: M,
      now: at,
    });
    relation = linked.relation;
  }
  return {
    companyId: normalizedCompanyId,
    actionId: normalizedActionId,
    node: nodeResult.node,
    outcomeNode,
    relation,
    reused: nodeResult.reused,
    generatedAt: at.toISOString(),
  };
}

async function learnFromCustomer({
  companyId, userId = null, customerId, policy = null, privacyProfileKey = '', models = {}, now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedCustomerId = requireObjectId(customerId, 'Le client');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const customer = await safeFindOneLean(M.Customer, { _id: normalizedCustomerId, companyId: normalizedCompanyId });
  if (!customer || String(customer.companyId || normalizedCompanyId) !== normalizedCompanyId) {
    const error = new Error('Client introuvable.');
    error.status = 404;
    error.code = 'CUSTOMER_NOT_FOUND';
    throw error;
  }
  const result = await ensureNode({
    payload: {
      companyId: normalizedCompanyId,
      userId,
      policy,
      privacyProfileKey,
      nodeType: 'client',
      memoryTier: 'client',
      title: truncate(`Client : ${customer.name || 'Client'}`, 200),
      summary: truncate(customer.notes || '', 1000),
      content: truncate(`${customer.name || ''} ${customer.email || ''} ${customer.phone || ''} ${customer.notes || ''}`, 4000),
      sourceType: 'customer',
      sourceId: normalizedCustomerId,
      customerId: normalizedCustomerId,
      importance: 0.85,
      tags: ['client', ...(asArray(customer.tags) || [])],
    },
    models: M,
    now: at,
  });
  return { companyId: normalizedCompanyId, customerId: normalizedCustomerId, node: result.node, reused: result.reused, generatedAt: at.toISOString() };
}

async function consolidateMemory({ companyId, models = {}, now = new Date() } = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const at = normalizeNow(now);
  const rows = await safeFindLean(M.BusinessMemoryNode, { companyId: normalizedCompanyId, status: 'active' }, { limit: 500 });
  const candidates = rows.filter((node) => String(node.companyId) === normalizedCompanyId && node.status === 'active');
  let promoted = 0;
  let archived = 0;
  for (const node of candidates) {
    if (node.expiresAt && new Date(node.expiresAt).getTime() < at.getTime()) {
      await updateRecord(M.BusinessMemoryNode, node, { set: { status: 'archived' } });
      archived += 1;
      continue;
    }
    if (node.memoryTier === 'short_term' && (Number(node.accessCount || 0) >= 2 || Number(node.importance || 0) >= 0.75)) {
      const target = node.nodeType === 'decision' || node.nodeType === 'insight' ? 'strategic' : 'long_term';
      await updateRecord(M.BusinessMemoryNode, node, { set: { memoryTier: target } });
      promoted += 1;
    }
  }
  return { companyId: normalizedCompanyId, examined: candidates.length, promoted, archived, generatedAt: at.toISOString() };
}

module.exports = {
  consolidateMemory,
  learnFromAction,
  learnFromCustomer,
  learnFromMeeting,
};
