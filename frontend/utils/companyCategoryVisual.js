import { getBusinessDesignPreset, recommendBusinessDesignPresetId } from './businessDesignPresets';

const CATEGORY_THEME_BY_ID = {
  '1': 'technology', '21': 'technology', '37': 'technology', '39': 'technology',
  '2': 'food',
  '3': 'beauty', '15': 'commerce',
  '4': 'health', '26': 'health', '34': 'health',
  '5': 'education', '16': 'education',
  '6': 'finance',
  '7': 'property', '14': 'property',
  '8': 'transport', '19': 'transport', '27': 'transport',
  '9': 'hospitality', '29': 'hospitality',
  '10': 'culture', '22': 'culture', '25': 'culture', '28': 'culture', '30': 'culture', '36': 'culture', '38': 'culture', '40': 'culture',
  '11': 'sports',
  '12': 'industry', '31': 'industry', '32': 'industry', '33': 'industry',
  '13': 'nature', '24': 'nature', '35': 'nature',
  '17': 'professional', '18': 'professional', '23': 'professional',
  '20': 'utilities',
};

const CATEGORY_THEMES = {
  technology: { accent: '#146C94', background: '#E7F5FB', shape: '#B9E3F0' },
  food: { accent: '#B94E1B', background: '#FFF1E6', shape: '#F7D0B5' },
  beauty: { accent: '#B83280', background: '#FCEAF4', shape: '#F1BED8' },
  health: { accent: '#23895A', background: '#EAF7EF', shape: '#BCE4CB' },
  education: { accent: '#6543A5', background: '#F2ECFA', shape: '#D5C6ED' },
  finance: { accent: '#946A12', background: '#FFF7DF', shape: '#EFDBA2' },
  property: { accent: '#246B85', background: '#EAF5F7', shape: '#B9DDE4' },
  transport: { accent: '#B53B34', background: '#FFF0EE', shape: '#F2C2BC' },
  hospitality: { accent: '#237A5B', background: '#E9F7EF', shape: '#B8E1CA' },
  culture: { accent: '#7A3E8E', background: '#F8ECFB', shape: '#E3C6EC' },
  sports: { accent: '#087E8B', background: '#E8F7F9', shape: '#B7E2E6' },
  industry: { accent: '#4B5563', background: '#F1F3F5', shape: '#D2D7DE' },
  nature: { accent: '#5B7D20', background: '#F2F7E5', shape: '#D4E3AD' },
  commerce: { accent: '#A83287', background: '#F9EDF7', shape: '#E8C2DF' },
  professional: { accent: '#30394D', background: '#EEF1F5', shape: '#C9D0DA' },
  utilities: { accent: '#B55F0B', background: '#FFF3E5', shape: '#F2D1A8' },
  default: { accent: '#5B4B8A', background: '#F1EEF8', shape: '#D5CDE8' },
};

const EXPERIENCE_VISUAL_LAYOUTS = {
  restaurant: 'soft',
  catalog: 'split',
  booking: 'split',
  portfolio: 'editorial',
  consulting: 'editorial',
  professional: 'soft',
};

export function getCompanyCategoryVisual(categoryId, categories = [], fallbackLabel = 'Business', designPresetId, experienceLayoutId) {
  const id = String(categoryId || '').trim();
  const category = categories.find((item) => String(item?.id) === id);
  const themeKey = CATEGORY_THEME_BY_ID[id] || 'default';
  const categoryVisual = {
    label: category?.label || fallbackLabel,
    icon: category?.icon || '🏢',
    ...CATEGORY_THEMES[themeKey],
  };
  const presetId = designPresetId || recommendBusinessDesignPresetId(id);
  const preset = getBusinessDesignPreset(presetId, categoryVisual);
  return {
    ...categoryVisual,
    accent: preset.accent,
    background: preset.background,
    shape: preset.shape,
    text: preset.text,
    muted: preset.muted,
    layout: EXPERIENCE_VISUAL_LAYOUTS[experienceLayoutId] || preset.layout,
    designPresetLayout: preset.layout,
    designPresetId: presetId,
  };
}