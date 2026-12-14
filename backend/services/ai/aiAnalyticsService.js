'use strict';

const mongoose = require('mongoose');
const SalesOrder = require('../../models/SalesOrder');
const Appointment = require('../../models/Appointment');
const GoOnRewardRedemption = require('../../models/GoOnRewardRedemption');
const AIForecast = require('../../models/AIForecast');
const { salesPredictionService, forecastRevenue } = require('../salesPredictionService');
const { customerSegmentationService } = require('../customerSegmentationService');

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 90;
const HORIZON_DAYS = 30;

function dayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function startOfDay(value) {
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function addDays(value, days) {
  return new Date(startOfDay(value).getTime() + days * DAY_MS);
}

function dailyCounts(rows, field, start, end) {
  const totals = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = dayKey(row?.[field]);
    if (!key) continue;
    totals.set(key, (totals.get(key) || 0) + 1);
  }
  const history = [];
  for (let cursor = new Date(start); cursor <= end; cursor = addDays(cursor, 1)) {
    const key = dayKey(cursor);
    history.push({ day: key, revenueMinor: totals.get(key) || 0 });
  }
  return history;
}

function forecastCounts(history, days = HORIZON_DAYS) {
  const result = forecastRevenue({ history, days, startDate: addDays(new Date(), 1) });
  return {
    points: result.forecast.map((row) => ({
      day: row.day,
      value: row.predictedRevenueMinor,
      low: row.lowMinor,
      high: row.highMinor,
    })),
    confidence: result.confidence,
    trend: result.trend,
  };
}

