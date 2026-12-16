const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

const rawServiceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || 'firebase-service.json';
const serviceAccountCandidates = [
  path.resolve(rawServiceAccountPath),
  path.join(__dirname, '..', rawServiceAccountPath),
  path.join(__dirname, '..', 'firebase-service.json'),
];

const serviceAccountPath = serviceAccountCandidates.find((candidate) => fs.existsSync(candidate));

function normalizeServiceAccountKey(value) {
  let key = String(value || '').trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim();
  }
  const slash = String.fromCharCode(92);
  const newline = String.fromCharCode(10);
  key = key.split(slash + 'r' + slash + 'n').join(newline);
  key = key.split(slash + 'n').join(newline);
  key = key.split(String.fromCharCode(13) + newline).join(newline).trim();
  if (!key.includes('-----BEGIN')) {
    const body = key.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=]+$/.test(body)) {
      try {
        const decoded = Buffer.from(body, 'base64').toString('utf8').trim();
        if (decoded.includes('-----BEGIN')) key = decoded.replace(/\r\n/g, '\n');
      } catch (_) {}
    }
  }
  return key;
}

function parseServiceAccountJson(raw) {
  const source = String(raw || '').replace(/^\uFEFF/, '').trim();
  const candidates = [source];
  const compact = source.replace(/\s+/g, '');
  if (compact.length > 80 && /^[A-Za-z0-9+/=]+$/.test(compact)) {
    try {
      candidates.push(Buffer.from(compact, 'base64').toString('utf8'));
    } catch (_) {}
  }
  let lastError = null;
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (!parsed || typeof parsed !== 'object') continue;
      const projectId = parsed.project_id || parsed.projectId || process.env.FIREBASE_PROJECT_ID || 'goone6-549f8';
      const clientEmail = parsed.client_email || parsed.clientEmail || '';
      const privateKey = normalizeServiceAccountKey(parsed.private_key || parsed.privateKey || '');
      if (!clientEmail || !privateKey) {
        lastError = new Error('client_email and private_key are required');
        continue;
      }
      return { ...parsed, project_id: projectId, client_email: clientEmail, private_key: privateKey };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Invalid service account JSON');
}

function initializeFirebaseAdmin() {
  if (serviceAccountPath) {
    const serviceAccount = parseServiceAccountJson(fs.readFileSync(serviceAccountPath, 'utf8'));
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    console.log(`FIREBASE ADMIN: initialized with local service account (${serviceAccountPath})`);
    return;
  }

  const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;
  if (FIREBASE_CLIENT_EMAIL && FIREBASE_PRIVATE_KEY) {
    const privateKey = normalizeServiceAccountKey(FIREBASE_PRIVATE_KEY);
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: FIREBASE_PROJECT_ID || 'goone6-549f8',
        clientEmail: FIREBASE_CLIENT_EMAIL,
        privateKey,
      }),
    });
    console.log('FIREBASE ADMIN: initialized with service account from environment variables');
    return;
  }

  const firebaseJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (firebaseJson) {
    try {
      const serviceAccount = parseServiceAccountJson(firebaseJson);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log('FIREBASE ADMIN: initialized with service account from FIREBASE_SERVICE_ACCOUNT_JSON');
      return;
    } catch (err) {
      throw new Error(`Invalid FIREBASE_SERVICE_ACCOUNT_JSON: ${err.message}`);
    }
  }

  const fallbackProjectId = process.env.FIREBASE_PROJECT_ID || 'goone6-549f8';
  try {
    admin.initializeApp({
      projectId: fallbackProjectId,
    });
    console.warn(
      `FIREBASE ADMIN: using projectId-only initialization for ${fallbackProjectId}; set FIREBASE_PROJECT_ID or a service account for stricter config.`
    );
    return;
  } catch (err) {
    throw new Error([
      'Failed to initialize Firebase Admin.',
      'Provide one of these:',
      '- FIREBASE_SERVICE_ACCOUNT_PATH (existing JSON file path)',
      '- FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY (+ FIREBASE_PROJECT_ID)',
      '- FIREBASE_SERVICE_ACCOUNT_JSON',
      `Checked file paths: ${serviceAccountCandidates.join(' | ')}`,
      `Original error: ${err.message}`,
    ].join(' '));
  }
}

initializeFirebaseAdmin();

module.exports = admin;