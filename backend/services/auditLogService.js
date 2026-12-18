const AuditLog = require('../models/AuditLog');

const AUDIT_ACTIONS = new Set([
  'customer.create', 'customer.update', 'customer.delete',
  'document.create', 'document.update', 'document.archive', 'document.attachment.upload', 'document.attachment.delete',
  'task.create', 'task.update', 'task.cancel',
  'workflow.create', 'workflow.start', 'workflow.archive',
  'employee.add', 'employee.update', 'employee.invite', 'employee.accept_invite', 'employee.invite_revoke', 'role.create', 'role.update',
  'module.update', 'appointment.update', 'appointment.delete',
  'team_call.room_create', 'team_call.share',
  'marketplace_listing.create', 'marketplace_listing.update', 'marketplace_listing.archive', 'marketplace_listing.renew',
  'business_type.create', 'business_type.update', 'business_module.update',
  'moderation.report.review', 'moderation.report.dismiss', 'moderation.report.review_attempt', 'moderation.report.dismiss_attempt',
  'user.access.update',
  'company.update', 'company.update_attempt', 'company.category_transfer_attempt', 'company.category_transfer', 'company.archive_attempt', 'company.archive', 'company.restore_attempt', 'company.restore', 'company.delete', 'company.booking_settings.update', 'ai_content.review', 'ai_action_proposal.reject',
  'product.create', 'product.update', 'product.archive', 'inventory.movement',
  'promotion.create', 'promotion.update', 'promotion.archive',
  'supplier.create', 'supplier.update', 'purchase_order.create', 'purchase_order.receive',
  'invoice.create', 'invoice.update', 'invoice.issue', 'invoice.payment',
  'sales_order.create', 'sales_order.confirm', 'sales_order.ready', 'sales_order.fulfill', 'sales_order.cancel', 'sales_order.payment', 'payment.refund',
  'sales_order.ready_attempt', 'sales_order.fulfill_attempt', 'sales_order.cancel_attempt', 'sales_order.confirm_attempt',
  'subscription.cancel', 'subscription.resume', 'subscription.cancel_attempt', 'subscription.resume_attempt',
  'subscription.grace_grant', 'subscription.grace_grant_attempt', 'subscription.grace_revoke', 'subscription.grace_revoke_attempt',
  'delegation.create_attempt', 'delegation.create', 'delegation.update_attempt', 'delegation.update', 'delegation.revoke_attempt', 'delegation.revoke', 'delegation.setup_link',
  'communication.send_attempt', 'communication.send',
  'banner.create_attempt', 'banner.create', 'banner.update_attempt', 'banner.update', 'banner.delete_attempt', 'banner.delete',
  'header_decoration.create_attempt', 'header_decoration.create', 'header_decoration.update_attempt', 'header_decoration.update', 'header_decoration.delete_attempt', 'header_decoration.delete',
  'rewards.rule.update_attempt', 'rewards.rule.update',
  'rewards.limits.update_attempt', 'rewards.limits.update',
  'rewards.points.adjust_attempt', 'rewards.points.adjust',
  'rewards.transaction.reverse_attempt', 'rewards.transaction.reverse',
  'rewards.points_claim.resolve_attempt', 'rewards.points_claim.resolve', 'rewards.points_claim.reject_attempt', 'rewards.points_claim.reject',
  'rewards.suspicious_award', 'rewards.daily_limit_reached',
  'rewards.suspicious_award.update_attempt', 'rewards.suspicious_award.update',
  'rewards.recovery.run_attempt', 'rewards.recovery.run',
  'referral.approve_attempt', 'referral.approve', 'referral.reject_attempt', 'referral.reject',
  'referral.wallet.adjust_attempt', 'referral.wallet.adjust',
  'referral.payout.create_attempt', 'referral.payout.create', 'referral.payout.paid_attempt', 'referral.payout.paid', 'referral.payout.cancel_attempt', 'referral.payout.cancel',
  'referral.payout.auto_attempt', 'referral.payout.auto',
  'referral.payout_request.approve_attempt', 'referral.payout_request.approve', 'referral.payout_request.reject_attempt', 'referral.payout_request.reject',
  'referral.settings.update_attempt', 'referral.settings.update', 'referral.backfill_attempt', 'referral.backfill',
  'loyalty.reward_offer.create_attempt', 'loyalty.reward_offer.create', 'loyalty.reward_offer.update_attempt', 'loyalty.reward_offer.update', 'loyalty.reward_offer.archive_attempt', 'loyalty.reward_offer.archive', 'loyalty.reward_redemption.confirm',
  'merchant.campaign.create', 'merchant.campaign.update', 'merchant.campaign.send', 'merchant.campaign.cancel',
  'merchant.review.reply', 'merchant.review.hide', 'merchant.review.report',
  'merchant.reward.duplicate',
  'gamification.level.create', 'gamification.level.update', 'gamification.level.delete', 'gamification.level.seed',
  'gamification.badge.create', 'gamification.badge.update', 'gamification.badge.delete', 'gamification.badge.seed',
  'gamification.mission.create', 'gamification.mission.update', 'gamification.mission.delete', 'gamification.mission.seed',
  'gamification.challenge.create', 'gamification.challenge.update', 'gamification.challenge.delete', 'gamification.challenge.seed',
  'gamification.bonus.create', 'gamification.bonus.update', 'gamification.bonus.delete', 'gamification.bonus.seed',
  'gamification.season.create', 'gamification.season.update', 'gamification.season.delete', 'gamification.season.seed',
  'meeting_session.create', 'meeting_session.update', 'meeting_session.cancel',
  'meeting_session.consent_grant', 'meeting_session.consent_revoke',
  'meeting_session.start', 'meeting_session.pause', 'meeting_session.resume', 'meeting_session.stop',
  'meeting_settings.update', 'meeting_feature_flag.update',
  'meeting_recording.start', 'meeting_recording.upload_url', 'meeting_recording.complete', 'meeting_recording.delete',
  'meeting_speaker.detect', 'meeting_speaker.assign',
  'meeting_intelligence.run', 'meeting_crm.apply', 'meeting_crm.reject', 'meeting_memory.create',
  'meeting_privacy.access', 'meeting_privacy.access_denied', 'meeting_privacy.consent_verified',
  'meeting_privacy.consent_blocked', 'meeting_privacy.ai_allowed', 'meeting_privacy.ai_blocked',
  'meeting_privacy.policy_update', 'meeting_privacy.sensitive_scan', 'meeting_privacy.redaction',
  'meeting_privacy.export', 'meeting_privacy.delete', 'meeting_privacy.restore',
  'meeting_privacy.anonymize', 'meeting_privacy.report', 'meeting_privacy.sharing_blocked',
  'meeting_privacy.encryption_enforced',
  'ai_home.view', 'ai_home.widgets_update',
  'daily_brief.generate', 'daily_brief.read',
  'business_brain.query', 'conversational_search.query', 'enterprise_search.query',
  'premeeting.prepare', 'postmeeting.generate', 'postmeeting.validate',
  'realtime_coach.suggest', 'enterprise_memory.read', 'enterprise_memory.create', 'enterprise_memory.update', 'enterprise_memory.archive',
  'ai_automation.list', 'ai_automation.configure', 'ai_automation.approve', 'ai_automation.reject', 'ai_automation.run', 'ai_automation.company_config',
  'executive_analytics.view',
  'ai_action.plan', 'ai_action.approve', 'ai_action.modify', 'ai_action.reject', 'ai_action.postpone', 'ai_action.cancel', 'ai_action.execute', 'ai_action.fail', 'ai_action.retry', 'ai_action.rollback', 'ai_action.read', 'ai_action.analytics',
  'ai_workflow.list', 'ai_workflow.create', 'ai_workflow.update', 'ai_workflow.approve', 'ai_workflow.reject', 'ai_workflow.trigger',
  'ai_communication.draft', 'ai_communication.list', 'ai_calendar.suggest', 'ai_calendar.agenda', 'ai_calendar.conflicts',
  'ai_crm.suggest', 'ai_crm.autopilot_config', 'ai_document.generate',
  'ai_memory.node_create', 'ai_memory.node_archive', 'ai_memory.policy_create', 'ai_memory.read',
  'ai_knowledge.index', 'ai_knowledge.list', 'ai_rag.query', 'ai_copilot.read',
  'ai_workflow.schedule', 'ai_workflow.condition_evaluate',
  'ai_quality.evaluate', 'ai_quality.read', 'ai_feedback.record', 'ai_learning.apply', 'ai_learning.read',
  'ai_security.scan', 'ai_security.policy', 'ai_business_analytics.read', 'ai_insight.read', 'ai_insight.update',
]);

