'use strict';

const mongoose = require('mongoose');
const EnterpriseGoal = require('../../models/EnterpriseGoal');
const { GOAL_METRICS, GOAL_SCOPES, GOAL_STATUSES } = require('../../models/EnterpriseGoal');

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
}

function progressPercent(goal) {
  const target = Number(goal?.targetValue) || 0;
  const current = Number(goal?.currentValue) || 0;
  return target > 0 ? Math.round(clamp((current / target) * 100) * 10) / 10 : 0;
}

function normalizeGoalInput(input = {}, { partial = false } = {}) {
  const output = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  if (!partial || has('title')) {
    const title = String(input.title || '').trim();
    if (title.length < 2 || title.length > 120) throw invalid('Le titre doit contenir de 2 à 120 caractères.');
    output.title = title;
  }
  if (!partial || has('description')) output.description = String(input.description || '').trim().slice(0, 500);
  if (!partial || has('metric')) {
    const metric = String(input.metric || '').trim();
    if (!GOAL_METRICS.includes(metric)) throw invalid('Métrique d’objectif invalide.');
    output.metric = metric;
  }
  if (!partial || has('targetValue')) {
    const target = Number(input.targetValue);
    if (!Number.isFinite(target) || target <= 0) throw invalid('La cible doit être un nombre positif.');
    output.targetValue = target;
  }
  if (!partial || has('unit')) output.unit = String(input.unit || 'number').trim().slice(0, 24);
  if (!partial || has('deadline')) {
    if (input.deadline === null || input.deadline === undefined || input.deadline === '') output.deadline = null;
    else {
      const deadline = new Date(input.deadline);
      if (Number.isNaN(deadline.getTime())) throw invalid('Date limite invalide.');
      output.deadline = deadline;
    }
  }
  if (has('status')) {
    if (!GOAL_STATUSES.includes(input.status)) throw invalid('Statut d’objectif invalide.');
    output.status = input.status;
  }
  if (has('rewardPoints')) {
    const reward = Number(input.rewardPoints) || 0;
    if (reward < 0 || reward > 100000) throw invalid('Les points de récompense doivent être compris entre 0 et 100 000.');
    output.rewardPoints = reward;
  }
  if (has('notifyOnComplete')) output.notifyOnComplete = Boolean(input.notifyOnComplete);
  return output;
}

function metricValue(metric, metrics = {}) {
  const source = metrics.metrics ? { ...metrics, ...metrics.metrics } : metrics;
  const kpis = metrics.kpis || {};
  const values = {
    revenue: source.revenueMinor ?? kpis.revenueMinor,
    orders: source.orders ?? kpis.paidOrders,
    customers: source.customers ?? source.totalCustomers ?? kpis.customers,
    retention: source.retentionRate ?? source.returnRate ?? kpis.retentionRate,
    health_score: source.healthScore ?? metrics.healthScore,
    rewards: source.rewardsUsed ?? source.rewardRedemptions ?? kpis.rewardRedemptions,
    campaigns: source.campaignReach ?? kpis.campaignReach,
    appointments: source.appointments,
    lifetime_value: source.lifetimeValueMinor ?? kpis.lifetimeValueMinor,
  };
  const value = Number(values[metric]);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function applyProgress(goal, value, now = new Date()) {
  const next = {
    ...goal,
    currentValue: Math.max(0, Number(value) || 0),
    progressPercent: progressPercent({ ...goal, currentValue: Math.max(0, Number(value) || 0) }),
  };
  if (next.status === 'active' && next.progressPercent >= 100) {
    next.status = 'completed';
    next.completedAt = goal.completedAt || now;
  }
  return next;
}

function createEnterpriseGoalsService({ goals = EnterpriseGoal, now = () => new Date() } = {}) {
  return {
    async createGoal({ scope, subjectKey, actorId = null, input = {} }) {
      if (!GOAL_SCOPES.includes(scope)) throw invalid('Périmètre d’objectif invalide.');
      if (!String(subjectKey || '').trim()) throw invalid('Sujet d’objectif manquant.');
      const fields = normalizeGoalInput(input);
      const record = await goals.create({
        ...fields,
        scope,
        subjectKey: String(subjectKey).trim().slice(0, 80),
        createdBy: actorId,
        updatedBy: actorId,
      });
      const row = record.toObject ? record.toObject() : record;
      return { ...row, progressPercent: progressPercent(row) };
    },

    async listGoals({ scope, subjectKey, status = '' } = {}) {
      if (!GOAL_SCOPES.includes(scope)) throw invalid('Périmètre d’objectif invalide.');
      const filter = { scope, subjectKey: String(subjectKey).trim() };
      if (GOAL_STATUSES.includes(status)) filter.status = status;
      const rows = await goals.find(filter).sort({ status: 1, deadline: 1, createdAt: -1 }).limit(200).lean();
      return rows.map((row) => ({ ...row, progressPercent: progressPercent(row) }));
    },

    async updateGoal({ goalId, scope, subjectKey, actorId = null, input = {} } = {}) {
      if (!mongoose.Types.ObjectId.isValid(String(goalId))) throw invalid('Identifiant d’objectif invalide.');
      const existing = await goals.findOne({ _id: goalId, scope, subjectKey: String(subjectKey).trim() }).lean();
      if (!existing) throw invalid('Objectif introuvable.', 404);
      const fields = normalizeGoalInput(input, { partial: true });
      if (fields.status === 'active' && existing.status === 'completed') {
        fields.completedAt = null;
        fields.currentValue = 0;
      }
      if (fields.status === 'completed') fields.completedAt = existing.completedAt || now();
      const updated = await goals.findOneAndUpdate(
        { _id: goalId, scope, subjectKey: String(subjectKey).trim() },
        { $set: { ...fields, updatedBy: actorId } },
        { new: true, runValidators: true },
      ).lean();
      return { ...updated, progressPercent: progressPercent(updated) };
    },

    async syncGoals({ scope, subjectKey, metrics, actorId = null } = {}) {
      const rows = await goals.find({ scope, subjectKey: String(subjectKey).trim(), status: 'active' }).limit(200).lean();
      const updates = [];
      for (const goal of rows) {
        const value = metricValue(goal.metric, metrics);
        if (value === null) continue;
        const next = applyProgress(goal, value, now());
        const update = { currentValue: next.currentValue, updatedBy: actorId };
        if (next.status === 'completed') {
          update.status = 'completed';
          update.completedAt = next.completedAt;
        }
        await goals.updateOne({ _id: goal._id, status: 'active' }, { $set: update });
        updates.push({ goalId: goal._id, metric: goal.metric, currentValue: next.currentValue, progressPercent: next.progressPercent, completed: next.status === 'completed' });
      }
      return { updated: updates.length, completed: updates.filter((row) => row.completed).length, goals: updates };
    },
  };
}

const enterpriseGoalsService = createEnterpriseGoalsService();

module.exports = {
  applyProgress,
  createEnterpriseGoalsService,
  enterpriseGoalsService,
  metricValue,
  normalizeGoalInput,
  progressPercent,
};
