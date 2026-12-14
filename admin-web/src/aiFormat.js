const MODULE_LABELS = {
  user_recommendations: 'Recommandations utilisateur',
  merchant_assistant: 'Assistant commerçant',
  campaign_generator: 'Générateur de campagnes',
  analytics_forecast: 'Prévisions analytics',
  gamification_suggestions: 'Suggestions gamification',
}

export function formatPercent(value, digits = 1) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${number.toFixed(digits).replace('.', ',')} %`
}

export function formatDuration(value) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) return '—'
  if (number < 1000) return `${Math.round(number)} ms`
  return `${(number / 1000).toFixed(1).replace('.', ',')} s`
}

export function moduleLabel(key, modules = []) {
  const row = (Array.isArray(modules) ? modules : []).find((module) => module.key === key)
  return row?.label || MODULE_LABELS[key] || key || '—'
}

export function jobTone(status) {
  if (status === 'completed') return 'good'
  if (status === 'failed') return 'attention'
  return ''
}

export function summarizeModules(modules = []) {
  const rows = Array.isArray(modules) ? modules : []
  const enabledKeys = rows.filter((row) => row.enabled !== false).map((row) => row.key)
  return {
    total: rows.length,
    enabled: enabledKeys.length,
    disabled: rows.length - enabledKeys.length,
    enabledKeys,
  }
}
