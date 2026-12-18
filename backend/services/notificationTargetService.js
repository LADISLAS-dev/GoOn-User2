const NOTIFICATION_TARGET_TYPES = new Set([
  'BUSINESS', 'BUSINESS_EVENT', 'PRODUCT', 'PROMOTION', 'APPOINTMENT', 'ORDER', 'CONVERSATION', 'DISCOVERY', 'SUPPORT',
]);
const NOTIFICATION_METADATA_FIELDS = new Set([
  'businessName', 'productName', 'promotionTitle', 'expiresAt', 'conditions',
  'categoryLabel', 'distanceMeters', 'reasonCode', 'eventType', 'publicEventId', 'eventTitle', 'eventVenue', 'eventStartsAt', 'eventEndsAt', 'productCount',
  'businessCount', 'orderNumber', 'listingId', 'supportTicketId', 'requesterType',
  'mediaUrl', 'mediaType', 'campaignId',
  // Team video call: room link and label for the notification card.
  'meetingUrl', 'roomCode', 'roomLabel', 'callType', 'callSessionId',
  // Personal agenda reminders open the client's personal agenda.
  'personalAppointmentId', 'videoLink',
  // Personal AI assistant notifications open the assistant screen section.
  'personalAssistantId', 'personalBriefId', 'personalSuggestionId', 'personalSection',
  // Meeting-start prompt: ask the owner to record the meeting in one tap.
  'personalMeetingRecordingPrompt', 'autoStartRecording', 'appointmentTitle', 'appointmentStartAt',
  // GoOn Rewards centre: category, kind and linked ids.
  'category', 'kind', 'claimId', 'redemptionId', 'offerId', 'sourceType', 'sourceId', 'points', 'status',
]);

function normalizeId(value) {
  const id = String(value?._id || value?.id || value || '').trim();
  return id.length > 0 && id.length <= 128 ? id : '';
}

function buildDeepLink(targetType, targetId, businessId) {
  const id = encodeURIComponent(targetId || '');
  const business = businessId ? `?businessId=${encodeURIComponent(businessId)}` : '';
  switch (targetType) {
    case 'BUSINESS': return `goon://business/${id}`;
    case 'BUSINESS_EVENT': return `goon://event/${id}${business}`;
    case 'PRODUCT': return `goon://product/${id}${business}`;
    case 'PROMOTION': return `goon://promotion/${id}${business}`;
    case 'APPOINTMENT': return `goon://appointment/${id}`;
    case 'ORDER': return `goon://order/${id}`;
    case 'CONVERSATION': return `goon://conversation/${id}${business}`;
    case 'DISCOVERY': return 'goon://businesses';
    case 'SUPPORT': return `goon://support/${id}`;
    default: return '';
  }
}

function resolveNotificationTarget({ notification = {}, data = {} } = {}) {
  const type = String(data.type || notification.type || '').trim().toLowerCase();
  const businessId = normalizeId(data.businessId || data.companyId || notification.businessId || notification.companyId);
  let targetType = String(data.targetType || notification.targetType || '').trim().toUpperCase();
  let targetId = normalizeId(data.targetId || notification.targetId);

  const promotionEventType = String(data.eventType || data.metadata?.eventType || '').toUpperCase();
  const promotionId = normalizeId(data.promotionId || data.metadata?.promotionId);
  if (promotionEventType === 'PROMOTION_CREATED' && promotionId && businessId) {
    targetType = 'PROMOTION';
    targetId = promotionId;
  }

  if (!NOTIFICATION_TARGET_TYPES.has(targetType)) {
    targetType = '';
    targetId = '';
    if (type === 'business_created') {
      const businessIds = Array.isArray(data.businessIds) ? data.businessIds.map(normalizeId).filter(Boolean) : [];
      const singleBusinessId = businessId || (businessIds.length === 1 ? businessIds[0] : '');
      targetType = singleBusinessId ? 'BUSINESS' : 'DISCOVERY';
      targetId = singleBusinessId;
    } else if (type === 'business_update' && ['BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED'].includes(String(data.eventType || data.metadata?.eventType || '').toUpperCase()) && normalizeId(data.publicEventId) && businessId) {
      targetType = 'BUSINESS_EVENT';
      targetId = normalizeId(data.publicEventId);
    } else if (type === 'product_created' && normalizeId(data.productId) && businessId) {
      targetType = 'PRODUCT';
      targetId = normalizeId(data.productId);
    } else if (['appointment', 'appointment_update'].includes(type) && normalizeId(data.appointmentId)) {
      targetType = 'APPOINTMENT';
      targetId = normalizeId(data.appointmentId);
    } else if (['order', 'sales_order'].includes(type) && normalizeId(data.orderId)) {
      targetType = 'ORDER';
      targetId = normalizeId(data.orderId);
    } else if (type === 'message') {
      targetType = 'CONVERSATION';
      targetId = normalizeId(data.conversationId || data.senderId);
    } else if (businessId && [
      'product_created', 'business_nearby', 'business_update', 'business_location_changed',
      'business_hours_changed', 'business_event_created', 'promotion_created', 'service_created',
      'product_restocked', 'review_responded', 'delivery_enabled', 'business_media_updated',
    ].includes(type)) {
      targetType = data.promotionId ? 'PROMOTION' : 'BUSINESS';
      targetId = data.promotionId ? normalizeId(data.promotionId) : businessId;
    }
  }

  if (targetType === 'BUSINESS' && !targetId) targetId = businessId;
  if (targetType === 'DISCOVERY') targetId = '';
  if (!targetType || (targetType !== 'DISCOVERY' && !targetId)) return businessId ? { businessId } : {};
  const resolvedBusinessId = businessId || (targetType === 'BUSINESS' ? targetId : '');

  return {
    ...(resolvedBusinessId ? { businessId: resolvedBusinessId } : {}),
    targetType,
    ...(targetId ? { targetId } : {}),
    deepLink: buildDeepLink(targetType, targetId, resolvedBusinessId),
  };
}

function normalizeNotificationImageUrl(value) {
  const imageUrl = String(value || '').trim();
  if (!imageUrl || imageUrl.length > 2048) return '';
  if (/^\/uploads\/[a-zA-Z0-9._/-]+$/.test(imageUrl) && !imageUrl.includes('..')) return imageUrl;
  try {
    const url = new URL(imageUrl);
    return ['http:', 'https:'].includes(url.protocol) ? imageUrl : '';
  } catch (_) {
    return '';
  }
}

function normalizeNotificationMetadata(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const metadata = {};
  for (const [key, rawValue] of Object.entries(value)) {
    if (!NOTIFICATION_METADATA_FIELDS.has(key)) continue;
    if (key === 'mediaUrl') {
      const url = normalizeNotificationImageUrl(rawValue);
      if (url) metadata[key] = url;
    } else if (key === 'mediaType') {
      const mediaType = String(rawValue || '').trim().toLowerCase();
      if (['image', 'video'].includes(mediaType)) metadata[key] = mediaType;
    } else if (typeof rawValue === 'string') metadata[key] = rawValue.trim().slice(0, 300);
    else if (typeof rawValue === 'number' && Number.isFinite(rawValue)) metadata[key] = rawValue;
    else if (typeof rawValue === 'boolean') metadata[key] = rawValue;
  }
  return metadata;
}

module.exports = {
  NOTIFICATION_TARGET_TYPES,
  buildDeepLink,
  normalizeNotificationImageUrl,
  normalizeNotificationMetadata,
  resolveNotificationTarget,
};