const KEY_PATTERN = /^[a-z0-9_]{2,40}$/

export const GAMIFICATION_TABS = [
  { id: 'levels', label: 'Niveaux', singular: 'niveau' },
  { id: 'badges', label: 'Badges', singular: 'badge' },
  { id: 'missions', label: 'Missions', singular: 'mission' },
  { id: 'challenges', label: 'Défis', singular: 'défi' },
  { id: 'bonuses', label: 'Bonus', singular: 'bonus' },
  { id: 'seasons', label: 'Saisons', singular: 'saison' },
]

export function parseBenefits(value) {
  if (Array.isArray(value)) return value.map((entry) => String(entry).trim()).filter(Boolean)
  return String(value || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

export function toInteger(value, { min = 0, max = Number.MAX_SAFE_INTEGER, fallback = 0 } = {}) {
  if (value === '' || value === null || value === undefined) return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) throw new Error('La valeur doit être un nombre entier.')
  if (parsed < min || parsed > max) throw new Error(`La valeur doit être comprise entre ${min} et ${max}.`)
  return parsed
}

export function dateOrNull(value) {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) throw new Error('La date est invalide.')
  return parsed.toISOString()
}

export function validateDateRange(start, end) {
  if (!start || !end) return
  if (new Date(start).getTime() > new Date(end).getTime()) {
    throw new Error('La date de fin doit être après la date de début.')
  }
}

export function requireKey(value) {
  const key = String(value || '').trim().toLowerCase()
  if (!KEY_PATTERN.test(key)) {
    throw new Error('La clé doit contenir 2 à 40 caractères : lettres minuscules, chiffres et tiret bas.')
  }
  return key
}

function requireText(value, label, max = 120) {
  const text = String(value || '').trim()
  if (!text) throw new Error(`${label} est obligatoire.`)
  if (text.length > max) throw new Error(`${label} ne doit pas dépasser ${max} caractères.`)
  return text
}

function optionalText(value, max = 300) {
  return String(value || '').trim().slice(0, max)
}

/**
 * Builds the JSON body sent to /admin/gamification/*.
 * It is pure so the admin form can be tested without a browser.
 */
export function buildGamificationPayload(type, form = {}) {
  const key = requireKey(form.key)
  const name = requireText(form.name, 'Le nom', 100)
  const active = form.active !== false
  if (type === 'levels') {
    return {
      key,
      name,
      icon: optionalText(form.icon, 16) || '🌱',
      color: optionalText(form.color, 20) || '#6b7280',
      rank: toInteger(form.rank, { min: 1, max: 99, fallback: 1 }),
      threshold: toInteger(form.threshold, { min: 0, max: 10000000, fallback: 0 }),
      benefits: parseBenefits(form.benefits),
      active,
    }
  }
  if (type === 'badges') {
    return {
      key,
      name,
      description: optionalText(form.description),
      icon: optionalText(form.icon, 16) || '🏅',
      rarity: ['common', 'rare', 'epic', 'legendary'].includes(form.rarity) ? form.rarity : 'common',
      condition: {
        type: requireText(form.conditionType, 'Le type de condition', 40),
        target: toInteger(form.conditionTarget, { min: 1, max: 10000, fallback: 1 }),
      },
      pointsReward: toInteger(form.pointsReward, { min: 0, max: 10000, fallback: 0 }),
      sortOrder: toInteger(form.sortOrder, { min: 0, max: 9999, fallback: 0 }),
      active,
    }
  }
  if (type === 'missions') {
    const startsAt = dateOrNull(form.startsAt)
    const expiresAt = dateOrNull(form.expiresAt)
    validateDateRange(startsAt, expiresAt)
    return {
      key,
      name,
      description: optionalText(form.description),
      icon: optionalText(form.icon, 16) || '🎯',
      period: ['daily', 'weekly', 'monthly', 'seasonal'].includes(form.period) ? form.period : 'daily',
      objective: {
        type: requireText(form.objectiveType, 'Le type d’objectif', 40),
        target: toInteger(form.objectiveTarget, { min: 1, max: 10000, fallback: 1 }),
      },
      rewardPoints: toInteger(form.rewardPoints, { min: 1, max: 10000, fallback: 10 }),
      seasonKey: optionalText(form.seasonKey, 40),
      startsAt,
      expiresAt,
      sortOrder: toInteger(form.sortOrder, { min: 0, max: 9999, fallback: 0 }),
      active,
    }
  }
  if (type === 'challenges') {
    const startsAt = dateOrNull(form.startsAt)
    const expiresAt = dateOrNull(form.expiresAt)
    validateDateRange(startsAt, expiresAt)
    return {
      key,
      name,
      description: optionalText(form.description),
      icon: optionalText(form.icon, 16) || '🏆',
      scope: ['personal', 'city', 'neighborhood', 'merchant', 'friends'].includes(form.scope) ? form.scope : 'personal',
      objectiveType: ['visits', 'new_businesses', 'reviews'].includes(form.objectiveType) ? form.objectiveType : 'visits',
      target: toInteger(form.target, { min: 1, max: 10000, fallback: 1 }),
      companyId: optionalText(form.companyId, 40) || null,
      city: optionalText(form.city, 100),
      neighborhood: optionalText(form.neighborhood, 100),
      startsAt,
      expiresAt,
      rewardPoints: toInteger(form.rewardPoints, { min: 1, max: 10000, fallback: 50 }),
      active,
    }
  }
  if (type === 'bonuses') {
    return {
      key,
      name,
      description: optionalText(form.description),
      icon: optionalText(form.icon, 16) || '🔥',
      threshold: toInteger(form.threshold, { min: 1, max: 3650, fallback: 7 }),
      points: toInteger(form.points, { min: 1, max: 10000, fallback: 50 }),
      sortOrder: toInteger(form.sortOrder, { min: 0, max: 9999, fallback: 0 }),
      active,
    }
  }
  if (type === 'seasons') {
    const startsAt = dateOrNull(form.startsAt)
    const endsAt = dateOrNull(form.endsAt)
    if (!startsAt || !endsAt) throw new Error('Les dates de début et de fin sont obligatoires.')
    validateDateRange(startsAt, endsAt)
    return {
      key,
      name,
      description: optionalText(form.description),
      startsAt,
      endsAt,
      rewardMultiplier: Math.max(1, Math.min(5, Number(form.rewardMultiplier) || 1)),
      active,
    }
  }
  throw new Error('Type de règle inconnu.')
}

