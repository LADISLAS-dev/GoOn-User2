export function confidencePercent(value) {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return '—'
  const percent = parsed <= 1 ? parsed * 100 : parsed
  return `${Math.max(0, Math.min(100, percent)).toFixed(0)} %`
}

export function severityTone(severity) {
  const value = String(severity || '').toLowerCase()
  if (['positive', 'good', 'success'].includes(value)) return 'good'
  if (['warning', 'warn'].includes(value)) return 'warning'
  if (['critical', 'danger', 'error'].includes(value)) return 'danger'
  return 'info'
}

export function formatChange(value) {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return '—'
  const sign = parsed > 0 ? '+' : ''
  return `${sign}${parsed.toFixed(1).replace('.', ',')} %`
}

export function campaignTypeLabel(type) {
  const labels = {
    inactive: 'Clients inactifs',
    lunch: 'Promotion déjeuner',
    weekend: 'Promotion week-end',
    birthday: 'Anniversaire',
    new: 'Nouveaux clients',
    vip: 'Clients VIP',
  }
  return labels[String(type || '').toLowerCase()] || 'Campagne IA'
}

export function groupForecasts(forecasts = []) {
  return (Array.isArray(forecasts) ? forecasts : [])
    .filter((forecast) => forecast && forecast.metric)
    .map((forecast) => ({
      ...forecast,
      points: Array.isArray(forecast.points) ? forecast.points : [],
      factors: Array.isArray(forecast.factors) ? forecast.factors : [],
    }))
}
