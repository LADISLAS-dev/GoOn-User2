const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/adminNotificationPresentation.js'), 'utf8');
const compiled = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const loadedModule = { exports: {} };
vm.runInNewContext(compiled, { module: loadedModule, exports: loadedModule.exports });
const { getAdminNotificationMedia, isAdminGoOnAnnouncement } = loadedModule.exports;

test('admin push payloads and inbox notifications use the GoOn announcement presentation', () => {
  assert.equal(isAdminGoOnAnnouncement({ type: 'announcement', campaignId: 'campaign-1' }), true);
  assert.equal(isAdminGoOnAnnouncement({ type: 'announcement', senderType: 'system' }), true);
  assert.equal(isAdminGoOnAnnouncement({ type: 'business_created', senderType: 'system' }), false);

  const pushMedia = getAdminNotificationMedia({ type: 'announcement', mediaType: 'video', mediaUrl: '/uploads/clip.mp4' });
  assert.equal(pushMedia.mediaUrl, '/uploads/clip.mp4');
  assert.equal(pushMedia.mediaType, 'video');

  const inboxMedia = getAdminNotificationMedia({ type: 'announcement', metadata: { mediaType: 'image', mediaUrl: 'https://cdn.example.com/campaign.jpg' } });
  assert.equal(inboxMedia.mediaUrl, 'https://cdn.example.com/campaign.jpg');
  assert.equal(inboxMedia.mediaType, 'image');
});