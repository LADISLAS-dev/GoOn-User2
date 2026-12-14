const AUTOMATION_TYPES = {
  inactive: 'Clients inactifs',
  birthday: 'Anniversaire',
  vip: 'Clients VIP',
  abandoned_cart: 'Abandon de panier',
  lunch: 'Promotion déjeuner',
  weekend: 'Promotion week-end',
  new_customer: 'Nouveaux clients',
  custom: 'Personnalisée',
}

const STATUS_LABELS = {
  draft: 'Brouillon',
  scheduled: 'Programmée',
  approved: 'Approuvée',
  sending: 'Envoi en cours',
  sent: 'Envoyée',
  cancelled: 'Annulée',
  failed: 'Échec',
}

export function automationTypeLabel(value) {
  return AUTOMATION_TYPES[String(value || '').toLowerCase()] || 'Automatisation'
}

export function statusLabel(value) {
  return STATUS_LABELS[String(value || '').toLowerCase()] || 'Inconnu'
}

export function statusTone(value) {
  const status = String(value || '').toLowerCase()
  if (status === 'sent' || status === 'approved') return 'good'
  if (status === 'scheduled') return 'info'
  if (status === 'sending') return 'warning'
  if (status === 'failed') return 'danger'
  return 'neutral'
}

export function channelLabel(value) {
  const channel = String(value || '').toLowerCase()
  if (channel === 'email') return 'E-mail'
  if (channel === 'sms') return 'SMS'
  return 'Notification push'
}

export function entityLabel(value) {
  const labels = {
    products: 'Produits',
    customers: 'Clients',
    services: 'Services',
    orders: 'Commandes',
    rewards: 'Récompenses',
    campaigns: 'Campagnes',
    analytics: 'Analytics',
    crm: 'CRM',
  }
  return labels[String(value || '').toLowerCase()] || 'Données'
}

export function formatPercent(value, digits = 1) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${number.toFixed(digits).replace('.', ',')} %`
}

export function formatChange(value) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${number > 0 ? '+' : ''}${number.toFixed(1).replace('.', ',')} %`
}

export function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
}

export function shareLink(code) {
  const safe = String(code || '').trim().toUpperCase()
  return safe ? `goon://invite/${encodeURIComponent(safe)}` : ''
}

export function progressPercent(progress) {
  const value = Number(progress?.percent)
  if (Number.isFinite(value)) return Math.max(0, Math.min(100, value))
  const total = Number(progress?.total) || 0
  const done = Number(progress?.completed || 0) + Number(progress?.skipped || 0)
  return total ? Math.round((done / total) * 100) : 0
}

export function canSendAutomation(row) {
  return Boolean(row?.approvedAt) && ['approved', 'scheduled'].includes(String(row?.status || '').toLowerCase())
}

export function sortedAutomations(rows = []) {
  return [...(Array.isArray(rows) ? rows : [])].sort((left, right) => {
    const leftDate = Date.parse(left?.createdAt) || 0
    const rightDate = Date.parse(right?.createdAt) || 0
    return rightDate - leftDate
  })
}

export function exportFilename(entity, format) {
  return `goon-${entity || 'export'}-${new Date().toISOString().slice(0, 10)}.${format || 'csv'}`
}
