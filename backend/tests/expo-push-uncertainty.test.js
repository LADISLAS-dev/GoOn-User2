const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Expo network errors are not blindly retried', async () => {
  let requests = 0;
  const module = { exports: {} };
  const logger = { info() {}, warn() {}, error() {}, success() {} };
  const dependencies = {
    'node-fetch': async () => { requests += 1; throw new Error('connection lost'); },
    './logger': logger,
    './pushTokenSelection': { extractAllPushTokens: () => [] },
  };
  const source = fs.readFileSync(path.join(__dirname, '../utils/expoPush.js'), 'utf8');
  vm.runInNewContext(source, { module, exports: module.exports, require: (name) => dependencies[name], console, setTimeout });
  const result = await module.exports.sendExpoPushNotification({ to: 'ExpoPushToken[test]', title: 'Title', body: 'Body' });
  assert.equal(requests, 1);
  assert.equal(result.success, false);
  assert.equal(result.uncertain, true);
});

test('stale registration cleanup only unsets the matching scalar token', async () => {
  const updates = [];
  const module = { exports: {} };
  const logger = { info() {}, warn() {}, error() {}, success() {} };
  const dependencies = {
    'node-fetch': async () => ({ ok: true, status: 200, json: async () => ({ data: { status: 'error', message: 'Not registered', details: { error: 'DeviceNotRegistered' } } }) }),
    './logger': logger,
    './pushTokenSelection': { extractAllPushTokens: () => [] },
    '../models/User': { updateMany: async (filter, update) => { updates.push({ filter, update }); } },
  };
  const source = fs.readFileSync(path.join(__dirname, '../utils/expoPush.js'), 'utf8');
  vm.runInNewContext(source, { module, exports: module.exports, require: (name) => dependencies[name], console, setTimeout });
  const token = 'ExpoPushToken[stale]';
  const result = await module.exports.sendExpoPushNotification({ to: token, title: 'Title', body: 'Body' });
  assert.equal(result.deviceNotRegistered, true);
  assert.equal(updates.length, 2);
  assert.equal(updates[0].filter.expoPushToken, token);
  assert.equal(updates[1].filter.$or[1]['expoPushRegistrations.token'], token);
  assert.equal(updates[1].update.$unset, undefined);
});