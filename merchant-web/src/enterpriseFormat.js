const CONDITION_LABELS = {
  segment: 'Segment',
  days_since_purchase: 'Jours depuis le dernier achat',
  lifetime_points: 'Points cumulés',
  total_orders: 'Nombre de commandes',
  health_score: 'Score de santé',
  city: 'Ville',
  reward_redemptions: 'Récompenses utilisées',
  average_basket_minor: 'Panier moyen (centimes)',
}

const OPERATOR_LABELS = {
  eq: 'égal à',
  neq: 'différent de',
  gte: 'supérieur ou égal à',
  lte: 'inférieur ou égal à',
  gt: 'supérieur à',
  lt: 'inférieur à',
  in: 'parmi',
  contains: 'contient',
}

const ACTION_LABELS = {
  create_task: 'Créer une tâche',
  notify_merchant: 'Notifier le commerçant',
  send_notification: 'Envoyer une notification',
  send_campaign: 'Envoyer une campagne',
  create_coupon: 'Créer un coupon',
  send_email: 'Envoyer un e-mail',
  send_sms: 'Envoyer un SMS',
  wait: 'Attendre',
}

const STATUS_LABELS = {
  draft: 'Brouillon',
  active: 'Actif',
  paused: 'En pause',
  simulated: 'Simulé',
  executed: 'Exécuté',
  partial: 'Partiel',
  failed: 'Échec',
  skipped: 'Ignoré',
}

const FIELD_TYPES = {
  segment: 'text',
  days_since_purchase: 'number',
  lifetime_points: 'number',
  total_orders: 'number',
  health_score: 'number',
  city: 'text',
  reward_redemptions: 'number',
  average_basket_minor: 'number',
}

export const CONDITION_FIELDS = Object.keys(CONDITION_LABELS)
export const OPERATORS = Object.keys(OPERATOR_LABELS)
export const ACTION_TYPES = Object.keys(ACTION_LABELS)
export const TRIGGER_TYPES = ['manual', 'inactivity', 'segment', 'health_drop', 'goal_reached', 'schedule']

export function conditionFieldLabel(value) {
  return CONDITION_LABELS[value] || 'Condition'
}

export function operatorLabel(value) {
  return OPERATOR_LABELS[value] || '—'
}

export function actionTypeLabel(value) {
  return ACTION_LABELS[value] || 'Action'
}

export function workflowStatusLabel(value) {
  return STATUS_LABELS[value] || 'Inconnu'
}

export function workflowStatusTone(value) {
  const status = String(value || '')
  if (status === 'active' || status === 'executed') return 'good'
  if (status === 'partial' || status === 'paused') return 'warning'
  if (status === 'failed') return 'danger'
  if (status === 'simulated') return 'info'
  return 'neutral'
}

export function isNumericField(field) {
  return FIELD_TYPES[field] === 'number'
}

export function parseConditionValue(field, value) {
  if (isNumericField(field)) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return String(value ?? '').trim()
}

export function conditionSummary(conditions = []) {
  if (!Array.isArray(conditions) || !conditions.length) return 'Aucune condition : toutes les cibles.'
  return conditions.map((row) => `${conditionFieldLabel(row.field)} ${operatorLabel(row.operator)} ${Array.isArray(row.value) ? row.value.join(', ') : row.value}`).join(' ET ')
}

export function goalProgress(goal) {
  if (Number.isFinite(Number(goal?.progressPercent))) return Math.max(0, Math.min(100, Number(goal.progressPercent)))
  const target = Number(goal?.targetValue) || 0
  const current = Number(goal?.currentValue) || 0
  return target > 0 ? Math.max(0, Math.min(100, Math.round((current / target) * 1000) / 10)) : 0
}

export function goalMetricLabel(metric) {
  const labels = {
    revenue: 'Revenu',
    orders: 'Commandes',
    customers: 'Clients',
    retention: 'Rétention',
    health_score: 'Santé',
    rewards: 'Récompenses utilisées',
    campaigns: 'Portée des campagnes',
    appointments: 'Rendez-vous',
    lifetime_value: 'Valeur client',
    custom: 'Personnalisé',
  }
  return labels[metric] || 'Objectif'
}

export function goalTone(goal) {
  if (goal?.status === 'completed') return 'good'
  const progress = goalProgress(goal)
  if (progress >= 80) return 'info'
  if (progress < 30) return 'warning'
  return 'neutral'
}

export function canRunWorkflow(workflow) {
  return Boolean(workflow?._id) && workflow?.status === 'active' && Array.isArray(workflow.actions) && workflow.actions.length > 0
}

export function isQueuedAction(type) {
  return !['create_task', 'notify_merchant', 'send_notification', 'wait'].includes(String(type || ''))
}

export function newIdempotencyKey(prefix = 'wf', now = Date.now(), random = Math.random()) {
  const safe = String(prefix || 'wf').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'wf'
  return `${safe}-${now}-${String(random).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}`
}

export function forecastPoints(forecast) {
  const points = Array.isArray(forecast?.points) ? forecast.points : []
  return points.map((row) => ({ day: row.day, value: Number(row.value) || 0, low: Number(row.low) || 0, high: Number(row.high) || 0 }))
}

export function forecastSummary(forecast) {
  const points = forecastPoints(forecast)
  const total = points.reduce((sum, row) => sum + row.value, 0)
  const low = points.reduce((sum, row) => sum + row.low, 0)
  const high = points.reduce((sum, row) => sum + row.high, 0)
  return { total, low, high, confidence: Number(forecast?.confidence) || 0, days: points.length }
}

export function buildWorkflowPayload(form = {}) {
  return {
    name: String(form.name || '').trim(),
    description: String(form.description || '').trim(),
    status: ['draft', 'active', 'paused'].includes(form.status) ? form.status : 'draft',
    trigger: { type: form.triggerType || 'manual', config: form.triggerConfig || {} },
    conditions: (form.conditions || []).map((row) => ({
      field: row.field,
      operator: row.operator,
      value: parseConditionValue(row.field, row.value),
    })),
    actions: (form.actions || []).map((row) => ({
      type: row.type,
      title: String(row.title || '').trim(),
      message: String(row.message || '').trim(),
      delayMinutes: Math.max(0, Number(row.delayMinutes) || 0),
    })),
    approvalRequired: true,
  }
}

export function validateWorkflowForm(form = {}) {
  if (String(form.name || '').trim().length < 2) return 'Le nom du workflow est requis.'
  if (!Array.isArray(form.actions) || !form.actions.length) return 'Ajoutez au moins une action.'
  const missing = form.actions.find((row) => row.type !== 'wait' && !String(row.title || '').trim())
  if (missing) return 'Chaque action doit avoir un titre.'
  return ''
}
