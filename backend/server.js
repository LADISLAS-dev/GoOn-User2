require('dotenv').config();
require('./config/mongooseObservability');
const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const { startKeepAlive, stopKeepAlive } = require('./utils/keepAlive');
const { requestContext, accessLog, metricsEndpoint, healthLive, healthReady, health, notFound, errorHandler } = require('./middleware/observability');
const { helmetMiddleware, compressionMiddleware, corsMiddleware, rateLimiter, sanitizeRequest, allowedOrigins } = require('./middleware/security');
const { assertEncryptionConfigured } = require('./services/integrationCrypto');
const metrics = require('./utils/metrics');
const structuredLogger = require('./utils/structuredLogger');
const { startRewardsMaintenanceService, stopRewardsMaintenanceService } = require('./services/rewardsMaintenanceService');
const { startMarketplaceExpiryReminderService, stopMarketplaceExpiryReminderService } = require('./services/marketplaceExpiryReminderService');

const connectDB = require('./config/database');

const userRoutes = require('./routes/userRoutes');
const phoneAuthRoutes = require('./routes/phoneAuthRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const businessActivityRoutes = require('./routes/businessActivityRoutes');
const businessPublicEventRoutes = require('./routes/businessPublicEventRoutes');
const appointmentRoutes = require('./routes/appointmentRoutes');
const companyRoutes = require('./routes/companyRoutes');
const messageRoutes = require('./routes/messageRoutes');
const bannerRoutes = require('./routes/bannerRoutes');
const headerDecorationRoutes = require('./routes/headerDecorationRoutes');
const reportRoutes = require('./routes/reportRoutes');
const customerRoutes = require('./routes/customerRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const auditLogRoutes = require('./routes/auditLogRoutes');
const businessTypeRoutes = require('./routes/businessTypeRoutes');
const adminRoutes = require('./routes/adminRoutes');
const productRoutes = require('./routes/productRoutes');
const marketplaceRoutes = require('./routes/marketplaceRoutes');
const recommendationRoutes = require('./routes/recommendationRoutes');
const taskRoutes = require('./routes/taskRoutes');
const workflowRoutes = require('./routes/workflowRoutes');
const promotionRoutes = require('./routes/promotionRoutes');
const loyaltyRoutes = require('./routes/loyaltyRoutes');
const documentRoutes = require('./routes/documentRoutes');
const mediaRoutes = require('./routes/mediaRoutes');
const procurementRoutes = require('./routes/procurementRoutes');
const invoiceRoutes = require('./routes/invoiceRoutes');
const salesOrderRoutes = require('./routes/salesOrderRoutes');
const paymentAccountRoutes = require('./routes/paymentAccountRoutes');
const onlinePaymentRoutes = require('./routes/onlinePaymentRoutes');
const userPaymentMethodRoutes = require('./routes/userPaymentMethodRoutes');
const aiAssistantRoutes = require('./routes/aiAssistantRoutes');
const aiBusinessSuiteRoutes = require('./routes/aiBusinessSuiteRoutes');
const aiIntelligenceRoutes = require('./routes/aiIntelligenceRoutes');
const meetingAiRoutes = require('./routes/meetingAiRoutes');
const aiExperienceRoutes = require('./routes/aiExperienceRoutes');
const aiActionRoutes = require('./routes/aiActionRoutes');
const aiBusinessRoutes = require('./routes/aiBusinessRoutes');
const personalAssistantRoutes = require('./routes/personalAssistantRoutes');
const { createAIExperienceWorker } = require('./workers/aiExperienceWorker');
const { createAIActionWorker } = require('./workers/aiActionWorker');
const { createPersonalAssistantWorker } = require('./workers/personalAssistantWorker');
const { createAIWorkflowSchedulerWorker } = require('./workers/aiWorkflowSchedulerWorker');
const { registerAIWorkflowEventListeners } = require('./services/aiAction/aiWorkflowEngine');
const meetingWorkerManager = require('./workers/workerManager');
const { registerIntelligenceEventListeners } = require('./services/meetingIntelligence/intelligenceEventListeners');
const aiEngine = require('./services/ai/aiEngine');
const { router: subscriptionRoutes, handleSubscriptionWebhook } = require('./routes/subscriptionRoutes');
const { router: providerWebhookRoutes, stripeWebhookHandler } = require('./routes/providerWebhookRoutes');
const authMiddleware = require('./middleware/authMiddleware');
const { startAppointmentReminderService, stopAppointmentReminderService } = require('./services/appointmentReminderService');
const { startNotificationDigestService, stopNotificationDigestService } = require('./services/notificationDigestService');
const { startBusinessEventDispatcher, waitForBusinessEventIdle } = require('./services/businessEventEngine');
const { isEventEngineEnabled, parseBooleanFlag } = require('./utils/envFlags');
const {
  registerBusinessCreatedConsumer,
  startBusinessCreatedAnnouncementService,
} = require('./services/businessCreatedAnnouncementService');
const {
  registerProductCreatedAnnouncementConsumer,
  startProductCreatedAnnouncementService,
} = require('./services/productCreatedAnnouncementService');
const { registerBusinessUpdateNotificationConsumer } = require('./services/businessUpdateNotificationService');
const { registerBusinessActivityFeedConsumer } = require('./services/businessActivityFeedService');
const { registerInterestScoreConsumer } = require('./services/interestScoreService');
const { registerCategoryInterestConsumer } = require('./services/categoryInterestService');
const { registerBusinessAnalyticsConsumer } = require('./services/businessAnalyticsService');
const { registerNotificationActionAttributionConsumer } = require('./services/notificationActionAttributionService');
const { syncBusinessModuleCatalog } = require('./services/businessModuleService');
const { syncPermissionCatalog } = require('./services/rbacService');
const { syncBusinessTypeCatalog } = require('./services/businessTypeService');
const { startAdminCommunicationWorker, stopAdminCommunicationWorker } = require('./services/adminCommunicationService');
const merchantRoutes = require('./routes/merchantRoutes');
const growthRoutes = require('./routes/growthRoutes');
const qrRoutes = require('./routes/qrRoutes');
const enterpriseRoutes = require('./routes/enterpriseRoutes');
const { enterpriseSnapshotWorker } = require('./services/enterprise/enterpriseSnapshotWorker');
const publicApiRoutes = require('./routes/publicApiRoutes');
const integrationRoutes = require('./routes/integrationRoutes');
const { ensureGrowthDefaults } = require('./services/growthPlatformService');
const { startMarketingAutomationWorker } = require('./services/growthMarketingService');
const { startWebhookWorker } = require('./services/webhookService');
const { registerOrderEventBridge } = require('./services/integrationEventService');
const { processMessageRetries } = require('./services/integrationMessagingService');
const { handleEmailBounce } = require('./routes/integrationProviderWebhookRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const { paymentsHealthHandler } = require('./routes/paymentHealthRoutes');
const { startMerchantCampaignWorker, stopMerchantCampaignWorker } = require('./services/merchantCampaignWorker');
const gamificationRoutes = require('./routes/gamificationRoutes');
const gamificationAdminRoutes = require('./routes/gamificationAdminRoutes');
const { gamificationConfigService } = require('./services/gamificationConfigService');

const app = express();

/* ================= MIDDLEWARE ================= */
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(requestContext);
app.use(accessLog);
app.use(helmetMiddleware);
app.use(compressionMiddleware);
app.use(corsMiddleware);
app.use(rateLimiter);
app.post('/online-payments/webhooks/stripe', express.raw({ type: 'application/json' }), stripeWebhookHandler);
app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler);
app.post('/subscriptions/webhooks/stripe', express.raw({ type: 'application/json' }), handleSubscriptionWebhook);
app.post('/integrations/providers/email/bounce', express.raw({ type: 'application/json', limit: '256kb' }), handleEmailBounce);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(sanitizeRequest);

/* ================= PUBLIC API v1 ================= */
app.use('/api/v1', publicApiRoutes);
app.use('/integrations', integrationRoutes);

/* ================= STATIC FILES (UPLOADS) ================= */
const uploadsRoot = path.join(__dirname, 'uploads');
app.use('/uploads', express.static(uploadsRoot));

/* ================= ROUTES ================= */
app.use('/users', userRoutes);
app.use('/auth/phone', phoneAuthRoutes);
app.use('/notifications', notificationRoutes);
app.use('/business-activity', businessActivityRoutes);
app.use('/business-events', businessPublicEventRoutes);
app.use('/admin/support', require('./routes/adminSupportRoutes'));
app.use('/admin/delegated', require('./routes/delegatedAdminRoutes'));
app.use('/admin/gamification', gamificationAdminRoutes);
app.use('/appointments', appointmentRoutes);
app.use('/companies', companyRoutes);
app.use('/messages', messageRoutes);
app.use('/banners', bannerRoutes);
app.use('/header-decorations', headerDecorationRoutes);
app.use('/reports', reportRoutes);
app.use('/customers', customerRoutes);
app.use('/employees', employeeRoutes);
app.use('/team/calls', require('./routes/teamCallRoutes'));
app.use('/calls', require('./routes/callRoutes'));
app.use('/audit-logs', auditLogRoutes);
app.use('/business-types', businessTypeRoutes);
app.use('/admin', adminRoutes);
app.use('/merchant', merchantRoutes);
app.use('/growth', growthRoutes);
app.use('/qr', qrRoutes);
app.use('/enterprise', enterpriseRoutes);
app.use('/gamification', gamificationRoutes);
app.use('/products', productRoutes);
app.use('/marketplace', marketplaceRoutes);
app.use('/support', require('./routes/supportRoutes'));
app.use('/media', mediaRoutes);
app.use('/recommendations', recommendationRoutes);
app.use('/tasks', taskRoutes);
app.use('/workflows', workflowRoutes);
app.use('/promotions', promotionRoutes);
app.use('/loyalty', loyaltyRoutes);
app.use('/rewards', require('./routes/goOnRewardsRoutes'));
app.use('/documents', documentRoutes);
app.use('/exchange-rates', require('./routes/exchangeRateRoutes'));
app.use('/procurement', procurementRoutes);
app.use('/invoices', invoiceRoutes);
app.use('/sales-orders', salesOrderRoutes);
app.use('/payment-accounts', paymentAccountRoutes);
app.use('/payment-methods', userPaymentMethodRoutes);
app.use('/subscriptions', subscriptionRoutes);
app.use('/ai', aiIntelligenceRoutes);
app.use('/ai', aiAssistantRoutes);
app.use('/ai', aiBusinessSuiteRoutes);
app.use('/ai', aiExperienceRoutes);
app.use('/v1/ai', aiExperienceRoutes);
app.use('/ai', personalAssistantRoutes);
app.use('/v1/ai', personalAssistantRoutes);
app.use('/ai', aiActionRoutes);
app.use('/v1/ai', aiActionRoutes);
app.use('/ai', aiBusinessRoutes);
app.use('/v1/ai', aiBusinessRoutes);
app.use('/meetings', meetingAiRoutes);
app.use('/v1/meetings', meetingAiRoutes);
app.use('/online-payments', onlinePaymentRoutes);
app.use('/online-payments/webhooks', providerWebhookRoutes);
// Canonical payment API namespace. Legacy paths stay available above and under /payment-accounts.
app.use('/api/payments/accounts', paymentAccountRoutes);
app.use('/api/payments', paymentRoutes);

/* ================= HEALTH AND METRICS ================= */
app.get('/', (req, res) => {
  res.json({ status: 'API running 🚀' });
});

app.get('/test', (req, res) => {
  res.json({ ok: true });
});

// Lightweight endpoint pinged by the keep-alive to prevent Render cold starts.
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    workers: metrics.getWorkerStatuses(),
    eventEngine: {
      enabled: isEventEngineEnabled(),
      configuredValue: process.env.GOON_EVENT_ENGINE_ENABLED ?? null,
    },
  });
});
app.get('/health/live', healthLive);
app.get('/health/ready', healthReady);
app.get('/health/workers', (req, res) => {
  res.json(meetingWorkerManager.workerHealth());
});
app.get('/health/payments', paymentsHealthHandler);
app.get('/metrics', metricsEndpoint);

