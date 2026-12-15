const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      index: true,
    },
    scope: { type: String, enum: ['company', 'platform'], default: 'company', index: true },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    actorType: { type: String, enum: ['user', 'guest', 'system'], default: 'user' },
    action: {
      type: String,
      enum: [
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
        'loyalty.reward_offer.create_attempt', 'loyalty.reward_offer.create', 'loyalty.reward_offer.update_attempt', 'loyalty.reward_offer.update', 'loyalty.reward_offer.archive_attempt', 'loyalty.reward_offer.archive', 'loyalty.reward_redemption.confirm',
      ],
      required: true,
      index: true,
    },
    entityType: {
      type: String,
      enum: ['customer', 'user', 'employee', 'employee_invitation', 'role', 'business_module', 'business_type', 'moderation_report', 'appointment', 'product', 'promotion_coupon', 'inventory_movement', 'supplier', 'purchase_order', 'invoice', 'invoice_payment', 'sales_order', 'sales_order_payment', 'company', 'ai_action_proposal', 'platform_delegation', 'communication_campaign', 'banner', 'rewards_rule', 'loyalty_reward_offer', 'loyalty_reward_redemption', 'team_call_room', 'marketplace_listing', 'header_decoration'],
      required: true,
    },
    entityId: { type: String, required: true, maxlength: 80 },
    reason: { type: String, default: '', trim: true, maxlength: 500 },
    previousValue: { type: String, default: '', maxlength: 80 },
    newValue: { type: String, default: '', maxlength: 80 },
    assistanceSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminAssistanceSession', default: null },
    actionProposalId: { type: mongoose.Schema.Types.ObjectId, ref: 'AIActionProposal', default: null },
    changedFields: { type: [{ type: String, maxlength: 40 }], default: [] },
    ipAddress: { type: String, default: '', maxlength: 64 },
    userAgent: { type: String, default: '', maxlength: 256 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ companyId: 1, createdAt: -1 });
auditLogSchema.index({ companyId: 1, entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1, _id: -1 });
auditLogSchema.index({ actionProposalId: 1 }, { unique: true, partialFilterExpression: { actionProposalId: { $type: 'objectId' } } });

module.exports = mongoose.model('AuditLog', auditLogSchema);