const AUDIT_ENTITY_TYPES = new Set([
  'customer', 'user', 'employee', 'employee_invitation', 'role', 'business_module', 'business_type', 'moderation_report', 'appointment', 'product', 'promotion_coupon', 'inventory_movement', 'supplier', 'purchase_order', 'invoice', 'invoice_payment', 'sales_order', 'sales_order_payment', 'company', 'ai_action_proposal', 'platform_delegation', 'communication_campaign', 'banner', 'rewards_rule',
  'loyalty_reward_offer', 'loyalty_reward_redemption', 'rewards_account', 'rewards_transaction', 'rewards_recovery', 'rewards_point_claim',
  'merchant_campaign', 'appointment_appreciation',
  'gamification_level', 'gamification_badge', 'gamification_mission', 'gamification_challenge', 'gamification_season', 'gamification_bonus',
  'team_call_room', 'marketplace_listing', 'header_decoration',
  'meeting_session', 'meeting_consent', 'meeting_settings',
  'meeting_feature_flag', 'meeting_memory', 'meeting_job', 'meeting_file', 'meeting_analytics',
  'meeting_transcript', 'meeting_event_outbox', 'meeting_ai_request_log', 'meeting_ai_metrics',
  'meeting_recording', 'meeting_speaker',
  'meeting_intelligence', 'meeting_crm_interaction',
  'privacy_profile', 'privacy_event', 'meeting_summary',
  'company_ai_content_draft', 'business_workflow', 'business_workflow_run',
  'daily_brief', 'business_memory', 'ai_automation', 'ai_automation_run', 'ai_widget_preference',
  'ai_conversation', 'business_task', 'business_document', 'business_customer', 'business_company',
  'ai_agent_action', 'ai_workflow', 'ai_workflow_run', 'ai_action_setting',
  'business_memory_node', 'business_memory_relation', 'memory_access_policy', 'memory_embedding',
  'knowledge_document', 'knowledge_chunk', 'knowledge_embedding',
  'ai_quality_score', 'ai_feedback', 'ai_usage_analytics', 'business_insight',
  'growth_referral', 'referral_wallet', 'referral_wallet_transaction', 'referral_payout', 'referral_payout_request', 'referral_settings',
]);

