export const API_BASE = (import.meta.env?.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '')

export async function apiRequest(path, { token, method = 'GET', body, signal } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    signal,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Erreur API (${response.status})`)
  }
  return payload
}

export async function tokenFor(user) {
  return user.getIdToken()
}

export function queryString(values) {
  const params = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, value)
  })
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function merchantPath(companyId, suffix = '') {
  return `/merchant/companies/${encodeURIComponent(companyId)}${suffix}`
}
