'use strict';

const mongoose = require('mongoose');
const ConnectorInstallation = require('../models/ConnectorInstallation');
const ConnectorSyncRun = require('../models/ConnectorSyncRun');
const CalendarLink = require('../models/CalendarLink');
const Appointment = require('../models/Appointment');
const Company = require('../models/company');
const Product = require('../models/Product');
const SalesOrder = require('../models/SalesOrder');
const { getConnector, listConnectors, maskConnectorConfig, validateConnectorConfig } = require('./integrationRegistry');
const { decrypt, encrypt } = require('./integrationCrypto');
const { logIntegration } = require('./integrationLogService');

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function safeConfig(installation) {
  if (!installation) return null;
  let config = {};
  try {
    config = installation.configCiphertext ? decrypt(installation.configCiphertext) : installation.configSummary || {};
  } catch (_) {
    config = {};
  }
  return {
    ...installation,
    config: maskConnectorConfig(installation.connectorKey, config),
    configCiphertext: undefined,
  };
}

async function listCompanyConnectors(companyId, { category } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  const filter = { companyId };
  if (category) filter.category = category;
  const installs = await ConnectorInstallation.find(filter).select('+configCiphertext').sort({ createdAt: -1 }).lean();
  const installed = new Map(installs.map((row) => [row.connectorKey, safeConfig(row)]));
  return listConnectors(category).map((definition) => ({
    ...definition,
    installed: installed.get(definition.key) || null,
  }));
}

