const {
  actionError,
  appendHistory,
  isValidObjectId,
  normalizeNow,
  requireObjectId,
  resolveModels,
  safeFindOneLean,
  serializeAction,
  toPlain,
  updateActionRecord,
} = require('./actionCore');

async function modifyRelated(Model, id, updates, { companyId, at, session = null } = {}) {
  if (!id || !isValidObjectId(id)) {
    throw actionError('Ressource liée introuvable pour le rollback.', 409, 'ROLLBACK_RESOURCE_MISSING');
  }
  const filter = { _id: String(id), companyId: String(companyId) };
  if (Model && typeof Model.findOneAndUpdate === 'function') {
    const options = { new: true };
    if (session) options.session = session;
    const updated = await Model.findOneAndUpdate(filter, { $set: { ...updates, updatedAt: at } }, options);
    return toPlain(updated) || { _id: String(id), ...updates };
  }
  if (Model && typeof Model.findOne === 'function') {
    const doc = await safeFindOneLean(Model, filter);
    if (doc && typeof doc.save === 'function') {
      Object.assign(doc, updates, { updatedAt: at });
      await doc.save(session ? { session } : undefined);
      return toPlain(doc);
    }
  }
  return { _id: String(id), ...updates };
}

async function rollbackAction({
  companyId,
  actorId = null,
  actionId,
  reason = '',
  models = {},
  now = new Date(),
  session = null,
  transports = {},
} = {}) {
  const at = normalizeNow(now);
  const normalizedCompanyId = requireObjectId(companyId, 'L’entreprise');
  const normalizedActionId = requireObjectId(actionId, 'L’action');
  const M = resolveModels(models);
  const raw = await safeFindOneLean(M.AIAgentAction, { _id: normalizedActionId, companyId: normalizedCompanyId });
  if (!raw) {
    const error = new Error('Action IA introuvable.');
    error.status = 404;
    error.code = 'AI_ACTION_NOT_FOUND';
    throw error;
  }
  const action = toPlain(raw);
  if (action.status === 'rolled_back') return { ...serializeAction(action), reused: true };
  if (action.status !== 'completed' || action.rollbackAvailable !== true) {
    throw actionError('Cette action ne peut pas être annulée : rollback indisponible ou action non terminée.', 409, 'ACTION_NOT_ROLLBACKABLE');
  }
  const rollbackData = action.rollbackData && typeof action.rollbackData === 'object' ? action.rollbackData : {};
  const result = action.result && typeof action.result === 'object' ? action.result : {};
  const details = {};

  if (action.actionType === 'create_task') {
    const taskId = rollbackData.taskId || result.taskId;
    const updated = await modifyRelated(M.BusinessTask, taskId, {
      status: 'cancelled',
      updatedBy: actorId || action.userId || null,
    }, { companyId: normalizedCompanyId, at, session });
    details.taskId = taskId;
    details.status = updated?.status || 'cancelled';
  } else if (action.actionType === 'create_reminder' || action.actionType === 'send_notification') {
    const notificationId = rollbackData.notificationId || result.notificationId;
    const updated = await modifyRelated(M.Notification, notificationId, {
      status: 'cancelled',
      errorMessage: 'Action IA annulée par rollback.',
      metadata: { ...(action.metadata || {}), aiRolledBack: true, rollbackReason: String(reason || '').slice(0, 300) },
    }, { companyId: normalizedCompanyId, at, session });
    details.notificationId = notificationId;
    details.status = updated?.status || 'cancelled';
  } else if (action.actionType === 'schedule_appointment') {
    const appointmentId = rollbackData.appointmentId || result.appointmentId;
    const updated = await modifyRelated(M.Appointment, appointmentId, {
      status: 'cancelled',
      cancellationReason: String(reason || 'Rollback action IA').slice(0, 300),
    }, { companyId: normalizedCompanyId, at, session });
    details.appointmentId = appointmentId;
    details.status = updated?.status || 'cancelled';
  } else if (action.actionType === 'update_crm') {
    const customerId = rollbackData.customerId || result.customerId;
    if (rollbackData.created === true) {
      let removed = false;
      if (M.Customer && typeof M.Customer.deleteOne === 'function' && customerId) {
        await M.Customer.deleteOne({ _id: String(customerId), companyId: normalizedCompanyId }, session ? { session } : undefined);
        removed = true;
      }
      if (!removed) {
        await modifyRelated(M.Customer, customerId, { status: 'inactive', notes: 'Contact créé puis annulé par rollback IA.' }, { companyId: normalizedCompanyId, at, session });
      }
      details.customerId = customerId;
      details.deleted = removed;
    } else {
      const previous = rollbackData.previous && typeof rollbackData.previous === 'object' ? rollbackData.previous : {};
      const restored = await modifyRelated(M.Customer, customerId, previous, { companyId: normalizedCompanyId, at, session });
      details.customerId = customerId;
      details.restoredFields = Object.keys(previous);
      details.status = restored?.status || 'restored';
    }
  } else if (action.actionType === 'generate_document') {
    const documentId = rollbackData.documentId || result.documentId;
    const updated = await modifyRelated(M.BusinessDocument, documentId, {
      archivedAt: at,
      updatedBy: actorId || action.userId || null,
    }, { companyId: normalizedCompanyId, at, session });
    details.documentId = documentId;
    details.archived = Boolean(updated?.archivedAt || at);
  } else if (action.actionType === 'send_email' || action.actionType === 'send_sms') {
    if (typeof transports.rollbackMessage === 'function') {
      const providerRollback = await transports.rollbackMessage({
        companyId: normalizedCompanyId,
        actionId: normalizedActionId,
        payload: action.payload,
        rollbackData,
      });
      details.providerRollback = providerRollback || { compensated: true };
      details.compensation = 'provider_rollback';
    } else {
      details.compensation = 'cancellation_recorded';
      details.externalUnsendable = true;
      details.note = 'Message externe déjà remis au fournisseur : l’annulation logique est tracée et auditée ; la suppression physique dépend des capacités du fournisseur.';
    }
    details.channel = rollbackData.channel || (action.actionType === 'send_email' ? 'email' : 'sms');
    details.to = rollbackData.to || action.payload?.to || '';
  } else if (action.actionType === 'prepare_meeting') {
    details.noSideEffect = true;
  }

  const rollbackResult = {
    success: true,
    actionType: action.actionType,
    rolledBackAt: at.toISOString(),
    rolledBackBy: actorId || null,
    reason: String(reason || '').slice(0, 500),
    details,
  };
  const history = appendHistory(action, {
    at,
    by: actorId || null,
    action: 'rolled_back',
    detail: rollbackResult,
  });
  const updated = await updateActionRecord(M.AIAgentAction, action, {
    session,
    set: {
      status: 'rolled_back',
      rolledBackAt: at,
      rollbackBy: actorId || null,
      rollbackReason: String(reason || '').slice(0, 500),
      rollbackAvailable: false,
      nextRetryAt: null,
      history,
      result: { ...result, rollback: rollbackResult },
      metadata: { ...(action.metadata || {}), rollbackResult },
      updatedAt: at,
    },
  });
  return { ...serializeAction(updated), reused: false, rollbackResult };
}

module.exports = {
  modifyRelated,
  rollbackAction,
};
