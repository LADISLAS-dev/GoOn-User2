function planBusinessArchive(company, actorId, now = new Date()) {
  if (company.archive?.archivedAt) throw Object.assign(new Error('Cette boutique est déjà archivée.'), { status: 409 });
  return {
    archive: {
      archivedAt: now,
      archivedBy: actorId,
      previousSetupStatus: company.setupStatus || 'draft',
      previousProfileValidatedAt: company.profileValidatedAt || null,
      previousIsDraft: company.isDraft !== false,
      previousIsVerified: company.isVerified === true,
    },
    setupStatus: 'archived',
    profileValidatedAt: null,
    isDraft: true,
    isVerified: false,
  };
}

function planBusinessRestore(company) {
  if (!company.archive?.archivedAt) throw Object.assign(new Error('Cette boutique n’est pas archivée.'), { status: 409 });
  return {
    setupStatus: company.archive.previousSetupStatus || 'draft',
    profileValidatedAt: company.archive.previousProfileValidatedAt || null,
    isDraft: company.archive.previousIsDraft !== false,
    isVerified: company.archive.previousIsVerified === true,
    archive: null,
  };
}

module.exports = { planBusinessArchive, planBusinessRestore };