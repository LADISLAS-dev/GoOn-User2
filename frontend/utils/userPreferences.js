// Links the choices of "Personalize your experience" to the home screen.
// Interests (words) are converted to the category ids used by the home row.

export const INTEREST_CATEGORY_IDS = {
  restaurants: ['2'],
  mode: ['3', '15'],
  beauty: ['3'],
  sport: ['11'],
  culture: ['10', '25'],
  tech: ['1', '21'],
  maison: ['14', '25'],
  voyages: ['29', '9'],
  services: ['17', '16', '26', '27', '28', '24'],
  loisirs: ['10', '11', '25'],
};

const toId = (value) => String(value ?? '').trim();

/** Category ids to show first, in the order the user picked them. */
export function orderedCategoryIds({ favoriteCategories, interests } = {}) {
  const ids = [];
  const add = (value) => {
    const id = toId(value);
    if (id && !ids.includes(id)) ids.push(id);
  };
  (Array.isArray(favoriteCategories) ? favoriteCategories : []).forEach(add);
  (Array.isArray(interests) ? interests : []).forEach((interest) => {
    (INTEREST_CATEGORY_IDS[toId(interest)] || []).forEach(add);
  });
  return ids;
}

/** Turns an old saved value (word or id) into home category ids. */
export function categoryIdsForValue(value) {
  const id = toId(value);
  if (!id) return [];
  return INTEREST_CATEGORY_IDS[id] || [id];
}

/** Moves the preferred categories to the front, keeps the rest in order. */
export function orderCategoriesByPreference(categories, preferredIds) {
  if (!Array.isArray(categories)) return [];
  const order = Array.isArray(preferredIds) ? preferredIds : [];
  if (!categories.length || !order.length) return categories;
  const rank = new Map(order.map((id, index) => [toId(id), index]));
  return categories
    .map((category, index) => ({ category, index }))
    .sort((a, b) => {
      const rankA = rank.has(toId(a.category?.id)) ? rank.get(toId(a.category?.id)) : Number.MAX_SAFE_INTEGER;
      const rankB = rank.has(toId(b.category?.id)) ? rank.get(toId(b.category?.id)) : Number.MAX_SAFE_INTEGER;
      if (rankA === rankB) return a.index - b.index;
      return rankA - rankB;
    })
    .map((entry) => entry.category);
}

/** Home categories: only categories with at least one company, without the hidden ones. */
export function visibleHomeCategories(categories, hiddenIds = []) {
  if (!Array.isArray(categories)) return [];
  const hidden = new Set((Array.isArray(hiddenIds) ? hiddenIds : []).map(toId));
  return categories.filter((category) => {
    const id = toId(category?.id);
    if (!id || hidden.has(id)) return false;
    // Unknown count (offline fallback list): keep the category visible.
    if (typeof category?.companyCount === 'number') return category.companyCount > 0;
    return true;
  });
}

const itemCategoryIds = (item) => {
  const meta = item?.metadata || {};
  const values = [
    meta.categoryId,
    item?.categoryId,
    ...(Array.isArray(meta.categoryIds) ? meta.categoryIds : []),
  ];
  return values.map(toId).filter(Boolean);
};

/** Promotions stay first, then the preferred categories, then the rest. */
export function orderRecommendationsByPreference(items, preferredIds) {
  if (!Array.isArray(items)) return [];
  const order = Array.isArray(preferredIds) ? preferredIds : [];
  const rankOf = (item) => {
    const ids = itemCategoryIds(item);
    let best = Number.MAX_SAFE_INTEGER;
    ids.forEach((id) => {
      const position = order.map(toId).indexOf(id);
      if (position !== -1 && position < best) best = position;
    });
    return best;
  };
  return items
    .map((item, index) => ({
      item,
      index,
      promo: item?.kind === 'promotion' ? 0 : 1,
      rank: rankOf(item),
    }))
    .sort((a, b) => {
      if (a.promo !== b.promo) return a.promo - b.promo;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}
