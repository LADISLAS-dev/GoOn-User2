const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const collections = ['banners', 'companies', 'users'];
const publicFields = /^(mediaUrl|logo|avatar|carouselImages\.\d+|galleryImages\.\d+|services\.\d+\.(image|imageUrl|videoUrl))$/;
const mediaExtension = /\.(jpe?g|png|webp|gif|heic|heif|avif|mp4|mov|m4v|webm)$/i;

function locateFile(value, files, oldCloud = 'dugvq6avq') {
  if (typeof value !== 'string') return null;
  let url;
  try { url = new URL(value, 'https://relative.invalid'); } catch (_) { return null; }
  const legacyCloud = url.hostname === 'res.cloudinary.com' && url.pathname.startsWith(`/${oldCloud}/`);
  const localUpload = url.pathname.startsWith('/uploads/');
  if (!legacyCloud && !localUpload) return null;
  let name;
  try { name = decodeURIComponent(url.pathname.split('/').pop()); } catch (_) { return null; }
  if (!mediaExtension.test(name) || /[/\\]/.test(name)) return null;
  if (files.includes(name)) return name;
  if (!legacyCloud) return null;
  const original = name.match(/^(\d+-\d+)(?:_[^.]+)?\.[^.]+$/);
  const candidates = original ? files.filter((file) => file.startsWith(`${original[1]}.`) && mediaExtension.test(file)) : [];
  return candidates.length === 1 ? candidates[0] : null;
}

function publicReferences(document) {
  const references = [];
  const walk = (value, field = '') => {
    if (typeof value === 'string') {
      if (publicFields.test(field)) references.push({ field, oldUrl: value });
      return;
    }
    if (Array.isArray(value)) value.forEach((item, index) => walk(item, `${field}.${index}`));
    else if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        if (key !== '_id' && !key.startsWith('$') && !key.includes('.')) walk(item, field ? `${field}.${key}` : key);
      }
    }
  };
  walk(document);
  return references;
}

function conditionalUpdate(entry, newUrl) {
  if (!publicFields.test(entry.field)) throw new Error('Non-public media field');
  return { filter: { _id: entry.id, [entry.field]: entry.oldUrl }, update: { $set: { [entry.field]: newUrl } } };
}

async function main() {
  const root = path.join(__dirname, '..');
  require('dotenv').config({ path: path.join(root, '.env'), quiet: true });
  const mongoose = require('mongoose');
  const cloudinary = require('cloudinary').v2;
  const apply = process.argv.includes('--apply');
  const uploads = path.join(root, 'uploads');
  const files = fs.readdirSync(uploads).filter((file) => mediaExtension.test(file) && fs.lstatSync(path.join(uploads, file)).isFile());
  const plan = [];
  const missing = [];
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
    for (const collection of collections) {
      const projection = { mediaUrl: 1, logo: 1, avatar: 1, carouselImages: 1, galleryImages: 1, 'services.image': 1, 'services.imageUrl': 1, 'services.videoUrl': 1 };
      for await (const document of mongoose.connection.db.collection(collection).find({}, { projection })) {
        for (const reference of publicReferences(document)) {
          const file = locateFile(reference.oldUrl, files);
          if (file) plan.push({ collection, id: document._id, ...reference, file });
          else if (/localhost|192\.168\.|127\.0\.0\.1|\/uploads\/|res\.cloudinary\.com\/dugvq6avq\//.test(reference.oldUrl)) missing.push({ collection, id: document._id, ...reference });
        }
      }
    }
    const summary = { mode: apply ? 'apply' : 'dry-run', references: plan.length, files: new Set(plan.map((entry) => entry.file)).size, unavailableReferences: missing.length };
    console.log(JSON.stringify(summary));
    if (!apply) return;
    if (!process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_CLOUD_NAME === 'dugvq6avq' || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) throw new Error('New Cloudinary account required');
    cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
    await cloudinary.api.ping({ timeout: 20000 });
    const backupRoot = path.join(root, '.media-migration-backups');
    fs.mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
    const backup = path.join(backupRoot, `${Date.now()}-public-media.json`);
    const report = { createdAt: new Date().toISOString(), cloudName: process.env.CLOUDINARY_CLOUD_NAME, entries: plan, unavailable: missing };
    const save = () => fs.writeFileSync(backup, JSON.stringify(report, null, 2), { mode: 0o600 });
    save();
    console.log('Private backup created; original files will not be deleted.');
    const uploaded = new Map();
    let updated = 0;
    let failed = 0;
    for (const entry of plan) {
      try {
        if (!uploaded.has(entry.file)) {
          const localFile = path.join(uploads, entry.file);
          const digest = crypto.createHash('sha256');
          for await (const chunk of fs.createReadStream(localFile)) digest.update(chunk);
          const result = await cloudinary.uploader.upload(localFile, { resource_type: 'auto', public_id: `goon/restored/${digest.digest('hex')}`, overwrite: false, timeout: 180000 });
          const url = new URL(result.secure_url);
          if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || !url.pathname.startsWith(`/${process.env.CLOUDINARY_CLOUD_NAME}/`)) throw new Error('Unexpected delivery URL');
          const response = await fetch(url, { headers: { Range: 'bytes=0-63' }, signal: AbortSignal.timeout(30000) });
          const valid = response.ok && /^(image|video)\//i.test(response.headers.get('content-type') || '');
          await response.body?.cancel();
          if (!valid) throw new Error('Media delivery verification failed');
          uploaded.set(entry.file, { url: url.href, publicId: result.public_id });
        }
        entry.newUrl = uploaded.get(entry.file).url;
        entry.publicId = uploaded.get(entry.file).publicId;
        save();
        const change = conditionalUpdate(entry, entry.newUrl);
        const result = await mongoose.connection.db.collection(entry.collection).updateOne(change.filter, change.update);
        entry.status = result.matchedCount === 1 ? 'updated' : 'skipped-concurrent-change';
        if (result.matchedCount === 1) updated += 1;
      } catch (_) { entry.status = 'failed-original-preserved'; failed += 1; }
      save();
    }
    console.log(JSON.stringify({ updated, failed, uploadedFiles: uploaded.size, unavailableReferences: missing.length, backup: path.relative(root, backup) }));
    if (failed) process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}

module.exports = { locateFile, publicReferences, conditionalUpdate };
if (require.main === module) main().catch(() => { console.error('Media restoration stopped; private diagnostic values withheld.'); process.exitCode = 1; });