const PRIORITIES = new Set(['low', 'normal', 'high', 'critical']);
const definitions = new Map();

const initialDefinitions = [
  ['BUSINESS_CREATED', { requiresBusiness: true, defaultPriority: 'high' }],
  ['BUSINESS_EVENT_CREATED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['BUSINESS_EVENT_CANCELLED', { requiresBusiness: true, defaultPriority: 'high' }],
  ['BUSINESS_EVENT_VIEWED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['BUSINESS_EVENT_ATTENDED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['BUSINESS_EVENT_ATTENDANCE_CANCELLED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['BUSINESS_LOCATION_CHANGED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['BUSINESS_HOURS_CHANGED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['BUSINESS_MEDIA_UPDATED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['DELIVERY_ENABLED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['PRODUCT_CREATED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['PRODUCT_VIEWED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['PRODUCT_RESTOCKED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['SERVICE_CREATED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['SERVICE_VIEWED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['PROMOTION_CREATED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['ORDER_CREATED', { requiresBusiness: true, defaultPriority: 'high' }],
  ['ORDER_COMPLETED', { requiresBusiness: true, defaultPriority: 'high' }],
  ['ORDER_CANCELLED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['APPOINTMENT_CREATED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'high' }],
  ['APPOINTMENT_CANCELLED', { requiresBusiness: true, defaultPriority: 'normal' }],
  ['REVIEW_CREATED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'normal' }],
  ['REVIEW_RESPONDED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'normal' }],
  ['MESSAGE_RECEIVED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'high' }],
  ['USER_FOLLOWED_BUSINESS', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['USER_UNFOLLOWED_BUSINESS', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['USER_MUTED_BUSINESS', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['USER_UNMUTED_BUSINESS', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['USER_HID_BUSINESS', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['USER_UNHID_BUSINESS', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['PRODUCT_FAVORITED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['PRODUCT_UNFAVORITED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['USER_VISITED_BUSINESS', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['BUSINESS_NOTIFICATION_DISMISSED', { requiresBusiness: true, requiresUser: true, defaultPriority: 'low' }],
  ['CATEGORY_SEARCHED', { requiresUser: true, defaultPriority: 'low' }],
];

for (const [eventType, options] of initialDefinitions) {
  definitions.set(eventType, Object.freeze({ eventType, schemaVersion: 1, ...options }));
}

function registerEventType(definition) {
  const eventType = String(definition?.eventType || '').trim().toUpperCase();
  const schemaVersion = Number(definition?.schemaVersion || 1);
  if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(eventType)) throw new Error('Invalid business event type');
  if (!Number.isSafeInteger(schemaVersion) || schemaVersion < 1) throw new Error('Invalid business event schema version');
  if (!PRIORITIES.has(definition?.defaultPriority || 'normal')) throw new Error('Invalid business event priority');
  if (definitions.has(eventType)) throw new Error(`Business event type already registered: ${eventType}`);

  const registered = Object.freeze({
    eventType,
    schemaVersion,
    defaultPriority: definition.defaultPriority || 'normal',
    requiresBusiness: Boolean(definition.requiresBusiness),
    requiresUser: Boolean(definition.requiresUser),
  });
  definitions.set(eventType, registered);
  return registered;
}

function getEventTypeDefinition(eventType) {
  return definitions.get(String(eventType || '').trim().toUpperCase()) || null;
}

function validateMetadata(metadata = {}) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new Error('Business event metadata must be a plain object');
  }

  let serialized;
  try {
    serialized = JSON.stringify(metadata);
  } catch (_) {
    throw new Error('Business event metadata must be JSON serializable');
  }
  if (!serialized || Buffer.byteLength(serialized, 'utf8') > 16 * 1024) {
    throw new Error('Business event metadata exceeds the 16 KB limit');
  }

  const visit = (value) => {
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.')) throw new Error('Business event metadata contains an unsafe key');
      visit(value[key]);
    }
  };
  visit(metadata);
  return JSON.parse(serialized);
}

function normalizeBusinessEvent(input, { eventId, now = new Date() } = {}) {
  const type = String(input?.eventType || '').trim().toUpperCase();
  const definition = getEventTypeDefinition(type);
  if (!definition) throw new Error(`Unknown business event type: ${type || '(empty)'}`);

  const schemaVersion = Number(input?.schemaVersion || definition.schemaVersion);
  if (schemaVersion !== definition.schemaVersion) throw new Error(`Unsupported ${type} schema version: ${schemaVersion}`);

  const businessId = input?.businessId == null ? null : String(input.businessId).trim();
  const userId = input?.userId == null ? null : String(input.userId).trim();
  if (definition.requiresBusiness && !businessId) throw new Error(`${type} requires businessId`);
  if (definition.requiresUser && !userId) throw new Error(`${type} requires userId`);

  const priority = input?.priority || definition.defaultPriority;
  if (!PRIORITIES.has(priority)) throw new Error(`Invalid business event priority: ${priority}`);

  const normalizedEventId = String(input?.eventId || eventId || '').trim();
  if (!normalizedEventId || normalizedEventId.length > 128) throw new Error('Business event eventId is required and must be at most 128 characters');

  const occurredAt = input?.occurredAt == null ? now : new Date(input.occurredAt);
  if (Number.isNaN(occurredAt.getTime())) throw new Error('Business event occurredAt is invalid');

  return {
    eventId: normalizedEventId,
    eventType: type,
    schemaVersion,
    occurredAt,
    businessId,
    userId,
    metadata: validateMetadata(input?.metadata || {}),
    priority,
    correlationId: input?.correlationId ? String(input.correlationId).slice(0, 128) : null,
    source: input?.source ? String(input.source).slice(0, 80) : null,
  };
}

module.exports = {
  EVENT_PRIORITIES: [...PRIORITIES],
  getEventTypeDefinition,
  normalizeBusinessEvent,
  registerEventType,
  validateMetadata,
};