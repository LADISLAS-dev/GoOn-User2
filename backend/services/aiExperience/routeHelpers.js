function parseTimezoneOffsetMinutes(value) {
  if (value === undefined || value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(840, Math.max(-840, Math.round(number)));
}

function parseLevels(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(',');
  return [...new Set(list.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean))];
}

module.exports = {
  parseLevels,
  parseTimezoneOffsetMinutes,
};