function percentChange(current, previous) {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

async function buildAnalyticsForecasts({ companyId } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
    throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
  }
  const objectId = new mongoose.Types.ObjectId(String(companyId));
  const now = new Date();
  const since = startOfDay(addDays(now, -HISTORY_DAYS));
  const currentStart = new Date(now.getTime() - 30 * DAY_MS);
  const previousStart = new Date(now.getTime() - 60 * DAY_MS);

  const [revenue, orders, appointments, redemptions, segments] = await Promise.all([
    salesPredictionService.getForecast({ companyId, days: HORIZON_DAYS }),
    SalesOrder.find({ companyId: objectId, createdAt: { $gte: since }, status: { $ne: 'cancelled' } })
      .select('paidMinor paymentStatus createdAt')
      .limit(5000)
      .lean(),
    Appointment.find({ companyId: objectId, createdAt: { $gte: since }, status: { $in: ['accepted', 'completed'] } })
      .select('createdAt date')
      .limit(5000)
      .lean(),
    GoOnRewardRedemption.find({ companyId: objectId, status: 'redeemed', confirmedAt: { $gte: since } })
      .select('confirmedAt')
      .limit(5000)
      .lean(),
    customerSegmentationService.getSegments({ companyId }),
  ]);

  const paidOrders = orders.filter((row) => ['paid', 'partially_paid'].includes(String(row.paymentStatus || '')) || Number(row.paidMinor) > 0);
  const revenueBetween = (start, end) => paidOrders
    .filter((row) => {
      const at = new Date(row.createdAt).getTime();
      return at >= start.getTime() && at < end.getTime();
    })
    .reduce((total, row) => total + (Number(row.paidMinor) || 0), 0);
  const currentRevenue = revenueBetween(currentStart, now);
  const previousRevenue = revenueBetween(previousStart, currentStart);
  const currentOrders = paidOrders.filter((row) => new Date(row.createdAt) >= currentStart).length;
  const previousOrders = paidOrders.filter((row) => {
    const at = new Date(row.createdAt);
    return at >= previousStart && at < currentStart;
  }).length;
  const currentAppointments = appointments.filter((row) => new Date(row.createdAt) >= currentStart).length;
  const previousAppointments = appointments.filter((row) => {
    const at = new Date(row.createdAt);
    return at >= previousStart && at < currentStart;
  }).length;

  const footfallHistory = dailyCounts(appointments, 'date', since, startOfDay(now));
  const rewardHistory = dailyCounts(redemptions, 'confirmedAt', since, startOfDay(now));
  const footfall = forecastCounts(footfallHistory);
  const rewardUsage = forecastCounts(rewardHistory);
  const riskSegments = (segments.segments || []).filter((row) => ['a_risque', 'dormant'].includes(row.key));
  const riskCount = riskSegments.reduce((total, row) => total + Number(row.count || 0), 0);
  const churnRisk = segments.total ? Math.round((riskCount / segments.total) * 1000) / 10 : 0;
  const churnConfidence = Math.min(0.9, 0.35 + Math.min(0.5, segments.total / 100));

  const forecasts = [
    {
      metric: 'revenue',
      label: 'Ventes',
      horizonDays: HORIZON_DAYS,
      points: revenue.forecast.map((row) => ({ day: row.day, value: row.predictedRevenueMinor, low: row.lowMinor, high: row.highMinor })),
      confidence: revenue.confidence,
      factors: ['moyenne des 28 derniers jours', 'jour de la semaine', 'tendance récente'],
      method: revenue.method,
    },
    {
      metric: 'footfall',
      label: 'Fréquentation',
      horizonDays: HORIZON_DAYS,
      points: footfall.points,
      confidence: footfall.confidence,
      factors: ['rendez-vous acceptés ou terminés', 'jour de la semaine', 'tendance récente'],
      method: 'moving_average_weekday',
    },
    {
      metric: 'reward_usage',
      label: 'Utilisation des récompenses',
      horizonDays: HORIZON_DAYS,
      points: rewardUsage.points,
      confidence: rewardUsage.confidence,
      factors: ['récompenses utilisées', 'jour de la semaine', 'tendance récente'],
      method: 'moving_average_weekday',
    },
    {
      metric: 'churn_risk',
      label: 'Risque de perte client',
      horizonDays: 30,
      points: [],
      confidence: churnConfidence,
      factors: ['clients à risque', 'clients dormants', 'total clients'],
      method: 'rfm_segments',
      value: churnRisk,
    },
    {
      metric: 'growth',
      label: 'Croissance',
      horizonDays: HORIZON_DAYS,
      points: revenue.forecast.map((row) => ({ day: row.day, value: row.predictedRevenueMinor, low: row.lowMinor, high: row.highMinor })),
      confidence: revenue.confidence,
      factors: ['ventes payées', 'période précédente', 'tendance'],
      method: 'moving_average_weekday',
      value: percentChange(currentRevenue, previousRevenue),
    },
  ];

  const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
  for (const forecast of forecasts) {
    try {
      await AIForecast.findOneAndUpdate(
        { companyId, metric: forecast.metric, horizonDays: forecast.horizonDays },
        {
          $set: {
            points: forecast.points,
            confidence: forecast.confidence,
            factors: forecast.factors,
            method: forecast.method,
            computedAt: now,
            expiresAt,
          },
        },
        { upsert: true, new: true },
      );
    } catch {
      // Forecast persistence is best effort; the response still contains the result.
    }
  }

  return {
    version: 1,
    generatedAt: now,
    period: { days: HISTORY_DAYS, start: since, end: now },
    forecasts,
    churnRisk: {
      value: churnRisk,
      confidence: churnConfidence,
      segments: riskSegments,
      totalCustomers: segments.total,
    },
    comparisons: {
      revenue: { current: currentRevenue, previous: previousRevenue, changePercent: percentChange(currentRevenue, previousRevenue) },
      orders: { current: currentOrders, previous: previousOrders, changePercent: percentChange(currentOrders, previousOrders) },
      appointments: { current: currentAppointments, previous: previousAppointments, changePercent: percentChange(currentAppointments, previousAppointments) },
    },
    dataSources: ['sales_orders', 'appointments', 'redemptions', 'customers'],
    privacy: 'Prévisions calculées sur des agrégats. Aucune donnée personnelle client n’est utilisée.',
  };
}

module.exports = { buildAnalyticsForecasts, dailyCounts, forecastCounts, percentChange };
