const INVALID_CREDENTIAL_CODES = new Set(['app/invalid-credential', 'auth/invalid-credential']);
let fallbackWarningLogged = false;

async function getFirebaseRecipientStatuses(firebaseAuth, firebaseUids, { allowUnverifiedLocal = process.env.NODE_ENV !== 'production' } = {}) {
  const uids = [...new Set((firebaseUids || []).map((uid) => String(uid || '').trim()).filter(Boolean))];
  if (!uids.length) return { users: [], notFoundUids: [], verificationSkipped: false };

  try {
    const result = await firebaseAuth.getUsers(uids.map((uid) => ({ uid })));
    return {
      users: result?.users || [],
      notFoundUids: (result?.notFound || []).map((record) => String(record.uid)),
      verificationSkipped: false,
    };
  } catch (error) {
    if (!allowUnverifiedLocal || !INVALID_CREDENTIAL_CODES.has(String(error?.code || '').toLowerCase())) throw error;
    if (!fallbackWarningLogged) {
      console.warn('Firebase recipient status check skipped locally: Admin credentials are unavailable; DeletedAccount records and stored user preferences still apply.');
      fallbackWarningLogged = true;
    }
    return {
      users: uids.map((uid) => ({ uid, disabled: false })),
      notFoundUids: [],
      verificationSkipped: true,
    };
  }
}

module.exports = { getFirebaseRecipientStatuses };