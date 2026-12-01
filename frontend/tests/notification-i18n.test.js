const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadNotificationCopy() {
  const source = fs.readFileSync(path.join(__dirname, '../utils/notificationI18n.js'), 'utf8');
  const compiled = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
  }).code;
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports });
  return module.exports.getLocalizedNotificationCopy;
}

test('support replies keep their support copy when delivery status is pending', () => {
  const getLocalizedNotificationCopy = loadNotificationCopy();
  const copy = getLocalizedNotificationCopy({
    type: 'support_reply',
    targetType: 'SUPPORT',
    status: 'pending',
    title: 'Réponse de GoOn Support',
    message: 'Une réponse est disponible pour votre demande.',
  }, 'en');

  assert.equal(copy.title, 'Réponse de GoOn Support');
  assert.equal(copy.message, 'Une réponse est disponible pour votre demande.');
});

test('appointment notifications still receive appointment localization', () => {
  const getLocalizedNotificationCopy = loadNotificationCopy();
  const copy = getLocalizedNotificationCopy({
    type: 'appointment',
    targetType: 'APPOINTMENT',
    status: 'pending',
    appointmentId: 'appointment-1',
    title: 'Appointment update',
    message: 'Updated appointment status.',
  }, 'en', { senderName: 'Maya' });

  assert.equal(copy.title, 'Appointment update');
  assert.equal(copy.message, 'Maya updated the appointment.');
});