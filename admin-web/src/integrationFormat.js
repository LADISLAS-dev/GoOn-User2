export function deliveryTone(status) {
  if (status === 'delivered') return 'good'
  if (status === 'dead' || status === 'failed') return 'bad'
  if (status === 'retry' || status === 'pending' || status === 'delivering') return 'attention'
  return ''
}

export function applicationTone(status) {
  if (status === 'active') return 'good'
  if (status === 'revoked' || status === 'suspended') return 'bad'
  return ''
}

export function quotaPercent(used, limit) {
  const total = Number(limit)
  const current = Number(used)
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(current)) return 0
  return Math.max(0, Math.min(100, Math.round((current / total) * 100)))
}

export function eventLabel(value) {
  return String(value || '')
    .split('.')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' · ')
}
