const BUSINESS_LAYOUT_IDS = Object.freeze([
  'restaurant',
  'catalog',
  'booking',
  'portfolio',
  'consulting',
  'professional',
]);

const BUSINESS_SECTION_KEYS = Object.freeze([
  'intro',
  'services',
  'menu',
  'products',
  'booking',
  'gallery',
  'testimonials',
  'location',
  'contact',
]);

const LAYOUT_BY_CATEGORY = {
  restaurant: ['2'],
  catalog: ['12', '13', '15', '19', '25', '36'],
  portfolio: ['10', '22', '28', '30', '38', '40'],
  booking: ['3', '4', '8', '9', '11', '26', '27', '29', '31', '32', '33', '34', '35'],
  consulting: ['1', '5', '6', '16', '17', '18', '20', '21', '23', '24', '37', '39'],
  professional: ['7', '14'],
};

const DEFAULT_SECTIONS = {
  restaurant: ['intro', 'menu', 'booking', 'gallery', 'testimonials', 'location', 'contact'],
  catalog: ['intro', 'products', 'services', 'gallery', 'location', 'contact'],
  portfolio: ['intro', 'gallery', 'services', 'testimonials', 'contact'],
  booking: ['intro', 'services', 'booking', 'gallery', 'testimonials', 'location', 'contact'],
  consulting: ['intro', 'services', 'testimonials', 'contact'],
  professional: ['intro', 'services', 'gallery', 'location', 'contact'],
};

const SECTION_LABELS = {
  intro: { fr: 'Présentation', en: 'Introduction' },
  services: { fr: 'Services', en: 'Services' },
  menu: { fr: 'Menu', en: 'Menu' },
  products: { fr: 'Catalogue', en: 'Catalog' },
  booking: { fr: 'Réservation', en: 'Booking' },
  gallery: { fr: 'Galerie', en: 'Gallery' },
  testimonials: { fr: 'Avis clients', en: 'Customer reviews' },
  location: { fr: 'Localisation', en: 'Location' },
  contact: { fr: 'Contact', en: 'Contact' },
};

function recommendedBusinessLayout(categoryId) {
  const key = String(categoryId || '').trim();
  return Object.entries(LAYOUT_BY_CATEGORY)
    .find(([, categoryIds]) => categoryIds.includes(key))?.[0] || 'professional';
}

function normalizeBusinessExperience(raw, categoryId, language = 'fr', source = 'ai') {
  const recommendedLayout = recommendedBusinessLayout(categoryId);
  const requestedLayout = String(raw?.layoutId || '').trim().toLowerCase();
  const layoutId = BUSINESS_LAYOUT_IDS.includes(requestedLayout) ? requestedLayout : recommendedLayout;
  const allowedSections = new Set(DEFAULT_SECTIONS[layoutId] || DEFAULT_SECTIONS.professional);
  const locale = language === 'fr' ? 'fr' : 'en';
  const requestedSections = Array.isArray(raw?.sections) ? raw.sections : [];
  const seen = new Set();
  const sections = requestedSections
    .slice(0, 10)
    .map((section) => {
      const key = String(section?.key || '').trim().toLowerCase();
      if (!BUSINESS_SECTION_KEYS.includes(key) || !allowedSections.has(key) || seen.has(key)) return null;
      seen.add(key);
      const requestedTitle = String(section?.title || '')
        .replace(/<[^>]*>/g, '')
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, 48);
      return {
        key,
        title: requestedTitle || SECTION_LABELS[key][locale],
      };
    })
    .filter(Boolean);

  const defaultKeys = DEFAULT_SECTIONS[layoutId] || DEFAULT_SECTIONS.professional;
  const normalizedSections = sections.length
    ? sections
    : defaultKeys.map((key) => ({ key, title: SECTION_LABELS[key][locale] }));
  const withoutIntro = normalizedSections.filter((section) => section.key !== 'intro');
  const intro = normalizedSections.find((section) => section.key === 'intro') || {
    key: 'intro',
    title: SECTION_LABELS.intro[locale],
  };
  const boundedSections = [intro, ...withoutIntro].slice(0, 8);

  return {
    version: 1,
    layoutId,
    source: source === 'ai' ? 'ai' : 'template',
    sections: boundedSections,
  };
}

function buildDefaultBusinessExperience(categoryId, language = 'fr') {
  return normalizeBusinessExperience({}, categoryId, language, 'template');
}

module.exports = {
  BUSINESS_LAYOUT_IDS,
  BUSINESS_SECTION_KEYS,
  buildDefaultBusinessExperience,
  normalizeBusinessExperience,
  recommendedBusinessLayout,
};