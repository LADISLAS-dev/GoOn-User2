const BUSINESS_DESIGN_PRESET_IDS = Object.freeze([
  'signature',
  'studio',
  'market',
  'atelier',
  'wellness',
  'editorial',
]);

const DESIGN_PRESET_BY_BUSINESS_TYPE = Object.freeze({
  studio: new Set(['1', '6', '16', '17', '18', '21', '37', '39']),
  market: new Set(['2', '8', '9', '15', '19', '27', '29', '30']),
  atelier: new Set(['3', '10', '22', '25', '28', '36', '38', '40']),
  wellness: new Set(['4', '11', '13', '24', '26', '34', '35']),
  editorial: new Set(['5', '7', '12', '14', '20', '23', '31', '32', '33']),
});

function normalizeBusinessDesignPresetId(value, fallback = 'signature') {
  const presetId = String(value || '').trim().toLowerCase();
  return BUSINESS_DESIGN_PRESET_IDS.includes(presetId) ? presetId : fallback;
}

function recommendBusinessDesignPresetId(businessTypeKey) {
  const key = String(businessTypeKey || '').trim();
  const entry = Object.entries(DESIGN_PRESET_BY_BUSINESS_TYPE)
    .find(([, businessTypes]) => businessTypes.has(key));
  return entry?.[0] || 'signature';
}

module.exports = {
  BUSINESS_DESIGN_PRESET_IDS,
  normalizeBusinessDesignPresetId,
  recommendBusinessDesignPresetId,
};