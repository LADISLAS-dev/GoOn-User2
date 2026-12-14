'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildExecutiveKpis, buildHealthInput, computeFunnel, estimateMrr,
  fillDailySeries, percentChange, validateDays,
} = require('../services/enterprise/enterpriseMetricsService');
const { buildPlatformHealth, buildCampaignHealth, buildRewardHealth, buildAiHealth, gradeFor } = require('../services/enterprise/enterpriseHealthService');
const { buildCopilotResponse } = require('../services/enterprise/enterpriseCopilotService');
const { applyProgress, metricValue, normalizeGoalInput, progressPercent } = require('../services/enterprise/enterpriseGoalsService');
const { compare, evaluateConditions, normalizeAction, normalizeWorkflowInput, simulateActions } = require('../services/enterprise/enterpriseWorkflowService');
const { buildCsv, buildPdf, buildXls, exportDataset, overviewRows } = require('../services/enterprise/enterpriseExportService');
const { buildSimplePdf, toAscii } = require('../services/enterprise/simplePdf');

test('funnel et croissance sont bornés et explicables', () => {
  const funnel = computeFunnel({ users: 100, customers: 50, orders: 20, paidOrders: 10 });
  assert.equal(funnel[0].conversionFromStart, 100);
  assert.equal(funnel[2].conversionFromPrevious, 40);
  assert.equal(funnel[3].conversionFromStart, 10);
  assert.equal(percentChange(120, 100), 20);
  assert.equal(percentChange(100, 0), null);
  assert.equal(percentChange(80, 100), -20);
});

test('MRR et ARR utilisent les tarifs existants', () => {
  const mrr = estimateMrr([
    { plan: 'starter', billingCycle: 'monthly', status: 'active' },
    { plan: 'growth', billingCycle: 'yearly', status: 'active' },
    { plan: 'business', billingCycle: 'monthly', status: 'cancelled' },
  ], [{ plan: 'business', billingCycle: 'monthly', status: 'trialing' }]);
  assert.equal(mrr.activeSubscriptions, 3);
  assert.equal(mrr.mrrMinor, 999 + Math.round((1999 * 10) / 12) + 3999);
  assert.equal(mrr.arrMinor, mrr.mrrMinor * 12);
});

test('les séries quotidiennes sont complètes et sans trou', () => {
  const start = new Date('2026-01-01T00:00:00Z');
  const rows = fillDailySeries([{ _id: '2026-01-02', revenueMinor: 500, orders: 2 }], start, 3);
  assert.deepEqual(rows.map((row) => row.day), ['2026-01-01', '2026-01-02', '2026-01-03']);
  assert.equal(rows[1].revenueMinor, 500);
  assert.equal(rows[0].orders, 0);
  assert.throws(() => validateDays(14), /Fenêtre invalide/);
});

test('les KPI et le score plateforme restent dans les bornes', () => {
  const kpis = buildExecutiveKpis({
    revenueMinor: 100000, previousRevenueMinor: 80000, orders: 30, paidOrders: 20,
    buyers: 10, repeatBuyers: 4, users: 1000, mau: 200, dau: 50,
    totalCustomers: 100, newCustomers: 20, previousCustomers: 15,
    companies: 12, newCompanies: 3, previousCompanies: 2, inactiveUsers: 100,
    mrr: { mrrMinor: 5000, arrMinor: 60000, activeSubscriptions: 4 },
    campaigns: [{ stats: { sent: 100 } }], redemptions: 7, aiRecommendations: 3,
  });
  assert.equal(kpis.averageBasketMinor, 5000);
  assert.equal(kpis.retentionRate, 40);
  assert.equal(kpis.customerGrowthPercent, 33.3);
  const health = buildPlatformHealth(buildHealthInput(kpis));
  assert.ok(health.score >= 0 && health.score <= 100);
  assert.equal(health.factors.length, 5);
  assert.ok(health.explanation.length > 20);
  assert.equal(gradeFor(80).key, 'excellent');
});

test('santé campagne, récompense et IA fournit un score et une explication', () => {
  assert.equal(buildCampaignHealth({ targeted: 100, sent: 80, failed: 20 }).score, 80);
  assert.ok(buildRewardHealth({ redeemed: 10, capacity: 20, active: true }).score > 50);
  assert.ok(buildAiHealth({ acceptanceRate: 70, errors: 1, completedJobs: 9 }).score > 50);
});

