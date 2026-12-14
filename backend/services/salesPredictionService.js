const mongoose = require('mongoose');
const SalesOrder = require('../models/SalesOrder');
const Appointment = require('../models/Appointment');

const HISTORY_DAYS = 90;
const MAX_FORECAST_DAYS = 90;
const MAX_ROWS = 5000;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
}

function round(value) {
  return Math.round(Number(value) || 0);
}

function dayKey(date) {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return '';
  return value.toISOString().slice(0, 10);
}

function startOfDay(date) {
  const value = new Date(date);
  value.setUTCHours(0, 0, 0, 0);
  return value;
}

function addDays(date, days) {
  return new Date(startOfDay(date).getTime() + days * 24 * 60 * 60 * 1000);
}

function average(values) {
  const rows = (values || []).filter((value) => Number.isFinite(Number(value)));
  if (!rows.length) return 0;
  return rows.reduce((total, value) => total + Number(value), 0) / rows.length;
}

function standardDeviation(values) {
  const rows = (values || []).filter((value) => Number.isFinite(Number(value)));
  if (rows.length < 2) return 0;
  const mean = average(rows);
  return Math.sqrt(average(rows.map((value) => (Number(value) - mean) ** 2)));
}

function buildDailyRevenue(rows = [], { start, end } = {}) {
  const from = startOfDay(start || (rows[0]?.createdAt ?? new Date()));
  const to = startOfDay(end || new Date());
  const totals = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = dayKey(row?.createdAt);
    if (!key) continue;
    totals.set(key, (totals.get(key) || 0) + (Number(row.paidMinor) || 0));
  }
  const days = [];
  for (let cursor = new Date(from); cursor <= to; cursor = addDays(cursor, 1)) {
    const key = dayKey(cursor);
    days.push({ day: key, revenueMinor: round(totals.get(key) || 0) });
  }
  return days;
}

function weekdayFactors(history = []) {
  const totals = Array.from({ length: 7 }, () => ({ sum: 0, count: 0 }));
  for (const row of history) {
    const date = new Date(`${row.day}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) continue;
    const index = date.getUTCDay();
    totals[index].sum += Number(row.revenueMinor) || 0;
    totals[index].count += 1;
  }
  const overall = average(history.map((row) => row.revenueMinor));
  return totals.map((row) => {
    const weekdayAverage = row.count ? row.sum / row.count : 0;
    return overall > 0 && row.count ? clamp(weekdayAverage / overall, 0.5, 1.8) : 1;
  });
}

function calculateConfidence(history = []) {
  if (!history.length) return 0.3;
  const values = history.map((row) => Number(row.revenueMinor) || 0);
  const nonZero = values.filter((value) => value > 0).length;
  const coverage = values.length ? nonZero / values.length : 0;
  const mean = average(values);
  const variability = mean > 0 ? standardDeviation(values) / mean : 1;
  return Math.round(clamp(0.35 + coverage * 0.4 + (1 - Math.min(1, variability)) * 0.25, 0.3, 0.92) * 100) / 100;
}

function forecastRevenue({ history = [], days = 30, startDate } = {}) {
  const horizon = clamp(Math.round(Number(days) || 30), 1, MAX_FORECAST_DAYS);
  const recent = history.slice(-28).map((row) => Number(row.revenueMinor) || 0);
  const baseline = average(recent);
  const firstHalf = average(recent.slice(0, Math.max(1, Math.floor(recent.length / 2))));
  const secondHalf = average(recent.slice(Math.floor(recent.length / 2)));
  const trend = baseline > 0 && firstHalf > 0 ? clamp(secondHalf / firstHalf, 0.85, 1.15) : 1;
  const factors = weekdayFactors(history);
  const confidence = calculateConfidence(history);
  const spread = 0.22 + (1 - confidence) * 0.4;
  const forecast = [];
  const start = startOfDay(startDate || addDays(new Date(), 1));
  for (let index = 0; index < horizon; index += 1) {
    const date = addDays(start, index);
    const weekday = date.getUTCDay();
    const predicted = Math.max(0, round(baseline * factors[weekday] * trend));
    forecast.push({
      day: dayKey(date),
      predictedRevenueMinor: predicted,
      lowMinor: Math.max(0, round(predicted * (1 - spread))),
      highMinor: round(predicted * (1 + spread)),
    });
  }
  return { forecast, confidence, trend: Math.round(trend * 1000) / 1000 };
}

function createSalesPredictionService({
  salesOrders = SalesOrder,
  appointments = Appointment,
  now = () => new Date(),
} = {}) {
  return {
    async getForecast({ companyId, days = 30 } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(companyId))) {
        throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
      }
      const objectId = new mongoose.Types.ObjectId(String(companyId));
      const generatedAt = now();
      const start = startOfDay(addDays(generatedAt, -HISTORY_DAYS));
      const match = { companyId: objectId, createdAt: { $gte: start, $lte: generatedAt } };
      const [orderRows, appointmentRows] = await Promise.all([
        salesOrders.find({ ...match, status: { $ne: 'cancelled' } }).select('paidMinor createdAt').limit(MAX_ROWS).lean(),
        appointments.find({ ...match, status: { $in: ['accepted', 'completed'] } }).select('paidMinor createdAt').limit(MAX_ROWS).lean(),
      ]);
      const rows = [...orderRows, ...appointmentRows].filter((row) => Number(row.paidMinor) > 0);
      const history = buildDailyRevenue(rows, { start, end: startOfDay(generatedAt) });
      const result = forecastRevenue({ history, days, startDate: addDays(generatedAt, 1) });
      const revenueMinor = history.reduce((total, row) => total + row.revenueMinor, 0);
      return {
        simulated: true,
        version: 1,
        source: 'sales_prediction_v1',
        generatedAt,
        method: 'moving_average_weekday',
        confidence: result.confidence,
        historyDays: history.length,
        historyRevenueMinor: revenueMinor,
        averageDailyRevenueMinor: Math.round(revenueMinor / Math.max(1, history.length)),
        forecast: result.forecast,
      };
    },
  };
}

module.exports = {
  HISTORY_DAYS,
  MAX_FORECAST_DAYS,
  buildDailyRevenue,
  calculateConfidence,
  createSalesPredictionService,
  forecastRevenue,
  salesPredictionService: createSalesPredictionService(),
  weekdayFactors,
};