const PLATFORM_ACTIONS = new Set([
  'business_type.create', 'business_type.update', 'business_module.update', 'company.update', 'company.update_attempt', 'company.category_transfer_attempt', 'company.category_transfer', 'company.archive_attempt', 'company.archive', 'company.restore_attempt', 'company.restore', 'company.delete',
  'moderation.report.review', 'moderation.report.dismiss', 'moderation.report.review_attempt', 'moderation.report.dismiss_attempt',
  'sales_order.confirm', 'sales_order.ready', 'sales_order.fulfill', 'sales_order.cancel',
  'sales_order.confirm_attempt', 'sales_order.ready_attempt', 'sales_order.fulfill_attempt', 'sales_order.cancel_attempt',
  'subscription.cancel', 'subscription.resume', 'subscription.cancel_attempt', 'subscription.resume_attempt',
  'subscription.grace_grant', 'subscription.grace_grant_attempt', 'subscription.grace_revoke', 'subscription.grace_revoke_attempt',
  'user.access.update',
  'delegation.create_attempt', 'delegation.create', 'delegation.update_attempt', 'delegation.update', 'delegation.revoke_attempt', 'delegation.revoke', 'delegation.setup_link',
  'communication.send_attempt', 'communication.send',
  'banner.create_attempt', 'banner.create', 'banner.update_attempt', 'banner.update', 'banner.delete_attempt', 'banner.delete',
  'header_decoration.create_attempt', 'header_decoration.create', 'header_decoration.update_attempt', 'header_decoration.update', 'header_decoration.delete_attempt', 'header_decoration.delete',
  'rewards.rule.update_attempt', 'rewards.rule.update',
  'rewards.limits.update_attempt', 'rewards.limits.update',
  'rewards.points.adjust_attempt', 'rewards.points.adjust',
  'rewards.transaction.reverse_attempt', 'rewards.transaction.reverse',
  'rewards.suspicious_award', 'rewards.daily_limit_reached',
  'rewards.suspicious_award.update_attempt', 'rewards.suspicious_award.update',
  'rewards.recovery.run_attempt', 'rewards.recovery.run',
  'rewards.points_claim.resolve_attempt', 'rewards.points_claim.resolve', 'rewards.points_claim.reject_attempt', 'rewards.points_claim.reject',
  'referral.approve_attempt', 'referral.approve', 'referral.reject_attempt', 'referral.reject',
  'referral.wallet.adjust_attempt', 'referral.wallet.adjust',
  'referral.payout.create_attempt', 'referral.payout.create', 'referral.payout.paid_attempt', 'referral.payout.paid', 'referral.payout.cancel_attempt', 'referral.payout.cancel',
  'referral.payout.auto_attempt', 'referral.payout.auto',
  'referral.payout_request.approve_attempt', 'referral.payout_request.approve', 'referral.payout_request.reject_attempt', 'referral.payout_request.reject',
  'referral.settings.update_attempt', 'referral.settings.update', 'referral.backfill_attempt', 'referral.backfill',
  'gamification.level.create', 'gamification.level.update', 'gamification.level.delete', 'gamification.level.seed',
  'gamification.badge.create', 'gamification.badge.update', 'gamification.badge.delete', 'gamification.badge.seed',
  'gamification.mission.create', 'gamification.mission.update', 'gamification.mission.delete', 'gamification.mission.seed',
  'gamification.challenge.create', 'gamification.challenge.update', 'gamification.challenge.delete', 'gamification.challenge.seed',
  'gamification.bonus.create', 'gamification.bonus.update', 'gamification.bonus.delete', 'gamification.bonus.seed',
  'gamification.season.create', 'gamification.season.update', 'gamification.season.delete', 'gamification.season.seed',
]);

