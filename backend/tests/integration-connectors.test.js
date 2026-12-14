'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ConnectorInstallation = require('../models/ConnectorInstallation');
const IntegrationLog = require('../models/IntegrationLog');
const { encrypt } = require('../services/integrationCrypto');
const { installConnector, testConnector } = require('../services/integrationConnectorService');

const COMPANY_ID = '507f1f77bcf86cd799439011';
const config = { accessToken: 'square-secret-token', locationId: 'LOC-1' };

function query(value) {
  return { select() { return this; }, lean: async () => value };
}

test('installing a connector encrypts secrets and returns only a masked summary', async (t) => {
  t.mock.method(IntegrationLog, 'create', async () => ({}));
  const stored = {
    _id: 'install-1', companyId: COMPANY_ID, connectorKey: 'square', category: 'pos', provider: 'Square',
    status: 'installed', enabled: true, version: '1.0.0', scopes: ['catalog:read'],
    configSummary: { accessToken: '••••••oken', locationId: 'LOC-1' },
    configCiphertext: encrypt(config),
  };
  t.mock.method(ConnectorInstallation, 'findOne', () => query(null));
  t.mock.method(ConnectorInstallation, 'findOneAndUpdate', () => query(stored));
  const result = await installConnector({ companyId: COMPANY_ID, connectorKey: 'square', config, actorId: 'user-1' });
  assert.equal(result.connectorKey, 'square');
  assert.equal(result.config.accessToken, '••••••oken');
  assert.equal(result.config.locationId, 'LOC-1');
  assert.equal(result.configCiphertext, undefined);
});

test('testing a connector validates required fields without claiming a real provider call', async (t) => {
  t.mock.method(IntegrationLog, 'create', async () => ({}));
  const stored = {
    _id: 'install-1', companyId: COMPANY_ID, connectorKey: 'square', category: 'pos', provider: 'Square',
    status: 'installed', enabled: true, version: '1.0.0', scopes: [], configCiphertext: encrypt(config),
  };
  t.mock.method(ConnectorInstallation, 'findOne', () => query(stored));
  t.mock.method(ConnectorInstallation, 'updateOne', async () => ({ modifiedCount: 1 }));
  const result = await testConnector({ companyId: COMPANY_ID, connectorKey: 'square', actorId: 'user-1' });
  assert.equal(result.ok, true);
  assert.equal(result.simulated, true);
  assert.equal(result.checks.length, 2);
  assert.ok(result.checks.every((check) => check.ok));
});
