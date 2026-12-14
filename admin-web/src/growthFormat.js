const AARRR_LABELS = {
  acquisition: 'Acquisition',
  activation: 'Activation',
  retention: 'Rétention',
  referral: 'Recommandation',
  revenue: 'Revenus',
}

export function formatMoneyMinor(value, currency = 'USD') {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: String(currency || 'USD').toUpperCase(),
      maximumFractionDigits: 2,
    }).format(number / 100)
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

export function comparisonTone(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number === 0) return 'neutral'
  return number > 0 ? 'positive' : 'negative'
}

export function aarrrRows(aarrr = {}) {
  return Object.entries(AARRR_LABELS).map(([key, label]) => {
    const row = aarrr?.[key] || {}
    return {
      key,
      label,
      value: row.value ?? null,
      unit: row.unit || '',
      comparison: row.comparison ?? null,
      description: row.label || label,
    }
  })
}

export function flagCounts(flags = []) {
  const rows = Array.isArray(flags) ? flags : []
  const enabled = rows.filter((flag) => flag.enabled === true).length
  return { total: rows.length, enabled, disabled: rows.length - enabled }
}

export function feedbackTone(status) {
  if (status === 'resolved') return 'good'
  if (status === 'planned') return 'warning'
  if (status === 'reviewing') return 'attention'
  if (status === 'closed') return ''
  return 'attention'
}