export function emptyForm(type) {
  if (type === 'levels') return { key: '', name: '', icon: '🌱', color: '#16a34a', rank: 1, threshold: 0, benefits: '', active: true }
  if (type === 'badges') return { key: '', name: '', description: '', icon: '🏅', rarity: 'common', conditionType: 'orders', conditionTarget: 1, pointsReward: 0, sortOrder: 0, active: true }
  if (type === 'missions') return { key: '', name: '', description: '', icon: '🎯', period: 'daily', objectiveType: 'visits', objectiveTarget: 1, rewardPoints: 10, seasonKey: '', startsAt: '', expiresAt: '', sortOrder: 0, active: true }
  if (type === 'challenges') return { key: '', name: '', description: '', icon: '🏆', scope: 'personal', objectiveType: 'new_businesses', target: 5, companyId: '', city: '', neighborhood: '', startsAt: '', expiresAt: '', rewardPoints: 50, active: true }
  if (type === 'bonuses') return { key: '', name: '', description: '', icon: '🔥', threshold: 7, points: 50, sortOrder: 0, active: true }
  if (type === 'seasons') return { key: '', name: '', description: '', startsAt: '', endsAt: '', rewardMultiplier: 1, active: true }
  throw new Error('Type de règle inconnu.')
}

export function formFromRow(type, row = {}) {
  if (type === 'levels') {
    return {
      key: row.key || '', name: row.name || '', icon: row.icon || '🌱', color: row.color || '#16a34a',
      rank: row.rank ?? 1, threshold: row.threshold ?? 0,
      benefits: Array.isArray(row.benefits) ? row.benefits.join(', ') : '',
      active: row.active !== false,
    }
  }
  if (type === 'badges') {
    return {
      key: row.key || '', name: row.name || '', description: row.description || '', icon: row.icon || '🏅',
      rarity: row.rarity || 'common', conditionType: row.condition?.type || 'orders',
      conditionTarget: row.condition?.target ?? 1, pointsReward: row.pointsReward ?? 0,
      sortOrder: row.sortOrder ?? 0, active: row.active !== false,
    }
  }
  if (type === 'missions') {
    return {
      key: row.key || '', name: row.name || '', description: row.description || '', icon: row.icon || '🎯',
      period: row.period || 'daily', objectiveType: row.objective?.type || 'visits',
      objectiveTarget: row.objective?.target ?? 1, rewardPoints: row.rewardPoints ?? 10,
      seasonKey: row.seasonKey || '', startsAt: dateInput(row.startsAt), expiresAt: dateInput(row.expiresAt),
      sortOrder: row.sortOrder ?? 0, active: row.active !== false,
    }
  }
  if (type === 'challenges') {
    return {
      key: row.key || '', name: row.name || '', description: row.description || '', icon: row.icon || '🏆',
      scope: row.scope || 'personal', objectiveType: row.objectiveType || 'new_businesses',
      target: row.target ?? 5, companyId: row.companyId ? String(row.companyId) : '',
      city: row.city || '', neighborhood: row.neighborhood || '',
      startsAt: dateInput(row.startsAt), expiresAt: dateInput(row.expiresAt),
      rewardPoints: row.rewardPoints ?? 50, active: row.active !== false,
    }
  }
  if (type === 'bonuses') {
    return {
      key: row.key || '', name: row.name || '', description: row.description || '', icon: row.icon || '🔥',
      threshold: row.threshold ?? 7, points: row.points ?? 50, sortOrder: row.sortOrder ?? 0, active: row.active !== false,
    }
  }
  if (type === 'seasons') {
    return {
      key: row.key || '', name: row.name || '', description: row.description || '',
      startsAt: dateInput(row.startsAt), endsAt: dateInput(row.endsAt),
      rewardMultiplier: row.rewardMultiplier ?? 1, active: row.active !== false,
    }
  }
  throw new Error('Type de règle inconnu.')
}

export function dateInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10)
}