async function getInstallation({ companyId, connectorKey, includeConfig = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  const query = ConnectorInstallation.findOne({ companyId, connectorKey: String(connectorKey || '').toLowerCase() });
  if (includeConfig) query.select('+configCiphertext');
  const row = await query.lean();
  if (!row) throw invalid('Connecteur non installé.', 404);
  return includeConfig ? row : safeConfig(row);
}

async function installConnector({ companyId, connectorKey, config = {}, actorId = null, enabled = true } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  const connector = getConnector(connectorKey);
  if (!connector) throw invalid('Connecteur inconnu.', 404);
  const normalized = validateConnectorConfig(connector.key, config);
  const existing = await ConnectorInstallation.findOne({ companyId, connectorKey: connector.key }).lean();
  if (existing?.status === 'disabled' && !enabled) throw invalid('Ce connecteur est désactivé.', 409);
  const record = await ConnectorInstallation.findOneAndUpdate(
    { companyId, connectorKey: connector.key },
    {
      $set: {
        category: connector.category,
        provider: connector.vendor,
        status: enabled ? 'installed' : 'disabled',
        enabled: Boolean(enabled),
        version: connector.version,
        scopes: connector.scopes,
        configCiphertext: encrypt(normalized),
        configSummary: maskConnectorConfig(connector.key, normalized),
        installedBy: actorId,
        lastError: '',
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true },
  ).lean();
  await logIntegration(existing ? 'connector.updated' : 'connector.installed', {
    companyId,
    connectorKey: connector.key,
    actorId,
    message: `Connecteur ${connector.name} ${existing ? 'mis à jour' : 'installé'}.`,
  });
  return safeConfig(record);
}

async function updateConnector({ companyId, connectorKey, input = {}, actorId = null } = {}) {
  const existing = await getInstallation({ companyId, connectorKey, includeConfig: true });
  const connector = getConnector(connectorKey);
  if (!connector) throw invalid('Connecteur inconnu.', 404);
  const fields = {};
  if (input.config !== undefined) {
    const config = validateConnectorConfig(connector.key, input.config);
    fields.configCiphertext = encrypt(config);
    fields.configSummary = maskConnectorConfig(connector.key, config);
  }
  if (input.enabled !== undefined) {
    fields.enabled = Boolean(input.enabled);
    fields.status = input.enabled ? 'installed' : 'disabled';
  }
  if (input.status !== undefined) {
    if (!['installed', 'disabled', 'error'].includes(input.status)) throw invalid('Statut de connecteur invalide.');
    fields.status = input.status;
    fields.enabled = input.status === 'installed';
  }
  const updated = await ConnectorInstallation.findByIdAndUpdate(existing._id, { $set: fields }, { new: true }).lean();
  await logIntegration('connector.updated', {
    companyId,
    connectorKey: connector.key,
    actorId,
    message: `Connecteur ${connector.name} modifié.`,
    metadata: { enabled: updated.enabled, status: updated.status },
  });
  return safeConfig(updated);
}

async function removeConnector({ companyId, connectorKey, actorId = null } = {}) {
  const existing = await getInstallation({ companyId, connectorKey });
  const connector = getConnector(connectorKey);
  await ConnectorInstallation.deleteOne({ _id: existing._id });
  await logIntegration('connector.removed', {
    level: 'warn',
    companyId,
    connectorKey,
    actorId,
    message: `Connecteur ${connector?.name || connectorKey} désinstallé.`,
  });
  return { removed: true, connectorKey };
}

async function testConnector({ companyId, connectorKey, actorId = null } = {}) {
  const connector = getConnector(connectorKey);
  if (!connector) throw invalid('Connecteur inconnu.', 404);
  const installation = await getInstallation({ companyId, connectorKey, includeConfig: true });
  let config = {};
  try {
    config = decrypt(installation.configCiphertext);
  } catch (_) {
    throw invalid('Configuration du connecteur illisible.', 500);
  }
  const checks = connector.configFields
    .filter((field) => field.required)
    .map((field) => ({ key: field.key, ok: Boolean(String(config[field.key] || '').trim()), message: field.label }));
  const ok = checks.every((check) => check.ok);
  await ConnectorInstallation.updateOne(
    { _id: installation._id },
    {
      $set: {
        lastTestAt: new Date(),
        lastTestStatus: ok ? 'ok' : 'failed',
        lastTestError: ok ? '' : 'Configuration incomplète.',
      },
    },
  );
  await logIntegration(ok ? 'connector.test_ok' : 'connector.test_failed', {
    level: ok ? 'info' : 'warn',
    companyId,
    connectorKey,
    actorId,
    message: ok ? `Test ${connector.name} réussi.` : `Test ${connector.name} incomplet.`,
    metadata: { checks },
  });
  return { ok, checks, connector: connector.key, simulated: true, message: 'Configuration validée. Aucun appel externe réel n’est effectué sans identifiants de production.' };
}

async function syncConnector({ companyId, connectorKey, direction = 'pull', actorId = null } = {}) {
  const connector = getConnector(connectorKey);
  if (!connector) throw invalid('Connecteur inconnu.', 404);
  const installation = await getInstallation({ companyId, connectorKey });
  if (!installation.enabled) throw invalid('Activez le connecteur avant de synchroniser.', 409);
  const startedAt = Date.now();
  const run = await ConnectorSyncRun.create({ companyId, connectorKey, category: connector.category, direction, status: 'running' });
  try {
    let itemsRead = 0;
    let itemsWritten = 0;
    let conflicts = 0;
    const summary = { mode: 'architecture', provider: connector.key };
    if (connector.category === 'pos') {
      const [products, orders] = await Promise.all([
        Product.countDocuments({ companyId }),
        SalesOrder.countDocuments({ companyId }),
      ]);
      itemsRead = products + orders;
      summary.products = products;
      summary.orders = orders;
      summary.message = 'Adaptateur POS prêt. Aucun appel fournisseur réel n’est configuré.';
    } else if (connector.category === 'local') {
      const company = await Company.findById(companyId).select('openingHours carouselImages galleryImages location latitude longitude').lean();
      itemsRead = Number(Boolean(company?.openingHours)) + (company?.carouselImages?.length || 0) + (company?.galleryImages?.length || 0);
      summary.hours = Boolean(company?.openingHours);
      summary.photos = (company?.carouselImages?.length || 0) + (company?.galleryImages?.length || 0);
      summary.reviews = 'Les avis ne sont synchronisés que si l’API du fournisseur l’autorise et si le commerçant a donné son accord.';
    } else if (connector.category === 'calendar') {
      const appointments = await Appointment.find({ companyId, status: { $in: ['pending', 'accepted'] } })
        .select('_id date rentalDetails serviceSelection serviceSelections')
        .limit(100)
        .lean();
      itemsRead = appointments.length;
      summary.appointments = appointments.length;
      for (const appointment of appointments) {
        const conflict = await CalendarLink.findOne({
          companyId,
          connectorKey,
          status: 'conflict',
          appointmentId: { $ne: appointment._id },
        }).lean();
        if (conflict) {
          conflicts += 1;
          continue;
        }
        await CalendarLink.findOneAndUpdate(
          { companyId, appointmentId: appointment._id },
          {
            $set: {
              connectorKey,
              provider: connector.key,
              externalEventId: `goon-appointment:${appointment._id}`,
              status: 'synced',
              lastSyncedAt: new Date(),
              error: '',
            },
          },
          { upsert: true, setDefaultsOnError: true },
        );
        itemsWritten += 1;
      }
      summary.conflicts = conflicts;
      summary.message = 'Liaison calendrier préparée. Un fournisseur réel peut remplacer cet adaptateur.';
    } else {
      throw invalid('Ce connecteur ne prend pas en charge la synchronisation de données.', 400);
    }
    const durationMs = Date.now() - startedAt;
    const updated = await ConnectorSyncRun.findByIdAndUpdate(
      run._id,
      { $set: { status: conflicts ? 'partial' : 'success', itemsRead, itemsWritten, conflicts, durationMs, summary } },
      { new: true },
    ).lean();
    await ConnectorInstallation.updateOne(
      { _id: installation._id },
      { $set: { lastSyncAt: new Date(), lastError: '' } },
    );
    await logIntegration('connector.sync', {
      companyId,
      connectorKey,
      actorId,
      message: `Synchronisation ${connector.name} terminée.`,
      metadata: { itemsRead, itemsWritten, conflicts },
    });
    await require('./integrationEventService').publishIntegrationEventSafe({
      companyId,
      eventType: 'connector.sync.completed',
      idempotencyKey: `connector.sync:${run._id}`,
      source: 'connector',
      data: { connector: connector.key, category: connector.category, items_read: itemsRead, items_written: itemsWritten, conflicts },
    });
    return updated;
  } catch (error) {
    await ConnectorSyncRun.updateOne(
      { _id: run._id },
      { $set: { status: 'failed', error: String(error?.message || error).slice(0, 500), durationMs: Date.now() - startedAt } },
    );
    await ConnectorInstallation.updateOne(
      { companyId, connectorKey },
      { $set: { lastError: String(error?.message || error).slice(0, 500), status: 'error', enabled: false } },
    );
    throw error;
  }
}

async function listSyncRuns(companyId, { connectorKey, limit = 50 } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  const filter = { companyId };
  if (connectorKey) filter.connectorKey = connectorKey;
  return ConnectorSyncRun.find(filter).sort({ createdAt: -1 }).limit(Math.max(1, Math.min(200, Number(limit) || 50))).lean();
}

module.exports = {
  getInstallation,
  installConnector,
  listCompanyConnectors,
  listSyncRuns,
  removeConnector,
  safeConfig,
  syncConnector,
  testConnector,
  updateConnector,
};
