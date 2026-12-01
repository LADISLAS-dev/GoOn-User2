export const BUSINESS_EXPERIENCE_LAYOUTS = {
  restaurant: {
    icon: '🍽️',
    label: { fr: 'Restaurant', en: 'Restaurant' },
    summary: { fr: 'Menu et réservation en premier', en: 'Menu and booking first' },
    sections: ['intro', 'menu', 'booking', 'gallery', 'testimonials', 'location', 'contact'],
  },
  catalog: {
    icon: '▦',
    label: { fr: 'Catalogue', en: 'Catalog' },
    summary: { fr: 'Produits et catalogue', en: 'Products and catalog' },
    sections: ['intro', 'products', 'services', 'gallery', 'location', 'contact'],
  },
  booking: {
    icon: '◷',
    label: { fr: 'Réservation', en: 'Booking' },
    summary: { fr: 'Services et prise de rendez-vous', en: 'Services and appointments' },
    sections: ['intro', 'services', 'booking', 'gallery', 'testimonials', 'location', 'contact'],
  },
  portfolio: {
    icon: '▧',
    label: { fr: 'Portfolio', en: 'Portfolio' },
    summary: { fr: 'Images et réalisations en premier', en: 'Work and images first' },
    sections: ['intro', 'gallery', 'services', 'testimonials', 'contact'],
  },
  consulting: {
    icon: '◫',
    label: { fr: 'Conseil', en: 'Consulting' },
    summary: { fr: 'Expertise, services et FAQ', en: 'Expertise, services, and FAQ' },
    sections: ['intro', 'services', 'testimonials', 'contact'],
  },
  professional: {
    icon: '▤',
    label: { fr: 'Professionnel', en: 'Professional' },
    summary: { fr: 'Présentation équilibrée', en: 'Balanced company profile' },
    sections: ['intro', 'services', 'gallery', 'location', 'contact'],
  },
};

export const BUSINESS_EXPERIENCE_SECTION_LABELS = {
  intro: { fr: 'Présentation', en: 'Introduction' },
  services: { fr: 'Services', en: 'Services' },
  menu: { fr: 'Menu', en: 'Menu' },
  products: { fr: 'Catalogue produits', en: 'Product catalog' },
  booking: { fr: 'Réservation', en: 'Booking' },
  gallery: { fr: 'Galerie', en: 'Gallery' },
  testimonials: { fr: 'Avis clients', en: 'Customer reviews' },
  location: { fr: 'Localisation', en: 'Location' },
  contact: { fr: 'Contact', en: 'Contact' },
};

const LAYOUT_BY_CATEGORY = {
  restaurant: ['2'],
  catalog: ['12', '13', '15', '19', '25', '36'],
  portfolio: ['10', '22', '28', '30', '38', '40'],
  booking: ['3', '4', '8', '9', '11', '26', '27', '29', '31', '32', '33', '34', '35'],
  consulting: ['1', '5', '6', '16', '17', '18', '20', '21', '23', '24', '37', '39'],
  professional: ['7', '14'],
};

export function recommendBusinessLayout(categoryId) {
  const key = String(categoryId || '').trim();
  return Object.entries(LAYOUT_BY_CATEGORY)
    .find(([, categoryIds]) => categoryIds.includes(key))?.[0] || 'professional';
}

export function createBusinessExperience(layoutId, language = 'fr', sections) {
  const resolvedLayoutId = BUSINESS_EXPERIENCE_LAYOUTS[layoutId] ? layoutId : 'professional';
  const layout = BUSINESS_EXPERIENCE_LAYOUTS[resolvedLayoutId];
  const locale = language === 'fr' ? 'fr' : 'en';
  const sectionKeys = Array.isArray(sections) && sections.length ? sections : layout.sections;
  const normalizedKeys = ['intro', ...new Set(sectionKeys.filter((key) => key !== 'intro'))]
    .filter((key) => BUSINESS_EXPERIENCE_SECTION_LABELS[key] && layout.sections.includes(key))
    .slice(0, 8);

  return {
    version: 1,
    layoutId: resolvedLayoutId,
    source: 'template',
    sections: normalizedKeys.map((key) => ({
      key,
      title: BUSINESS_EXPERIENCE_SECTION_LABELS[key][locale],
    })),
  };
}