test('le copilote propose sans jamais exécuter', () => {
  const response = buildCopilotResponse({
    role: 'admin',
    question: 'Pourquoi mon revenu baisse ?',
    overview: { kpis: { revenueMinor: 10000, revenueGrowthPercent: -12, paidOrders: 5, newCustomers: 2, campaignReach: 50 } },
    health: buildPlatformHealth({ growth: 40, retention: 50, monetization: 50, engagement: 50, acquisition: 50 }),
  });
  assert.equal(response.autoExecute, false);
  assert.equal(response.requiresConfirmation, true);
  assert.ok(response.answer.includes('12'));
  assert.ok(response.evidence.length >= 3);
  assert.ok(response.proposals.every((row) => row.executable === false && row.requiresConfirmation === true));
  const gold = buildCopilotResponse({ role: 'admin', question: 'Les Gold reviennent plus ?', overview: { kpis: {} } });
  assert.match(gold.answer, /pas mesuré|pas calculable|ne peux pas/);
});

test('objectifs : validation, progression et complétion', () => {
  assert.throws(() => normalizeGoalInput({ title: 'x', metric: 'revenue', targetValue: 10 }), /titre/);
  assert.throws(() => normalizeGoalInput({ title: 'Objectif', metric: 'unknown', targetValue: 10 }), /Métrique/);
  const goal = { title: 'CA', metric: 'revenue', targetValue: 100, currentValue: 0, status: 'active' };
  assert.equal(progressPercent(goal), 0);
  const half = applyProgress(goal, 50, new Date('2026-01-01'));
  assert.equal(half.progressPercent, 50);
  assert.equal(half.status, 'active');
  const done = applyProgress(goal, 100);
  assert.equal(done.status, 'completed');
  assert.equal(metricValue('revenue', { revenueMinor: 123 }), 123);
  assert.equal(metricValue('unknown', { revenueMinor: 123 }), null);
});

test('conditions de workflow avec opérateurs et données manquantes', () => {
  assert.equal(compare(5, 'gte', 3).matched, true);
  assert.equal(compare('Gold', 'eq', 'gold').matched, false);
  assert.equal(compare('Gold', 'contains', 'ol').matched, true);
  assert.equal(compare(undefined, 'eq', 'x').matched, false);
  const result = evaluateConditions([
    { field: 'segment', operator: 'eq', value: 'gold' },
    { field: 'days_since_purchase', operator: 'gte', value: 30 },
  ], { segment: 'gold', days_since_purchase: 31 });
  assert.equal(result.matched, true);
  assert.equal(result.rows.length, 2);
});

test('workflow : actions validées et simulation sans exécution', () => {
  assert.throws(() => normalizeAction({ type: 'delete_everything', title: 'x' }), /Action inconnue/);
  assert.throws(() => normalizeWorkflowInput({ name: 'Test', actions: [{ type: 'send_email' }] }), /titre/);
  const input = normalizeWorkflowInput({
    name: 'Relance Gold', status: 'draft',
    trigger: { type: 'inactivity' },
    conditions: [{ field: 'segment', operator: 'eq', value: 'gold' }],
    actions: [{ type: 'create_task', title: 'Appeler le client' }],
  });
  assert.equal(input.conditions.length, 1);
  const simulated = simulateActions(input.actions);
  assert.equal(simulated[0].wouldExecute, true);
  assert.equal(simulated[0].execution, 'immediate_after_confirmation');
});

test('exports CSV, XLS, PDF et JSON réels et téléchargeables', () => {
  const rows = [{ section: 'Test', label: 'Revenu, "brut"', value: 1200, detail: 'ligne' }];
  assert.match(buildCsv(rows), /"Revenu, ""brut"""/);
  assert.match(buildXls(rows), /<Workbook/);
  const pdf = buildPdf(rows, { title: 'Rapport' });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.toString('latin1'), /%%EOF/);
  const json = exportDataset({ format: 'json', rows, data: { ok: true } });
  assert.equal(JSON.parse(json.body.toString()).data.ok, true);
  assert.throws(() => exportDataset({ format: 'zip' }), /Format d’export invalide/);
  assert.match(toAscii('Résumé'), /Resume/);
});

test('PDF multi-pages et en-tête de rapport', () => {
  const lines = Array.from({ length: 120 }, (_, index) => `Ligne ${index}`);
  const buffer = buildSimplePdf({ title: 'GoOn', lines });
  const text = buffer.toString('latin1');
  assert.match(text, /\/Count 3/);
  assert.match(text, /Page 1\/3/);
  assert.match(text, /Page 3\/3/);
  assert.ok(buffer.length > 1000);
});

test('les lignes d’export executive exposent les ROI indisponibles', () => {
  const rows = overviewRows({
    generatedAt: new Date(), period: { days: 30 },
    kpis: { revenueMinor: 100, paidOrders: 2, mrrMinor: 10, arrMinor: 120 },
    roi: { campaigns: { value: null, reason: 'pas d’attribution' } },
    top: { businesses: [] }, forecasts: {},
  });
  assert.ok(rows.some((row) => row.section === 'ROI' && row.value === 'indisponible'));
  assert.ok(rows.some((row) => row.label.includes('MRR')));
});
