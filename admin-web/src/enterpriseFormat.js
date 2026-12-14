export function safeArray(value) {
  return Array.isArray(value) ? value : []
}

export function formatNumber(value, options = {}) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '0'
  return number.toLocaleString('fr-FR', options)
}

export function formatMoneyMinor(value, currency = 'USD') {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(number / 100)
  } catch {
    return `${(number / 100).toFixed(2)} ${currency}`
  }
}

export function formatPercent(value, digits = 1) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${number.toFixed(digits).replace('.', ',')} %`
}

export function formatSignedPercent(value, digits = 1) {
  if (value === null || value === undefined || value === '') return 'Pas de comparaison'
  const number = Number(value)
  if (!Number.isFinite(number)) return 'Pas de comparaison'
  return `${number > 0 ? '+' : ''}${formatPercent(number, digits)}`
}

export function healthTone(score) {
  const value = Number(score)
  if (!Number.isFinite(value)) return ''
  if (value >= 80) return 'good'
  if (value >= 40) return 'attention'
  return 'warning'
}

export function formatDay(value) {
  if (!value) return '—'
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
}

export function shortDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function metricValue(metric) {
  if (!metric) return '—'
  if (metric.value !== null && metric.value !== undefined) return metric.value
  return '—'
}
