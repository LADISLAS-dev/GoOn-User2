export const BUSINESS_DESIGN_PRESETS = {
  signature: {
    label: { fr: 'Signature GoOn', en: 'GoOn signature' },
    description: { fr: 'La palette adaptée à votre secteur', en: 'A palette matched to your sector' },
    accent: '#5B4B8A',
    background: '#F1EEF8',
    shape: '#D5CDE8',
    text: '#24202D',
    muted: '#5F5969',
    layout: 'soft',
  },
  studio: {
    label: { fr: 'Studio', en: 'Studio' },
    description: { fr: 'Net, précis, contemporain', en: 'Clear, precise, contemporary' },
    accent: '#245B6A',
    background: '#EAF3F4',
    shape: '#C6DDDF',
    text: '#19363C',
    muted: '#527078',
    layout: 'split',
  },
  market: {
    label: { fr: 'Marché', en: 'Market' },
    description: { fr: 'Accueillant et gourmand', en: 'Warm and welcoming' },
    accent: '#9C452F',
    background: '#F8EFE8',
    shape: '#EACDB9',
    text: '#3B2923',
    muted: '#755B50',
    layout: 'soft',
  },
  atelier: {
    label: { fr: 'Atelier', en: 'Atelier' },
    description: { fr: 'Expressif et créatif', en: 'Expressive and creative' },
    accent: '#8A4264',
    background: '#F7ECF2',
    shape: '#E8C7D7',
    text: '#382430',
    muted: '#765D6B',
    layout: 'editorial',
  },
  wellness: {
    label: { fr: 'Essentiel', en: 'Essential' },
    description: { fr: 'Serein et rassurant', en: 'Calm and reassuring' },
    accent: '#25694F',
    background: '#EDF5EF',
    shape: '#C8E0D0',
    text: '#20372C',
    muted: '#567064',
    layout: 'soft',
  },
  editorial: {
    label: { fr: 'Éditorial', en: 'Editorial' },
    description: { fr: 'Structuré et intemporel', en: 'Structured and timeless' },
    accent: '#775E25',
    background: '#F5F2E9',
    shape: '#DFD7BB',
    text: '#27261F',
    muted: '#6D6B60',
    layout: 'editorial',
  },
};

const DESIGN_PRESET_BY_BUSINESS_TYPE = {
  studio: ['1', '6', '16', '17', '18', '21', '37', '39'],
  market: ['2', '8', '9', '15', '19', '27', '29', '30'],
  atelier: ['3', '10', '22', '25', '28', '36', '38', '40'],
  wellness: ['4', '11', '13', '24', '26', '34', '35'],
  editorial: ['5', '7', '12', '14', '20', '23', '31', '32', '33'],
};

export function recommendBusinessDesignPresetId(businessTypeKey) {
  const key = String(businessTypeKey || '').trim();
  return Object.entries(DESIGN_PRESET_BY_BUSINESS_TYPE)
    .find(([, keys]) => keys.includes(key))?.[0] || 'signature';
}

export function getBusinessDesignPreset(presetId, fallbackVisual = {}) {
  const resolvedPresetId = BUSINESS_DESIGN_PRESETS[presetId] ? presetId : 'signature';
  const preset = BUSINESS_DESIGN_PRESETS[resolvedPresetId];
  return {
    ...preset,
    accent: resolvedPresetId === 'signature' ? (fallbackVisual.accent || preset.accent) : preset.accent,
    background: resolvedPresetId === 'signature' ? (fallbackVisual.background || preset.background) : preset.background,
    shape: resolvedPresetId === 'signature' ? (fallbackVisual.shape || preset.shape) : preset.shape,
  };
}

export function getBusinessDesignPresetIds() {
  return Object.keys(BUSINESS_DESIGN_PRESETS);
}