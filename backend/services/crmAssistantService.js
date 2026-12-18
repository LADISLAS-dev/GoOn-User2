const {
  asArray,
  createRecord,
  normalizeNow,
  requireObjectId,
  resolveModels,
  safeFindOneLean,
  toPlain,
} = require('./aiAction/actionCore');

function text(value, max = 2000) {
  return String(value || '').trim().slice(0, max);
}

function normalizeCrmMode(mode, settings = {}) {
  const requested = String(mode || 'suggestion').toLowerCase();
  const autopilot = settings?.crmAutopilotEnabled === true && settings?.explicitCompanyApproval === true;
  if (requested === 'auto' && autopilot) return { mode: 'auto', autoAllowed: true, autoDowngraded: false };
  return {
    mode: 'suggestion',
    autoAllowed: false,
    autoDowngraded: requested === 'auto',
  };
}

async function getCrmAutopilot({ companyId, models = {} } = {}) {
  const Model = resolveModels(models).AIActionSetting;
  const setting = await safeFindOneLean(Model, { companyId: String(companyId) });
  return {
    enabled: setting?.crmAutopilotEnabled === true,
    explicitCompanyApproval: setting?.explicitCompanyApproval === true,
    approvedBy: setting?.crmAutopilotApprovedBy || null,
    approvedAt: setting?.crmAutopilotApprovedAt || null,
  };
}

