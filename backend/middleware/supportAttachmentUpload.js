const fs = require('fs');
const path = require('path');
const multer = require('multer');

const TEMP_DIR = path.join(__dirname, '../uploads-temp/support-attachments');
fs.mkdirSync(TEMP_DIR, { recursive: true });

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

module.exports = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, TEMP_DIR),
    filename: (_req, file, callback) => {
      const extension = path.extname(file.originalname || '').toLowerCase().slice(0, 12);
      callback(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`);
    },
  }),
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(String(file?.mimetype || '').toLowerCase())) {
      return callback(new Error('Seuls les fichiers image, PDF et TXT sont acceptés.'), false);
    }
    return callback(null, true);
  },
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});