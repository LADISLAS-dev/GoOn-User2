const Customer = require('../../models/Customer');
const BusinessTask = require('../../models/BusinessTask');
const MeetingCRMInteraction = require('../../models/MeetingCRMInteraction');
const MeetingIntelligence = require('../../models/MeetingIntelligence');
const {
  clampUnit,
  hashId,
  isValidObjectId,
  normalizeArray,
  normalizeNow,
  safeText,
} = require('./utils');

function buildCrmProposal({
  meeting = {},
  customer = null,
  understanding = {},
  summaries = {},
  actions = [],
  decisions = [],
  opportunities = [],
  risks = [],
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const title = safeText(meeting?.title || understanding.mainTopic || 'Réunion', 160);
  const summary = safeText(summaries.executive || summaries.quick || understanding.outcome || '', 1600);
  const tags = [...new Set([
    'reunion',
    ...(understanding.meetingType && understanding.meetingType !== 'autre' ? [understanding.meetingType] : []),
    ...(Array.isArray(understanding.keywords) ? understanding.keywords.slice(0, 3) : []),
  ].map((tag) => safeText(tag, 32).toLowerCase()).filter(Boolean))].slice(0, 8);
  const proposedNote = safeText(`${new Date(at).toISOString().slice(0, 10)} — ${title}${summary ? ` : ${summary}` : ''}`, 1800);
  const customerId = customer?._id ? String(customer._id) : (meeting?.customerId ? String(meeting.customerId) : null);
  const proposalId = hashId('crm', `${meeting?._id || meeting?.id || title}:${at.toISOString().slice(0, 10)}`);

  const customerUpdates = customerId
    ? {
      name: safeText(customer?.name || meeting?.customerName || '', 120),
      email: safeText(customer?.email || '', 254),
      phone: safeText(customer?.phone || '', 40),
      tags,
      noteAppend: proposedNote,
    }
    : {
      name: safeText(meeting?.customerName || understanding.mainTopic || title, 120),
      email: '',
      phone: '',
      tags,
      noteAppend: proposedNote,
      createNew: true,
    };

  const tasks = normalizeArray(actions).map((action) => ({
    actionId: action.actionId,
    title: safeText(action.task, 120),
    description: safeText(`Issue de la réunion « ${title} ». ${action.evidence || ''}`.trim(), 2000),
    status: ['todo', 'in_progress', 'blocked', 'done', 'cancelled'].includes(action.status) ? action.status : 'todo',
    priority: ['low', 'normal', 'high', 'urgent'].includes(action.priority) ? action.priority : 'normal',
    dueAt: action.dueAt || null,
    owner: safeText(action.owner || '', 120),
    confidence: clampUnit(action.confidence, 0.6),
  })).filter((task) => task.title);

  const crmOpportunities = normalizeArray(opportunities).map((opportunity) => ({
    opportunityId: opportunity.opportunityId,
    type: opportunity.type,
    label: safeText(opportunity.description, 200),
    description: safeText(opportunity.description, 1000),
    potentialValue: safeText(opportunity.potentialValue || '', 120),
    confidence: clampUnit(opportunity.confidence, 0.6),
  }));

  const interactions = [
    {
      interactionKey: `${proposalId}:summary`,
      type: 'meeting_summary',
      title: `Compte rendu — ${title}`,
      content: summary || `Réunion « ${title} » analysée.`,
    },
    ...normalizeArray(decisions).map((decision) => ({
      interactionKey: `${proposalId}:decision:${decision.decisionId}`,
      type: 'decision',
      title: `Décision — ${title}`,
      content: decision.decision,
    })),
    ...normalizeArray(risks).slice(0, 10).map((risk) => ({
      interactionKey: `${proposalId}:risk:${risk.riskId}`,
      type: 'risk',
      title: `Risque — ${title}`,
      content: `${risk.category} (${risk.severity}) : ${risk.description}`,
    })),
  ];

  const changes = [];
  if (customer?.name && customerUpdates.name && customerUpdates.name !== customer.name) changes.push({ field: 'name', from: customer.name, to: customerUpdates.name });
  if (customer?.email && customerUpdates.email && customerUpdates.email !== customer.email) changes.push({ field: 'email', from: customer.email, to: customerUpdates.email });
  if (customer?.phone && customerUpdates.phone && customerUpdates.phone !== customer.phone) changes.push({ field: 'phone', from: customer.phone, to: customerUpdates.phone });
  changes.push({ field: 'tags', from: normalizeArray(customer?.tags), to: tags });
  changes.push({ field: 'notes', action: 'append', preview: safeText(proposedNote, 200) });

  return {
    proposalId,
    status: 'proposed',
    autoApplied: false,
    customerId,
    createCustomer: !customerId,
    summary,
    changes,
    customerUpdates,
    company: { tags },
    tasks,
    opportunities: crmOpportunities,
    interactions,
    proposedAt: at.toISOString(),
  };
}

async function applyCrmProposal({
  companyId,
  meetingId,
  proposal = null,
  actorId = null,
  autoApplied = false,
  now = new Date(),
  env = process.env,
  session = null,
} = {}) {
  const at = normalizeNow(now);
  const writeOptions = session ? { session } : undefined;
  const intelligence = await MeetingIntelligence.findOne({ companyId, meetingId });
  if (!intelligence) {
    const error = new Error('Intelligence de réunion introuvable.');
    error.status = 404;
    error.code = 'MEETING_INTELLIGENCE_NOT_FOUND';
    throw error;
  }
  const effectiveProposal = proposal && typeof proposal === 'object' ? proposal : intelligence.crm?.proposal;
  if (!effectiveProposal) {
    const error = new Error('Aucune proposition CRM à appliquer.');
    error.status = 400;
    error.code = 'MEETING_CRM_PROPOSAL_MISSING';
    throw error;
  }

  const meeting = await (async () => {
    try {
      const MeetingSession = require('../../models/MeetingSession');
      return await MeetingSession.findOne({ _id: meetingId, companyId }).lean();
    } catch (_) {
      return null;
    }
  })();

  const customerIdRaw = intelligence.customerId || effectiveProposal.customerId || meeting?.customerId || null;
  const customerId = isValidObjectId(customerIdRaw) ? String(customerIdRaw) : null;
  const createdBy = [actorId, meeting?.ownerId, customerId].find((id) => isValidObjectId(id)) || null;
  const result = {
    status: 'applied',
    proposalId: effectiveProposal.proposalId || hashId('crm', `${companyId}:${meetingId}`),
    autoApplied: Boolean(autoApplied),
    appliedAt: at.toISOString(),
    customerId,
    customerCreated: false,
    customerUpdated: false,
    tasksCreated: [],
    tasksExisting: [],
    tasksSkipped: [],
    opportunities: effectiveProposal.opportunities?.length || 0,
    interactions: [],
  };

  const proposalId = result.proposalId;

  // Update or create the customer.
  if (customerId) {
    const customer = await Customer.findOne({ _id: customerId, companyId });
    if (customer) {
      const updates = effectiveProposal.customerUpdates || {};
      let changed = false;
      for (const field of ['name', 'email', 'phone']) {
        if (updates[field] && updates[field] !== customer[field] && field !== 'name') {
          customer[field] = updates[field];
          changed = true;
        }
      }
      if (Array.isArray(updates.tags) && updates.tags.length) {
        const mergedTags = [...new Set([...normalizeArray(customer.tags), ...updates.tags])].slice(0, 32);
        if (mergedTags.length !== normalizeArray(customer.tags).length) {
          customer.tags = mergedTags;
          changed = true;
        }
      }
      if (updates.noteAppend) {
        const currentNotes = String(customer.notes || '');
        if (!currentNotes.includes(updates.noteAppend.slice(0, 80))) {
          customer.notes = `${currentNotes ? `${currentNotes}\n` : ''}${updates.noteAppend}`.slice(-2000).trim();
          changed = true;
        }
      }
      if (changed) {
        await customer.save(writeOptions);
        result.customerUpdated = true;
      }
    }
  } else if (effectiveProposal.createCustomer && effectiveProposal.customerUpdates?.name && createdBy) {
    const [created] = await Customer.create([{
      companyId,
      createdBy,
      name: safeText(effectiveProposal.customerUpdates.name, 120),
      email: safeText(effectiveProposal.customerUpdates.email || '', 254),
      phone: safeText(effectiveProposal.customerUpdates.phone || '', 40),
      tags: normalizeArray(effectiveProposal.customerUpdates.tags).slice(0, 32),
      notes: safeText(effectiveProposal.customerUpdates.noteAppend || '', 2000),
    }], writeOptions);
    result.customerId = String(created._id);
    result.customerCreated = true;
  }

  // Interactions are idempotent via the unique (companyId, interactionKey) index.
  for (const interaction of normalizeArray(effectiveProposal.interactions)) {
    const key = safeText(interaction.interactionKey || `${proposalId}:summary`, 160);
    let existing = await MeetingCRMInteraction.findOne({ companyId, interactionKey: key });
    if (!existing) {
      try {
        const [createdInteraction] = await MeetingCRMInteraction.create([{
          companyId,
          customerId: result.customerId || null,
          meetingId,
          interactionKey: key,
          type: interaction.type || 'note',
          title: safeText(interaction.title || '', 200),
          content: safeText(interaction.content || '', 4000),
          status: 'applied',
          metadata: { proposalId, autoApplied: Boolean(autoApplied) },
          createdBy: isValidObjectId(actorId) ? actorId : null,
          autoApplied: Boolean(autoApplied),
        }], writeOptions);
        existing = createdInteraction;
      } catch (error) {
        if (error?.code === 11000) {
          existing = await MeetingCRMInteraction.findOne({ companyId, interactionKey: key });
        } else {
          throw error;
        }
      }
    }
    if (existing) result.interactions.push(String(existing._id));
  }

  // Tasks are deduplicated via the CRM interaction ledger keyed on the action id.
  for (const task of normalizeArray(effectiveProposal.tasks)) {
    const actionKey = safeText(task.actionId || hashId('act', task.title), 80);
    const interactionKey = safeText(`task:${meetingId}:${actionKey}`, 160);
    const existingLink = await MeetingCRMInteraction.findOne({ companyId, interactionKey });
    if (existingLink) {
      if (existingLink.metadata?.taskId) {
        const existingTask = await BusinessTask.findOne({ _id: existingLink.metadata.taskId, companyId }).lean();
        if (existingTask) {
          result.tasksExisting.push(String(existingTask._id));
          continue;
        }
      } else {
        // Task was previously skipped (no actor) — allow a new attempt if an actor is now available.
      }
    }
    if (!createdBy) {
      result.tasksSkipped.push(actionKey);
      continue;
    }
    const [createdTask] = await BusinessTask.create([{
      companyId,
      title: safeText(task.title, 120),
      description: safeText(task.description || '', 2000),
      status: task.status || 'todo',
      priority: task.priority || 'normal',
      dueAt: task.dueAt ? new Date(task.dueAt) : null,
      assigneeId: null,
      workflowRunId: null,
      workflowTitle: `Réunion — ${safeText(meeting?.title || 'suivi', 100)}`.slice(0, 100),
      createdBy,
      updatedBy: createdBy,
    }], writeOptions);
    await MeetingCRMInteraction.findOneAndUpdate(
      { companyId, interactionKey },
      {
        $setOnInsert: {
          companyId,
          customerId: result.customerId || null,
          meetingId,
          interactionKey,
          type: 'action',
          title: safeText(createdTask.title, 200),
          content: safeText(createdTask.description || '', 4000),
          status: 'applied',
          metadata: { proposalId, actionId: actionKey, taskId: String(createdTask._id) },
          createdBy: isValidObjectId(actorId) ? actorId : null,
          autoApplied: Boolean(autoApplied),
        },
      },
      { upsert: true, new: true, ...(writeOptions || {}) }
    );
    result.tasksCreated.push(String(createdTask._id));
  }

  result.interactionsCount = result.interactions.length;
  const appliedState = {
    ...effectiveProposal,
    status: 'applied',
    autoApplied: Boolean(autoApplied),
    appliedAt: result.appliedAt,
    appliedBy: isValidObjectId(actorId) ? String(actorId) : null,
    application: {
      customerId: result.customerId,
      customerCreated: result.customerCreated,
      customerUpdated: result.customerUpdated,
      tasksCreated: result.tasksCreated,
      tasksExisting: result.tasksExisting,
      tasksSkipped: result.tasksSkipped,
      interactionIds: result.interactions,
      opportunitiesCount: result.opportunities,
    },
  };
  intelligence.customerId = isValidObjectId(result.customerId) ? result.customerId : intelligence.customerId;
  intelligence.crm = {
    ...(intelligence.crm || {}),
    ...intelligence.crm,
    proposal: intelligence.crm?.proposal || effectiveProposal,
    applied: appliedState,
    status: 'applied',
    autoApplied: Boolean(autoApplied),
  };
  intelligence.crm.proposal = effectiveProposal;
  intelligence.markModified('crm');
  await intelligence.save(writeOptions);

  return result;
}

module.exports = {
  applyCrmProposal,
  buildCrmProposal,
};