async function setCrmAutopilot({
  companyId,
  userId,
  enabled = false,
  explicitCompanyApproval = false,
  isOwner = false,
  models = {},
  now = new Date(),
} = {}) {
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const at = normalizeNow(now);
  if (enabled === true && !isOwner) {
    const error = new Error('Seul le propriétaire de l’entreprise peut activer le mode CRM automatique.');
    error.status = 403;
    error.code = 'CRM_AUTOPILOT_OWNER_REQUIRED';
    throw error;
  }
  if (enabled === true && explicitCompanyApproval !== true) {
    const error = new Error('La configuration explicite de l’entreprise (explicitCompanyApproval: true) est requise pour activer le mode CRM automatique.');
    error.status = 400;
    error.code = 'COMPANY_APPROVAL_REQUIRED';
    throw error;
  }
  const data = {
    companyId: normalizedCompanyId,
    crmAutopilotEnabled: enabled === true,
    explicitCompanyApproval: enabled === true && explicitCompanyApproval === true,
    crmAutopilotApprovedBy: enabled === true ? userId || null : null,
    crmAutopilotApprovedAt: enabled === true ? at : null,
    updatedBy: userId || null,
  };
  const Model = resolveModels(models).AIActionSetting;
  let saved = null;
  if (Model && typeof Model.findOneAndUpdate === 'function') {
    saved = await Model.findOneAndUpdate(
      { companyId: normalizedCompanyId },
      { $set: data, $setOnInsert: { companyId: normalizedCompanyId } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } else if (Model && typeof Model.create === 'function') {
    saved = await createRecord(Model, data);
  }
  return {
    enabled: saved?.crmAutopilotEnabled === true || data.crmAutopilotEnabled,
    explicitCompanyApproval: saved?.explicitCompanyApproval === true || data.explicitCompanyApproval,
    approvedBy: saved?.crmAutopilotApprovedBy || data.crmAutopilotApprovedBy,
    approvedAt: saved?.crmAutopilotApprovedAt || data.crmAutopilotApprovedAt,
    setting: toPlain(saved),
  };
}

async function suggestCrmProposals({
  companyId,
  userId = null,
  meetingId = null,
  customerId = null,
  meeting: providedMeeting = null,
  intelligence: providedIntelligence = null,
  customer: providedCustomer = null,
  models = {},
  mode = 'suggestion',
  settings = {},
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const M = resolveModels(models);
  const meeting = providedMeeting || (meetingId
    ? await safeFindOneLean(M.MeetingSession, { _id: String(meetingId), companyId: normalizedCompanyId })
    : null);
  const intelligence = providedIntelligence || (meetingId || meeting?._id
    ? await safeFindOneLean(M.MeetingIntelligence, {
      companyId: normalizedCompanyId,
      meetingId: String(meetingId || meeting?._id),
    })
    : null);
  const resolvedCustomerId = customerId || meeting?.customerId || intelligence?.customerId || null;
  const customer = providedCustomer || (resolvedCustomerId
    ? await safeFindOneLean(M.Customer, { _id: String(resolvedCustomerId), companyId: normalizedCompanyId })
    : null);
  const intel = toPlain(intelligence) || {};
  const summary = text(intel.summaries?.executive || intel.summaries?.quick || meeting?.title || 'Suivi commercial', 1200);
  const normalizedMode = normalizeCrmMode(mode, settings);
  const requiresApproval = normalizedMode.mode !== 'auto';
  const confidence = Number.isFinite(Number(intel.confidence)) ? Math.max(0, Math.min(1, Number(intel.confidence))) : 0.72;
  const proposals = [];
  const customerName = text(customer?.name || meeting?.customerName || meeting?.title || '', 120);
  const customerEmail = text(customer?.email || '', 254);
  const customerPhone = text(customer?.phone || '', 40);
  const customerTags = asArray(customer?.tags).map((tag) => text(tag, 32)).filter(Boolean);
  const meetingResolvedId = meeting?._id ? String(meeting._id) : (meetingId ? String(meetingId) : null);
  const resolvedCustomerKey = customer?._id ? String(customer._id) : null;

  if (!customer && customerName) {
    proposals.push({
      actionType: 'update_crm',
      title: `Créer le contact ${customerName}`.slice(0, 160),
      summary: 'Contact commercial proposé à partir de la réunion analysée.',
      confidence,
      requiresApproval,
      source: 'crm',
      sourceId: meetingResolvedId || normalizedCompanyId,
      payload: {
        crmOperation: 'create_contact',
        createNew: true,
        name: customerName,
        email: customerEmail,
        phone: customerPhone,
        status: 'lead',
        tags: ['ia', ...customerTags.filter((tag) => tag !== 'ia')].slice(0, 10),
        notes: summary,
      },
    });
  }

  if (customer || resolvedCustomerKey) {
    const updateFields = {};
    if (!customerEmail && meeting?.customerEmail) updateFields.email = text(meeting.customerEmail, 254);
    if (!customerPhone && meeting?.customerPhone) updateFields.phone = text(meeting.customerPhone, 40);
    if (intel.understanding?.meetingType === 'commercial') updateFields.tags = ['commercial'];
    if (Object.keys(updateFields).length) {
      proposals.push({
        actionType: 'update_crm',
        title: `Enrichir la fiche client ${customerName || ''}`.trim().slice(0, 160),
        summary: 'Champs client manquants détectés dans les données de réunion.',
        confidence,
        requiresApproval,
        source: 'crm',
        sourceId: meetingResolvedId || resolvedCustomerKey || normalizedCompanyId,
        payload: {
          crmOperation: 'enrich_customer',
          customerId: resolvedCustomerKey || customer?.id || null,
          ...updateFields,
        },
      });
    }
    if (summary) {
      proposals.push({
        actionType: 'update_crm',
        title: `Ajouter une note au client ${customerName || ''}`.trim().slice(0, 160),
        summary: 'Note de suivi commerciale proposée.',
        confidence,
        requiresApproval,
        source: 'crm',
        sourceId: meetingResolvedId || resolvedCustomerKey || normalizedCompanyId,
        payload: {
          crmOperation: 'add_note',
          customerId: resolvedCustomerKey || customer?.id || null,
          note: summary,
        },
      });
    }
    const opportunities = asArray(intel.opportunities);
    for (const opportunity of opportunities.slice(0, 2)) {
      const label = text(opportunity?.type || opportunity?.description || opportunity?.title || 'Opportunité', 120);
      proposals.push({
        actionType: 'update_crm',
        title: `Créer l’opportunité : ${label}`.slice(0, 160),
        summary: text(opportunity?.description || opportunity?.potentialValue || 'Opportunité détectée', 500),
        confidence: Number.isFinite(Number(opportunity?.confidence)) ? Math.max(0, Math.min(1, Number(opportunity.confidence))) : confidence,
        requiresApproval,
        source: 'crm',
        sourceId: meetingResolvedId || resolvedCustomerKey || normalizedCompanyId,
        payload: {
          crmOperation: 'create_opportunity',
          customerId: resolvedCustomerKey || customer?.id || null,
          opportunityLabel: label,
          note: text(`${label}${opportunity?.potentialValue ? ` — ${opportunity.potentialValue}` : ''}`, 500),
        },
      });
    }
    if (customer?.status === 'lead' && (intel.understanding?.meetingType === 'commercial' || opportunities.length)) {
      proposals.push({
        actionType: 'update_crm',
        title: `Mettre à jour le statut de ${customerName || 'ce client'}`.trim().slice(0, 160),
        summary: 'Passage proposé de prospect à client actif après réunion commerciale.',
        confidence,
        requiresApproval,
        source: 'crm',
        sourceId: meetingResolvedId || resolvedCustomerKey || normalizedCompanyId,
        payload: {
          crmOperation: 'update_status',
          customerId: resolvedCustomerKey || customer?.id || null,
          status: 'active',
        },
      });
    }
  }

  const firstAction = asArray(intel.actions)[0];
  if (firstAction?.task || meeting || customer) {
    const title = firstAction?.task
      ? `Relancer : ${text(firstAction.task, 100)}`
      : `Tâche commerciale — ${customerName || text(meeting?.title || 'suivi client', 80)}`;
    proposals.push({
      actionType: 'create_task',
      title: title.slice(0, 160),
      summary: 'Tâche commerciale proposée par le CRM autopilot.',
      confidence,
      requiresApproval,
      source: 'crm',
      sourceId: meetingResolvedId || resolvedCustomerKey || normalizedCompanyId,
      payload: {
        title: title.slice(0, 120),
        description: text(summary || 'Suivi commercial proposé par GoOn AI.', 2000),
        priority: ['low', 'normal', 'high', 'urgent'].includes(firstAction?.priority) ? firstAction.priority : 'normal',
        dueAt: firstAction?.dueAt || null,
      },
    });
  }

  return {
    companyId: normalizedCompanyId,
    userId: userId ? String(userId) : null,
    meetingId: meetingResolvedId,
    customerId: resolvedCustomerKey,
    mode: normalizedMode.mode,
    autoAllowed: normalizedMode.autoAllowed,
    autoDowngraded: normalizedMode.autoDowngraded,
    requiresApproval,
    generatedAt: at.toISOString(),
    proposals: proposals.slice(0, 8),
    note: normalizedMode.mode === 'auto'
      ? 'Mode CRM automatique activé explicitement par l’entreprise : les actions seront exécutées après leur création, sans envoi externe.'
      : 'Mode suggestion uniquement : chaque action CRM doit être approuvée par l’utilisateur.',
  };
}

module.exports = {
  getCrmAutopilot,
  normalizeCrmMode,
  setCrmAutopilot,
  suggestCrmProposals,
};
