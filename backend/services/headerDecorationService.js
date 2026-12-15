const DISPLAY_MODES = new Set(['cover', 'custom']);
const FITS = new Set(['cover', 'contain', 'stretch']);
const MEDIA_TYPES = new Set(['image', 'gif']);

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function toNumber(value, fallback, { min, max, label }) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) throw badRequest(`${label} doit être un nombre.`);
  if (number < min || number > max) throw badRequest(`${label} doit être compris entre ${min} et ${max}.`);
  return number;
}

function toDateOrNull(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw badRequest(`${label} est invalide.`);
  return date;
}

function isValidImageUrl(value) {
  if (value.startsWith('/uploads/')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

function guessMediaType(url) {
  return /\.gif(\?|#|$)/i.test(String(url || '')) ? 'gif' : 'image';
}

function normalizeHeaderDecorationPayload(body = {}, existing = null) {
  const current = existing || {};
  const pick = (key, fallback) => (body[key] !== undefined ? body[key] : fallback);

  const name = String(pick('name', current.name || '')).trim();
  if (!name) throw badRequest('Le nom de la décoration est requis.');
  if (name.length > 80) throw badRequest('Le nom ne doit pas dépasser 80 caractères.');

  const imageUrl = String(pick('imageUrl', current.imageUrl || '')).trim();
  if (!imageUrl) throw badRequest('Ajoutez une image ou un GIF.');
  if (!isValidImageUrl(imageUrl)) throw badRequest('Le média doit être une URL HTTP/HTTPS ou un fichier importé.');

  const rawMediaType = pick('mediaType', current.mediaType || guessMediaType(imageUrl));
  const mediaType = MEDIA_TYPES.has(rawMediaType) ? rawMediaType : guessMediaType(imageUrl);

  const rawDisplayMode = pick('displayMode', current.displayMode || 'cover');
  const displayMode = DISPLAY_MODES.has(rawDisplayMode) ? rawDisplayMode : 'cover';

  const rawFit = pick('fit', current.fit || 'cover');
  const fit = FITS.has(rawFit) ? rawFit : 'cover';

  const startAt = toDateOrNull(pick('startAt', current.startAt || null), 'La date de début');
  const endAt = toDateOrNull(pick('endAt', current.endAt || null), 'La date de fin');
  if (startAt && endAt && endAt.getTime() <= startAt.getTime()) {
    throw badRequest('La date de fin doit être après la date de début.');
  }

  const rawActive = pick('isActive', current.isActive !== false);
  const isActive = rawActive === true || rawActive === 'true' || rawActive === 1 || rawActive === '1';

  return {
    name,
    imageUrl,
    mediaType,
    displayMode,
    fit,
    widthPercent: toNumber(pick('widthPercent', current.widthPercent ?? 100), 100, { min: 5, max: 200, label: 'La largeur' }),
    heightPercent: toNumber(pick('heightPercent', current.heightPercent ?? 100), 100, { min: 5, max: 300, label: 'La hauteur' }),
    offsetXPercent: toNumber(pick('offsetXPercent', current.offsetXPercent ?? 0), 0, { min: -100, max: 100, label: 'Le décalage horizontal' }),
    offsetYPercent: toNumber(pick('offsetYPercent', current.offsetYPercent ?? 0), 0, { min: -100, max: 100, label: 'Le décalage vertical' }),
    opacity: toNumber(pick('opacity', current.opacity ?? 1), 1, { min: 0.05, max: 1, label: 'L’opacité' }),
    rotateDeg: toNumber(pick('rotateDeg', current.rotateDeg ?? 0), 0, { min: -180, max: 180, label: 'La rotation' }),
    startAt,
    endAt,
    isActive,
    sortOrder: Math.round(toNumber(pick('sortOrder', current.sortOrder ?? 0), 0, { min: 0, max: 10000, label: 'L’ordre d’affichage' })),
  };
}

function activeHeaderDecorationFilter(now = new Date()) {
  return {
    isActive: true,
    $and: [
      { $or: [{ startAt: null }, { startAt: { $lte: now } }] },
      { $or: [{ endAt: null }, { endAt: { $gt: now } }] },
    ],
  };
}

function getHeaderDecorationStatus(decoration, now = new Date()) {
  if (!decoration || decoration.isActive === false) return 'inactive';
  const current = now.getTime();
  if (decoration.startAt && new Date(decoration.startAt).getTime() > current) return 'scheduled';
  if (decoration.endAt && new Date(decoration.endAt).getTime() <= current) return 'expired';
  return 'active';
}

function serializeHeaderDecoration(decoration) {
  if (!decoration) return null;
  const source = typeof decoration.toObject === 'function' ? decoration.toObject() : decoration;
  return {
    _id: String(source._id),
    name: source.name || '',
    imageUrl: source.imageUrl || '',
    mediaType: source.mediaType === 'gif' ? 'gif' : 'image',
    displayMode: source.displayMode === 'custom' ? 'custom' : 'cover',
    fit: FITS.has(source.fit) ? source.fit : 'cover',
    widthPercent: Number.isFinite(Number(source.widthPercent)) ? Number(source.widthPercent) : 100,
    heightPercent: Number.isFinite(Number(source.heightPercent)) ? Number(source.heightPercent) : 100,
    offsetXPercent: Number.isFinite(Number(source.offsetXPercent)) ? Number(source.offsetXPercent) : 0,
    offsetYPercent: Number.isFinite(Number(source.offsetYPercent)) ? Number(source.offsetYPercent) : 0,
    opacity: Number.isFinite(Number(source.opacity)) ? Number(source.opacity) : 1,
    rotateDeg: Number.isFinite(Number(source.rotateDeg)) ? Number(source.rotateDeg) : 0,
    startAt: source.startAt || null,
    endAt: source.endAt || null,
    isActive: source.isActive !== false,
    sortOrder: Number.isFinite(Number(source.sortOrder)) ? Number(source.sortOrder) : 0,
    status: getHeaderDecorationStatus(source),
    createdAt: source.createdAt || null,
    updatedAt: source.updatedAt || null,
  };
}

module.exports = {
  activeHeaderDecorationFilter,
  getHeaderDecorationStatus,
  normalizeHeaderDecorationPayload,
  serializeHeaderDecoration,
};
