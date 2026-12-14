const LEVEL_LABELS = {
  explorer: 'Explorer',
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
}

export const KPI_LABELS = [
  'Clients engagés',
  'Clients Gold',
  'Clients Platinum',
  'Badges obtenus',
  'Missions terminées',
  'Récompenses utilisées',
]

export function displayPercent(value) {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return '—'
  return `${parsed.toFixed(1).replace('.', ',')} %`
}

export function levelLabel(level) {
  if (!level) return '—'
  if (typeof level === 'string') return LEVEL_LABELS[level.toLowerCase()] || level
  return level.name || LEVEL_LABELS[String(level.key || '').toLowerCase()] || String(level.key || '—')
}

export function normalizeLevels(input) {
  if (Array.isArray(input)) {
    return input.map((row) => ({
      key: String(row.key || row.levelKey || row.level || '').toLowerCase(),
      name: levelLabel(row),
      color: row.color || '#6b7280',
      icon: row.icon || '•',
      count: Number(row.count ?? row.clients ?? row.value ?? 0) || 0,
    })).filter((row) => row.key || row.name !== '—')
  }
  if (input && typeof input === 'object') {
    return Object.entries(input).map(([key, value]) => ({
      key: key.toLowerCase(),
      name: levelLabel(key),
      color: '#6b7280',
      icon: '•',
      count: Number(value) || 0,
    }))
  }
  return []
}

export function normalizeBadges(input) {
  if (Array.isArray(input)) {
    return input.map((row) => ({
      key: String(row.key || row.name || ''),
      name: row.name || row.key || 'Badge',
      icon: row.icon || '🏅',
      rarity: row.rarity || 'common',
      count: Number(row.count ?? row.earned ?? row.value ?? 0) || 0,
    })).filter((row) => row.key)
  }
  if (input && typeof input === 'object') {
    return Object.entries(input).map(([key, value]) => ({
      key,
      name: key,
      icon: '🏅',
      rarity: 'common',
      count: Number(value) || 0,
    }))
  }
  return []
}

export function normalizeClients(input) {
  if (!Array.isArray(input)) return []
  return input.map((row) => ({
    id: String(row.userId || row._id || row.id || row.name || ''),
    name: row.name || row.clientName || row.customerName || 'Client',
    levelKey: String(row.levelKey || row.level?.key || '').toLowerCase(),
    levelName: levelLabel(row.levelName || row.level || row.levelKey),
    levelColor: row.levelColor || row.level?.color || '#6b7280',
    badges: Number(row.badgesCount ?? row.badges ?? row.badgeCount ?? 0) || 0,
    missions: Number(row.missionsCount ?? row.missions ?? row.missionCount ?? 0) || 0,
  })).filter((row) => row.id || row.name)
}

export function percentOf(count, total) {
  const safeTotal = Number(total)
  const safeCount = Number(count)
  if (!Number.isFinite(safeTotal) || safeTotal <= 0 || !Number.isFinite(safeCount)) return 0
  return Math.max(0, Math.min(100, Math.round((safeCount / safeTotal) * 100)))
}