app.use(notFound);
app.use(errorHandler);

/* ================= START ================= */
const PORT = process.env.PORT || 1992;
const WORKERS_ENABLED = parseBooleanFlag(process.env.WORKERS_ENABLED, true);
let httpServer = null;
let shuttingDown = false;
let stopMarketingAutomationWorker = null;
let businessEventDispatcherTimer = null;
let stopWebhookWorker = null;
let stopEnterpriseSnapshotWorker = null;
let integrationMessageTimer = null;

function startWorkers() {
  if (!WORKERS_ENABLED) {
    structuredLogger.warn('Background workers disabled by WORKERS_ENABLED=false.');
    return;
  }
  try {
    registerIntelligenceEventListeners();
    registerAIWorkflowEventListeners({ logger: structuredLogger });
    if (!meetingWorkerManager.getWorker('aiExperience')) {
      meetingWorkerManager.registerWorker(createAIExperienceWorker());
    }
    if (!meetingWorkerManager.getWorker('aiAction')) {
      meetingWorkerManager.registerWorker(createAIActionWorker());
    }
    if (!meetingWorkerManager.getWorker('aiWorkflowScheduler')) {
      meetingWorkerManager.registerWorker(createAIWorkflowSchedulerWorker());
    }
    if (!meetingWorkerManager.getWorker('personalAssistant')) {
      meetingWorkerManager.registerWorker(createPersonalAssistantWorker());
    }
    meetingWorkerManager.startWorkers({ autoRegisterDefaults: true });
  } catch (error) {
    structuredLogger.warn('Meeting workers failed to start', { error: String(error?.message || error) });
  }
  if (isEventEngineEnabled()) {
    registerBusinessCreatedConsumer();
    registerProductCreatedAnnouncementConsumer();
    registerBusinessUpdateNotificationConsumer();
    registerBusinessActivityFeedConsumer();
    registerInterestScoreConsumer();
    registerCategoryInterestConsumer();
    registerBusinessAnalyticsConsumer();
    registerNotificationActionAttributionConsumer();
    businessEventDispatcherTimer = startBusinessEventDispatcher();
    startBusinessCreatedAnnouncementService();
    startProductCreatedAnnouncementService();
    metrics.setWorkerStatus('eventDispatcher', true);
  } else {
    structuredLogger.warn('Business event consumers are disabled. Set GOON_EVENT_ENGINE_ENABLED=true to process event-based notifications.');
  }
  startAppointmentReminderService();
  metrics.setWorkerStatus('appointmentReminders', true);
  startNotificationDigestService();
  metrics.setWorkerStatus('notificationDigest', true);
  startAdminCommunicationWorker();
  metrics.setWorkerStatus('adminCommunications', true);
  startRewardsMaintenanceService();
  startMarketplaceExpiryReminderService();
  metrics.setWorkerStatus('rewardsMaintenance', true);
  startMerchantCampaignWorker();
  metrics.setWorkerStatus('merchantCampaigns', true);
  stopMarketingAutomationWorker = startMarketingAutomationWorker();
  metrics.setWorkerStatus('marketingAutomation', true);
  try {
    registerOrderEventBridge();
  } catch (error) {
    structuredLogger.warn('Integration order event bridge skipped', { error: String(error?.message || error) });
  }
  stopWebhookWorker = startWebhookWorker();
  metrics.setWorkerStatus('webhooks', true);
  integrationMessageTimer = setInterval(() => {
    processMessageRetries({ limit: 20 }).catch(() => {});
  }, 30000);
  integrationMessageTimer.unref?.();
  metrics.setWorkerStatus('integrationMessages', true);
  if (String(process.env.ENTERPRISE_SNAPSHOT_WORKER_ENABLED || 'true').toLowerCase() !== 'false') {
    stopEnterpriseSnapshotWorker = enterpriseSnapshotWorker.start();
    metrics.setWorkerStatus('enterpriseSnapshots', true);
  }
}