const AUDIT_FIELDS = new Set([
  'name', 'email', 'phone', 'status', 'tags', 'notes', 'description', 'website', 'location', 'latitude', 'longitude',
  'openingHours', 'deliveryZones', 'designPresetId', 'businessExperience', 'businessTypeId', 'categoryId', 'categoryIds',
  'beautyServiceCategories', 'serviceCategories', 'logo', 'backgroundImage', 'carouselImages', 'galleryImages', 'services', 'setupStatus', 'profileValidatedAt', 'isDraft', 'isVerified',
  'cancellationReason', 'roleKey', 'permissions', 'enabledModules', 'roleId', 'companyIds', 'adminAccessStatus',
  'moduleKeys', 'labels', 'icon', 'active', 'sortOrder',
  'sku', 'barcode', 'category', 'priceMinor', 'currency', 'reorderPoint', 'stockOnHand', 'reason', 'expiresAt',
  'supplierId', 'lines', 'expectedAt', 'unitCostMinor', 'receivedQuantity',
  'invoiceNumber', 'customerId', 'subtotalMinor', 'taxMinor', 'totalMinor', 'paidMinor', 'amountMinor', 'method',
  'actorType', 'channel', 'tableNumber', 'tipRateBps', 'tipMinor', 'paymentMethod', 'paymentStatus', 'reference', 'description', 'status', 'cancelAtPeriodEnd', 'cancelledAt',
  'code', 'title', 'discountPercent', 'minSubtotalMinor', 'maxDiscountMinor', 'maxRedemptions', 'startsAt', 'expiresAt', 'applicableProductIds',
  'subtitle', 'ctaLabel', 'ctaUrl', 'mediaUrl', 'mediaType', 'bg', 'isActive', 'sortOrder', 'displayOptions',
  'imageUrl', 'displayMode', 'fit', 'widthPercent', 'heightPercent', 'offsetXPercent', 'offsetYPercent', 'opacity', 'rotateDeg', 'startAt', 'endAt',
  'gracePeriod',
  'enabled', 'pointsPerMajorUnit', 'maxPointsPerOrder', 'dailyPointsLimitPerUser',
  'points', 'direction', 'availablePoints',
  'suspiciousAwardThreshold', 'suspiciousAwardAlertEnabled', 'recoveredOperations', 'recoveredPoints',
  'pointsCost', 'quantityLimit', 'startsAt', 'expiresAt', 'conditions',
  'audience', 'messageTitle', 'messageBody', 'budgetMinor', 'durationDays', 'response', 'hidden',
  'kind', 'language', 'objectives', 'objectivesSource', 'retentionDays', 'recordingRetentionDays',
  'scheduledAt', 'startedAt', 'endedAt', 'durationSec', 'consentVersion', 'participantKey', 'participantName',
  'suggestionsEnabled', 'coachEnabled', 'automationEnabled', 'providerPolicy',
  'provider', 'model', 'fallbackProvider', 'fallbackModel', 'temperature', 'maxTokens',
  'scope', 'beta', 'featureKey',
  'size', 'mimeType', 'storageProvider', 'fileName', 'duration',
  'meetingType', 'crmStatus', 'taskCount', 'actionCount', 'decisionCount', 'memoryCount',
  'privacyProfileKey', 'aiPrivacyMode', 'allowedAiProviders', 'profileKey', 'reasonCode', 'exportFormat',
  'memoryLevel', 'teamId', 'sensitive', 'dateKey', 'widgets', 'briefDate', 'query', 'intent', 'approvalStatus',
  'automationType', 'scopeType', 'enabled', 'searchMode',
  'actionType', 'approvedBy', 'rollbackAvailable', 'workflowId', 'triggerEvent', 'executionAttempts',
  'postponedUntil', 'consentVerified', 'timeSavedMinutes', 'crmOperation', 'channel', 'status',
  'nodeType', 'memoryTier', 'sensitive', 'contentEncrypted', 'relationType', 'chunkCount', 'sensitivity',
  'confidence', 'verdict', 'rating', 'periodDays', 'overallScore', 'grade', 'feature', 'requests',
  'tokensInput', 'tokensOutput', 'costUsd', 'actionsProposed', 'actionsAccepted', 'errors', 'category',
  'severity', 'recommendation', 'fingerprint', 'riskLevel', 'findings', 'blocked', 'redacted',
  'schedule', 'nextRunAt', 'conditionMet',
  'attachments', 'archivedAt', 'bookingSettings', 'reviewed', 'taskIds', 'firebaseUid', 'userId',
  'customer', 'promotionCode', 'discountMinor', 'loyaltyPointsRedeemed', 'loyaltyDiscountMinor', 'fulfillmentType',
  'deliveryAddress', 'deliveryFeeMinor', 'sourceSalesOrderId', 'confirm', 'cancel', 'confirmedAt', 'dueAt', 'issuedAt',
  'sourceType', 'teamCallRoom', 'reviewNote', 'fixedPoints', 'outcome', 'version', 'executedAt', 'lastError',
  'availableMinor', 'lifetimeEarnedMinor', 'lifetimePaidMinor', 'rewardAmountMinor', 'destination', 'note', 'countryCode',
]);

