export const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '')

export async function apiRequest(path, { token, method = 'GET', body, signal, assistanceSessionId } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    signal,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(assistanceSessionId ? { 'X-Admin-Assistance-Session': assistanceSessionId } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Erreur API (${response.status})`)
  }
  return payload
}

export async function downloadApiFile(path, { token, signal } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw new Error(payload.error || payload.message || `Erreur API (${response.status})`)
  }
  return { blob: await response.blob(), contentType: response.headers.get('content-type') || 'application/octet-stream' }
}

export async function uploadAttachment(path, { token, file, signal, fieldName = 'file' } = {}) {
  const formData = new FormData()
  formData.append(fieldName, file)
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  })

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Erreur API (${response.status})`)
  }
  return payload
}

export function queryString(values) {
  const params = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, value)
  })
  const query = params.toString()
  return query ? `?${query}` : ''
}
