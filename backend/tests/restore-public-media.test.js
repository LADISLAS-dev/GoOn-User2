const test = require('node:test');
const assert = require('node:assert/strict');
const { locateFile, publicReferences, conditionalUpdate } = require('../scripts/restorePublicMedia');

test('restoration matches exact local media and unambiguous original Cloudinary filenames', () => {
  const files = ['123-456.mp4', '789-123.png'];
  assert.equal(locateFile('http://localhost:3000/uploads/123-456.mp4', files), '123-456.mp4');
  assert.equal(locateFile('https://res.cloudinary.com/dugvq6avq/video/upload/v1/goon/123-456_random.mp4', files), '123-456.mp4');
  assert.equal(locateFile('/uploads/789-123.png', files), '789-123.png');
  assert.equal(locateFile('https://res.cloudinary.com/new-cloud/image/upload/789-123.png', files), null);
  assert.equal(locateFile('/uploads/private.pdf', ['private.pdf']), null);
  assert.equal(locateFile('/uploads/..%2F789-123.png', files), null);
  assert.equal(locateFile('/uploads/missing.jpg', files), null);
  assert.equal(locateFile('https://res.cloudinary.com/dugvq6avq/image/upload/789-123_suffix.jpg', [...files, '789-123.jpg']), null);
});

test('restoration only selects explicit public media fields and excludes private documents', () => {
  const document = { avatar: '/uploads/avatar.png', mediaUrl: '/uploads/ad.mp4', services: [{ image: '/uploads/service.jpg' }], galleryImages: ['/uploads/gallery.jpg'], attachments: [{ mediaUrl: '/uploads/private.jpg' }], resume: '/uploads/resume.pdf', messages: [{ image: '/uploads/chat.jpg' }], description: '/uploads/description.jpg' };
  assert.deepEqual(publicReferences(document).map((entry) => entry.field), ['avatar', 'mediaUrl', 'services.0.image', 'galleryImages.0']);
});

test('reference replacement compares the original URL and never rewrites another field', () => {
  const entry = { id: 'id', field: 'services.0.image', oldUrl: '/uploads/service.jpg' };
  assert.deepEqual(conditionalUpdate(entry, 'https://cdn.example/new.jpg'), { filter: { _id: 'id', 'services.0.image': '/uploads/service.jpg' }, update: { $set: { 'services.0.image': 'https://cdn.example/new.jpg' } } });
  assert.throws(() => conditionalUpdate({ ...entry, field: 'attachments.0.url' }, 'url'), /Non-public/);
});