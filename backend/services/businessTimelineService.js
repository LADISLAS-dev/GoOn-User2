const TIMELINE_EVENT_TYPES = new Set([
  'BUSINESS_CREATED',
  'BUSINESS_EVENT_CREATED',
  'BUSINESS_EVENT_CANCELLED',
  'BUSINESS_LOCATION_CHANGED',
  'BUSINESS_HOURS_CHANGED',
  'BUSINESS_MEDIA_UPDATED',
  'DELIVERY_ENABLED',
  'PRODUCT_CREATED',
  'PRODUCT_RESTOCKED',
  'REVIEW_RESPONDED',
  'SERVICE_CREATED',
  'PROMOTION_CREATED',
  'ORDER_CREATED',
  'ORDER_COMPLETED',
  'APPOINTMENT_CREATED',
  'MESSAGE_RECEIVED',
  'REVIEW_CREATED',
  'USER_FOLLOWED_BUSINESS',
  'USER_UNFOLLOWED_BUSINESS',
  'USER_VISITED_BUSINESS',
]);

function buildBusinessTimelineEntry(event) {
  const eventType = String(event?.eventType || '').toUpperCase();
  if (!TIMELINE_EVENT_TYPES.has(eventType)) return null;
  const metadata = event.metadata || {};
  const entry = {
    _id: event._id,
    eventId: event.eventId,
    eventType,
    occurredAt: event.occurredAt || event.createdAt,
    actorName: event.userId?.name || null,
    details: {},
  };

  switch (eventType) {
    case 'BUSINESS_CREATED':
      entry.details.name = String(metadata.name || '').slice(0, 120);
      break;
    case 'BUSINESS_EVENT_CREATED':
      entry.details.title = String(metadata.title || '').slice(0, 120);
      entry.details.startsAt = metadata.startsAt || null;
      break;
    case 'BUSINESS_EVENT_CANCELLED':
      entry.details.title = String(metadata.title || '').slice(0, 120);
      break;
    case 'BUSINESS_LOCATION_CHANGED':
      entry.details.location = String(metadata.location || '').slice(0, 300);
      break;
    case 'BUSINESS_HOURS_CHANGED':
      entry.details.openingHours = String(metadata.openingHours || '').slice(0, 180);
      break;
    case 'BUSINESS_MEDIA_UPDATED':
      entry.details.photoCount = (Number(metadata.carouselCount) || 0) + (Number(metadata.galleryCount) || 0);
      break;
    case 'DELIVERY_ENABLED':
      entry.details.deliveryZoneCount = Number(metadata.deliveryZoneCount) || 0;
      break;
    case 'PRODUCT_CREATED':
      entry.details.name = String(metadata.name || '').slice(0, 120);
      entry.details.category = String(metadata.category || '').slice(0, 80);
      break;
    case 'PRODUCT_RESTOCKED':
      entry.details.name = String(metadata.productName || '').slice(0, 120);
      break;
    case 'SERVICE_CREATED':
      entry.details.name = String(metadata.name || '').slice(0, 120);
      entry.details.category = String(metadata.category || '').slice(0, 80);
      break;
    case 'PROMOTION_CREATED':
      entry.details.title = String(metadata.title || '').slice(0, 100);
      entry.details.discountPercent = Number(metadata.discountPercent) || 0;
      break;
    case 'ORDER_CREATED':
    case 'ORDER_COMPLETED':
      entry.details.orderNumber = String(metadata.orderNumber || '').slice(0, 40);
      entry.details.channel = String(metadata.channel || '').slice(0, 40);
      break;
    case 'APPOINTMENT_CREATED':
      entry.details.serviceCount = Number(metadata.serviceCount) || 0;
      break;
    case 'REVIEW_CREATED':
      entry.details.rating = Number.isInteger(metadata.rating) ? metadata.rating : null;
      entry.details.liked = Boolean(metadata.liked);
      break;
    case 'REVIEW_RESPONDED':
      entry.details.replyAdded = true;
      break;
    case 'MESSAGE_RECEIVED':
    case 'USER_FOLLOWED_BUSINESS':
    case 'USER_UNFOLLOWED_BUSINESS':
    case 'USER_VISITED_BUSINESS':
    default:
      break;
  }

  return entry;
}

module.exports = { buildBusinessTimelineEntry };
