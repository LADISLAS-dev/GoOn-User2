const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadHandler() {
  let handler;
  const defaults = {
    masterEnabled: true, allowMessages: true, allowBookings: true, allowGeneral: true,
    bannerEnabled: true, soundEnabled: true, badgeEnabled: true, quietHoursEnabled: false,
    quietStart: '22:00', quietEnd: '07:00',
  };
  const modules = {
    'expo-notifications': { setNotificationHandler(value) { handler = value.handleNotification; } },
    'expo-device': {},
    'expo-constants': { default: {} },
    'react-native': { Platform: { OS: 'web' }, Alert: {} },
    './notificationPreferences': {
      DEFAULT_NOTIFICATION_PREFERENCES: defaults,
      sanitizeNotificationPreferences: (preferences) => ({ ...defaults, ...preferences }),
      shouldAllowNotificationType: (preferences, type) => preferences.masterEnabled && (type !== 'message' || preferences.allowMessages),
    },
  };
  const source = fs.readFileSync(path.join(__dirname, '../services/notificationService.js'), 'utf8');
  const compiled = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
  }).code;
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, require: (name) => modules[name], console, Date });
  return { handler, service: module.exports };
}

test('notification handler honors quiet hours without a conversation filter', async () => {
  const { handler, service } = loadHandler();
  service.setNotificationDisplayPreferences({ quietHoursEnabled: true, quietStart: '00:00', quietEnd: '00:00' });
  const result = await handler({ request: { content: { data: { type: 'message' } } } });
  assert.equal(result.shouldShowBanner, false);
  assert.equal(result.shouldPlaySound, false);
});

test('notification handler suppresses disabled types and active conversations independently', async () => {
  const { handler, service } = loadHandler();
  service.setNotificationDisplayPreferences({ allowMessages: false });
  assert.equal((await handler({ request: { content: { data: { type: 'message' } } } })).shouldShowBanner, false);
  service.setNotificationDisplayPreferences({ allowMessages: true });
  service.setInAppNotificationFilter(() => true);
  assert.equal((await handler({ request: { content: { data: { type: 'message' } } } })).shouldShowBanner, false);
  service.setInAppNotificationFilter(() => false);
  assert.equal((await handler({ request: { content: { data: { type: 'message' } } } })).shouldShowBanner, true);
});