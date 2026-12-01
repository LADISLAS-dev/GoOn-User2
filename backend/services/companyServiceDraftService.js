const MAX_COMPANY_SERVICE_DRAFTS = 6;

function invalidDrafts(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function normalizeCompanyServiceDrafts(input) {
  if (input === undefined || input === null || input === '') return [];

  let drafts = input;
  if (typeof input === 'string') {
    try {
      drafts = JSON.parse(input);
    } catch {
      throw invalidDrafts('La liste des services proposés est invalide.');
    }
  }
  if (!Array.isArray(drafts) || drafts.length > MAX_COMPANY_SERVICE_DRAFTS) {
    throw invalidDrafts(`Sélectionnez au maximum ${MAX_COMPANY_SERVICE_DRAFTS} services proposés.`);
  }

  return drafts.map((draft) => {
    const name = String(draft?.name || '').trim().slice(0, 120);
    const description = String(draft?.description || '').trim().slice(0, 500);
    const category = String(draft?.category || '').trim().slice(0, 36);
    if (!name) throw invalidDrafts('Chaque service proposé doit avoir un nom.');
    return { name, description, category };
  });
}

module.exports = {
  MAX_COMPANY_SERVICE_DRAFTS,
  normalizeCompanyServiceDrafts,
};