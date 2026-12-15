const AuditLog = require('../models/AuditLog');

const AUDIT_ACTIONS = new Set([
  'customer.create', 'customer.update', 'customer.delete',
  'employee.add', 'employee.update', 'employee.invite', 'employee.accept_invite', 'employee.invite_revoke', 'role.create', 'role.update',
  'module.update', 'appointment.update', 'appointment.delete',
  'team_call.room_create', 'team_call.share',
  'marketplace_listing.create', 'marketplace_listing.update', 'marketplace_listing.archive', 'marketplace_listing.renew',
  'business_type.create', 'business_type.update', 'business_module.update',
  'moderation.report.review', 'moderation.report.dismiss', 'moderation.report.review_attempt', 'moderation.report.dismiss_attempt',
  'user.access.update',
  'company.update', 'company.update_attempt', 'company.category_transfer_attempt', 'company.category_transfer', 'company.archive_attempt', 'company.archive', 'company.restore_attempt', 'company.restore', 'company.delete', 'ai_action_proposal.reject',
  'product.create', 'product.update', 'product.archive', 'inventory.movement',
  'promotion.create', 'promotion.update', 'promotion.archive',
  'supplier.create', 'supplier.update', 'purchase_order.create', 'purchase_order.receive',
  'invoice.create', 'invoice.update', 'invoice.issue', 'invoice.payment',
  'sales_order.create', 'sales_order.confirm', 'sales_order.fulfill', 'sales_order.cancel', 'sales_order.payment', 'payment.refund',
  'sales_order.ready_attempt', 'sales_order.fulfill_attempt', 'sales_order.cancel_attempt', 'sales_order.confirm_attempt',
  'subscription.cancel', 'subscription.resume', 'subscription.cancel_attempt', 'subscription.resume_attempt',
  'subscription.grace_grant', 'subscription.grace_grant_attempt', 'subscription.grace_revoke', 'subscription.grace_revoke_attempt',
  'delegation.create_attempt', 'delegation.create', 'delegation.update_attempt', 'delegation.update', 'delegation.revoke_attempt', 'delegation.revoke',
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
]);

const AUDIT_ENTITY_TYPES = new Set([
  'customer', 'user', 'employee', 'employee_invitation', 'role', 'business_module', 'business_type', 'moderation_report', 'appointment', 'product', 'promotion_coupon', 'inventory_movement', 'supplier', 'purchase_order', 'invoice', 'invoice_payment', 'sales_order', 'sales_order_payment', 'company', 'ai_action_proposal', 'platform_delegation', 'communication_campaign', 'banner', 'rewards_rule',
  'loyalty_reward_offer', 'loyalty_reward_redemption', 'rewards_account', 'rewards_transaction', 'rewards_recovery', 'rewards_point_claim',
  'merchant_campaign', 'appointment_appreciation',
  'gamification_level', 'gamification_badge', 'gamification_mission', 'gamification_challenge', 'gamification_season', 'gamification_bonus',
  'team_call_room', 'marketplace_listing', 'header_decoration',
]);

const PLATFORM_ACTIONS = new Set([
  'business_type.create', 'business_type.update', 'business_module.update', 'company.update', 'company.update_attempt', 'company.category_transfer_attempt', 'company.category_transfer', 'company.archive_attempt', 'company.archive', 'company.restore_attempt', 'company.restore', 'company.delete',
  'moderation.report.review', 'moderation.report.dismiss', 'moderation.report.review_attempt', 'moderation.report.dismiss_attempt',
  'sales_order.confirm', 'sales_order.ready', 'sales_order.fulfill', 'sales_order.cancel',
  'sales_order.confirm_attempt', 'sales_order.ready_attempt', 'sales_order.fulfill_attempt', 'sales_order.cancel_attempt',
  'subscription.cancel', 'subscription.resume', 'subscription.cancel_attempt', 'subscription.resume_attempt',
  'subscription.grace_grant', 'subscription.grace_grant_attempt', 'subscription.grace_revoke', 'subscription.grace_revoke_attempt',
  'user.access.update',
  'delegation.create_attempt', 'delegation.create', 'delegation.update_attempt', 'delegation.update', 'delegation.revoke_attempt', 'delegation.revoke',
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