const { classifyBusinessTemplateFamily } = require('./platformTemplateService');
const { getCompanyModuleKeys } = require('./businessModuleService');

function planBusinessCategoryTransfer(company, targetKey) {
  const nextKey = String(targetKey || '').trim();
  if (!nextKey) throw Object.assign(new Error('Catégorie de destination requise.'), { status: 400 });

  const currentKey = String(company.businessTypeId || company.categoryId || '').trim();
  const currentFamily = company.platformConfig?.family || classifyBusinessTemplateFamily(currentKey);
  const nextFamily = classifyBusinessTemplateFamily(nextKey);
  if (currentFamily !== nextFamily) {
    throw Object.assign(new Error('Ce changement nécessite une migration des modules. La boutique reste inchangée.'), { status: 409 });
  }

  const secondaryCategories = (Array.isArray(company.categoryIds) ? company.categoryIds : [])
    .map((category) => String(category || '').trim())
    .filter((category) => category && category !== currentKey && category !== String(company.categoryId || '').trim() && category !== nextKey);
  const categoryIds = [nextKey, ...new Set(secondaryCategories)];
  const nextCompany = { ...company, businessTypeId: nextKey, categoryId: nextKey, categoryIds };
  const nextModules = new Set(getCompanyModuleKeys(nextCompany));
  const removedModules = getCompanyModuleKeys(company).filter((key) => !nextModules.has(key));
  if (removedModules.length) {
    throw Object.assign(new Error(`Ce changement rendrait des modules indisponibles : ${removedModules.join(', ')}.`), { status: 409 });
  }
  return { businessTypeId: nextKey, categoryId: nextKey, categoryIds };
}

module.exports = { planBusinessCategoryTransfer };