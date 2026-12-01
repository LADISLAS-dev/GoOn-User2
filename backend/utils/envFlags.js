function parseBooleanFlag(value, fallback = false) {
  if (value == null) return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(normalized)) return false;
  return fallback;
}

function isEventEngineEnabled() {
  const defaultInProduction = String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
  return parseBooleanFlag(process.env.GOON_EVENT_ENGINE_ENABLED, defaultInProduction);
}

module.exports = {
  parseBooleanFlag,
  isEventEngineEnabled,
};