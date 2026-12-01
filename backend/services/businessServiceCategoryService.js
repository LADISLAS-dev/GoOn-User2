const MAX_SERVICE_CATEGORIES = 20;

function normalizeServiceCategories(input) {
  if (!Array.isArray(input) || input.length > MAX_SERVICE_CATEGORIES) {
    throw new Error(`La liste doit contenir au maximum ${MAX_SERVICE_CATEGORIES} catégories.`);
  }

  const ids = new Set();
  return input.map((category) => {
    const id = String(category?.id || '').trim().toLowerCase();
    const fr = String(category?.fr || '').trim();
    const en = String(category?.en || '').trim();
    if (!/^[a-z0-9_-]{1,36}$/.test(id) || !fr || !en || fr.length > 36 || en.length > 36 || ids.has(id)) {
      throw new Error('Chaque catégorie doit avoir un identifiant unique et un nom français et anglais de 1 à 36 caractères.');
    }
    ids.add(id);
    return { id, fr, en };
  });
}

module.exports = {
  MAX_SERVICE_CATEGORIES,
  normalizeServiceCategories,
};