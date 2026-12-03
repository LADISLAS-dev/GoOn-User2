const AuditLog = require('../models/AuditLog');

const AUDIT_ACTIONS = new Set([
  'customer.create', 'customer.update', 'customer.delete',
  'employee.add', 'employee.update', 'employee.invite', 'employee.accept_invite', 'employee.invite_revoke', 'role.create', 'role.update',
  'module.update', 'appointment.update', 'appointment.delete',
  'business_type.create', 'business_type.update', 'business_module.update',
  'moderation.report.review', 'moderation.report.dismiss', 'moderation.report.review_attempt', 'moderation.report.dismiss_attempt',
  'user.access.update',
  'company.update', 'company.update_attempt', 'company.category_transfer_attempt', 'company.category_transfer', 'company.archive_attempt', 'company.archive', 'company.restore_attempt', 'company.restore', 'company.delete', 'ai_action_proposal.reject',
  'product.create', 'product.update', 'product.archive', 'inventory.movement',
  'promotion.create', 'promotion.update', 'promotion.archive',
  'supplier.create', 'supplier.update', 'purchase_order.create', 'purchase_order.receive',
  'invoice.create', 'invoice.update', 'invoice.issue', 'invoice.payment',
  'sales_order.create', 'sales_order.confirm', 'sales_order.fulfill', 'sales_order.cancel', 'sales_order.payment',
  'sales_order.ready_attempt', 'sales_order.fulfill_attempt', 'sales_order.cancel_attempt', 'sales_order.confirm_attempt',
  'subscription.cancel', 'subscription.resume', 'subscription.cancel_attempt', 'subscription.resume_attempt',
  'subscription.grace_grant', 'subscription.grace_grant_attempt', 'subscription.grace_revoke', 'subscription.grace_revoke_attempt',
  'delegation.create', 'delegation.update', 'delegation.revoke',
  'communication.send_attempt', 'communication.send',
  'banner.create_attempt', 'banner.create', 'banner.update_attempt', 'banner.update', 'banner.delete_attempt', 'banner.delete',
]);

const AUDIT_ENTITY_TYPES = new Set([
  'customer', 'user', 'employee', 'employee_invitation', 'role', 'business_module', 'business_type', 'moderation_report', 'appointment', 'product', 'promotion_coupon', 'inventory_movement', 'supplier', 'purchase_order', 'invoice', 'invoice_payment', 'sales_order', 'sales_order_payment', 'company', 'ai_action_proposal', 'platform_delegation', 'communication_campaign', 'banner',
]);

const PLATFORM_ACTIONS = new Set([
  'business_type.create', 'business_type.update', 'business_module.update', 'company.update', 'company.update_attempt', 'company.category_transfer_attempt', 'company.category_transfer', 'company.archive_attempt', 'company.archive', 'company.restore_attempt', 'company.restore', 'company.delete',
  'moderation.report.review', 'moderation.report.dismiss', 'moderation.report.review_attempt', 'moderation.report.dismiss_attempt',
  'sales_order.confirm', 'sales_order.ready', 'sales_order.fulfill', 'sales_order.cancel',
  'sales_order.confirm_attempt', 'sales_order.ready_attempt', 'sales_order.fulfill_attempt', 'sales_order.cancel_attempt',
  'subscription.cancel', 'subscription.resume', 'subscription.cancel_attempt', 'subscription.resume_attempt',
  'subscription.grace_grant', 'subscription.grace_grant_attempt', 'subscription.grace_revoke', 'subscription.grace_revoke_attempt',
  'user.access.update',
  'delegation.create', 'delegation.update', 'delegation.revoke',
  'communication.send_attempt', 'communication.send',
  'banner.create_attempt', 'banner.create', 'banner.update_attempt', 'banner.update', 'banner.delete_attempt', 'banner.delete',
]);

const AUDIT_FIELDS = new Set([
  'name', 'email', 'phone', 'status', 'tags', 'notes', 'description', 'website', 'location', 'latitude', 'longitude',
  'openingHours', 'deliveryZones', 'designPresetId', 'businessExperience', 'businessTypeId', 'categoryId', 'categoryIds',
  'beautyServiceCategories', 'serviceCategories', 'logo', 'backgroundImage', 'carouselImages', 'galleryImages', 'services', 'setupStatus', 'profileValidatedAt', 'isDraft', 'isVerified',
  'cancellationReason', 'roleKey', 'permissions', 'enabledModules', 'roleId', 'companyIds',
  'moduleKeys', 'labels', 'icon', 'active', 'sortOrder',
  'sku', 'barcode', 'category', 'priceMinor', 'currency', 'reorderPoint', 'stockOnHand', 'reason',
  'supplierId', 'lines', 'expectedAt', 'unitCostMinor', 'receivedQuantity',
  'invoiceNumber', 'customerId', 'subtotalMinor', 'taxMinor', 'totalMinor', 'paidMinor', 'amountMinor', 'method',
  'actorType', 'channel', 'tableNumber', 'tipRateBps', 'tipMinor', 'paymentMethod', 'paymentStatus', 'reference', 'description', 'status', 'cancelAtPeriodEnd', 'cancelledAt',
  'code', 'title', 'discountPercent', 'minSubtotalMinor', 'maxDiscountMinor', 'maxRedemptions', 'startsAt', 'expiresAt', 'applicableProductIds',
  'subtitle', 'ctaLabel', 'ctaUrl', 'mediaUrl', 'mediaType', 'bg', 'isActive', 'sortOrder', 'displayOptions',
  'gracePeriod',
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
    ...(['company.category_transfer_attempt', 'company.category_transfer', 'subscription.grace_grant_attempt', 'subscription.grace_grant'].includes(event.action)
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