async function shutdown(signal = 'SIGTERM', exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  structuredLogger.info('Shutdown started', { signal });
  stopKeepAlive();
  if (businessEventDispatcherTimer) {
    clearInterval(businessEventDispatcherTimer);
    businessEventDispatcherTimer = null;
  }
  stopAppointmentReminderService();
  stopNotificationDigestService();
  stopAdminCommunicationWorker();
  stopRewardsMaintenanceService();
  stopMarketplaceExpiryReminderService();
  stopMerchantCampaignWorker();
  if (stopMarketingAutomationWorker) {
    stopMarketingAutomationWorker();
    stopMarketingAutomationWorker = null;
  }
  if (stopWebhookWorker) {
    stopWebhookWorker();
    stopWebhookWorker = null;
  }
  if (stopEnterpriseSnapshotWorker) {
    stopEnterpriseSnapshotWorker();
    stopEnterpriseSnapshotWorker = null;
  }
  if (integrationMessageTimer) {
    clearInterval(integrationMessageTimer);
    integrationMessageTimer = null;
  }
  try {
    await meetingWorkerManager.stopWorkers();
  } catch (error) {
    structuredLogger.warn('Meeting workers stop failed', { error: String(error?.message || error) });
  }
  if (httpServer?.listening) {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 10000);
      timer.unref?.();
      httpServer.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  // Let the current event dispatch finish so MongoDB is not closed under it.
  try {
    await Promise.race([
      waitForBusinessEventIdle(),
      new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        timer.unref?.();
      }),
    ]);
  } catch (_) {}
  connectDB.markDatabaseClosing?.();
  try {
    await mongoose.connection.close(false);
  } catch (error) {
    structuredLogger.error('MongoDB close failed', { error: String(error?.message || error) });
  }
  structuredLogger.info('Shutdown complete', { signal });
  process.exitCode = exitCode;
  // Give stdout a moment to flush, then force exit if another handle remains.
  const forceExit = setTimeout(() => process.exit(exitCode), 5000);
  forceExit.unref?.();
}