function buildAuditLogRecord(req, event) {
  if (!event || !AUDIT_ACTIONS.has(event.action) || !AUDIT_ENTITY_TYPES.has(event.entityType)) {
    throw new Error('Événement d’audit invalide.');
  }

  const entityId = String(event.entityId || '').trim();
  const scope = event.scope || 'company';
  if (!['company', 'platform'].includes(scope)) {
    throw new Error('Portée d’audit invalide.');
  }
  if (scope === 'platform' && !PLATFORM_ACTIONS.has(event.action)) {
    throw new Error('Action non autorisée dans le journal plateforme.');
  }
  if (scope === 'company' && !event.companyId) {
    throw new Error('Entreprise requise pour un événement d’audit.');
  }
  if (!entityId || entityId.length > 80) {
    throw new Error('Identifiant de ressource invalide pour le journal d’audit.');
  }

  return {
    ...(event.companyId ? { companyId: event.companyId } : {}),
    scope,
    actorId: event.actorId || null,
    actorType: event.actorType || (event.actorId ? 'user' : 'guest'),
    action: event.action,
    entityType: event.entityType,
    entityId,
    ...(event.assistanceSessionId ? { assistanceSessionId: event.assistanceSessionId } : {}),
    ...(['company.category_transfer_attempt', 'company.category_transfer', 'subscription.grace_grant_attempt', 'subscription.grace_grant', 'rewards.rule.update_attempt', 'rewards.rule.update', 'rewards.limits.update_attempt', 'rewards.limits.update',   'rewards.points.adjust_attempt', 'rewards.points.adjust', 'rewards.transaction.reverse_attempt', 'rewards.transaction.reverse',   'rewards.suspicious_award.update_attempt', 'rewards.suspicious_award.update', 'rewards.recovery.run_attempt', 'rewards.recovery.run', 'rewards.points_claim.resolve_attempt', 'rewards.points_claim.resolve', 'rewards.points_claim.reject_attempt', 'rewards.points_claim.reject'].includes(event.action)
      ? { previousValue: String(event.previousValue || '').slice(0, 80), newValue: String(event.newValue || '').slice(0, 80) }
      : {}),
    ...(scope === 'platform' && event.reason
      ? { reason: String(event.reason).trim().slice(0, 500) }
      : {}),
    ...(event.actionProposalId ? { actionProposalId: event.actionProposalId } : {}),
    changedFields: [...new Set(
      (Array.isArray(event.changedFields) ? event.changedFields : [])
        .map((field) => String(field || '').trim())
        .filter((field) => AUDIT_FIELDS.has(field))
    )],
    ipAddress: String(req?.ip || '').slice(0, 64),
    userAgent: String(req?.get?.('user-agent') || '').slice(0, 256),
  };
}

async function logAuditEvent(req, event) {
  try {
    const record = buildAuditLogRecord(req, event);
    if (event.actionProposalId) {
      await AuditLog.updateOne({ actionProposalId: event.actionProposalId }, { $setOnInsert: record }, { upsert: true });
    } else {
      await AuditLog.create(record);
    }
    return true;
  } catch (error) {
    console.error('Audit log write failed:', error?.message || error);
    return false;
  }
}

module.exports = {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  PLATFORM_ACTIONS,
  buildAuditLogRecord,
  logAuditEvent,
};