const startServer = async () => {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    assertEncryptionConfigured();
    // The mobile app sends no Origin header, so an empty allowlist only blocks browsers.
    // Warn instead of refusing to start, so an API-only deploy still serves the app.
    if (!allowedOrigins().length) {
      structuredLogger.warn('CORS_ORIGINS is empty: browser requests will be rejected until web origins are set.');
    }
  }
  await connectDB();
  try {
    await gamificationConfigService.ensureDefaults();
  } catch (error) {
    structuredLogger.warn('Gamification defaults skipped', { error: String(error?.message || error) });
  }
  try {
    await aiEngine.ensureDefaults();
  } catch (error) {
    structuredLogger.warn('AI module defaults skipped', { error: String(error?.message || error) });
  }
  try {
    await ensureGrowthDefaults();
  } catch (error) {
    structuredLogger.warn('Growth defaults skipped', { error: String(error?.message || error) });
  }
  await syncBusinessModuleCatalog();
  await syncPermissionCatalog();
  await syncBusinessTypeCatalog();
  structuredLogger.info('MongoDB connected');

  httpServer = app.listen(PORT, () => {
    structuredLogger.info('Server running', { port: PORT, workers: WORKERS_ENABLED });
    // Start workers only once the port is bound, so a failed start never runs database ticks.
    startWorkers();
    // Keep the instance awake so push sends never hit a cold-start timeout.
    startKeepAlive();
  });
  httpServer.requestTimeout = 120000;
  httpServer.headersTimeout = 65000;
  httpServer.keepAliveTimeout = 65000;

  httpServer.on('error', (err) => {
    if (err?.code === 'EADDRINUSE') {
      structuredLogger.error(`Port ${PORT} is already in use. Stop the other process or change PORT in backend/.env.`);
      // Stop workers and MongoDB so a second server does not stay alive in the background.
      shutdown('EADDRINUSE', 1);
      return;
    }
    structuredLogger.error('Server start error', { error: String(err?.message || err) });
  });
  return httpServer;
};

process.on('SIGTERM', () => { shutdown('SIGTERM'); });
process.on('SIGINT', () => { shutdown('SIGINT'); });
process.on('unhandledRejection', (reason) => {
  structuredLogger.error('Unhandled promise rejection', { error: String(reason?.message || reason) });
});
process.on('uncaughtException', (error) => {
  metrics.increment('goon_process_crashes_total', { type: 'uncaught_exception' });
  structuredLogger.error('Uncaught exception', { error: String(error?.message || error) });
  shutdown('uncaughtException', 1);
});

module.exports = { app, startServer, shutdown };

if (require.main === module) {
  startServer().catch((err) => {
    structuredLogger.error('Fatal startup error', { error: String(err?.message || err) });
    process.exit(1);
  });
}
