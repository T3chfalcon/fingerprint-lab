// Same-origin by default (Vite proxy in dev, FastAPI static mount in prod).
// Set VITE_API_BASE at build time to point the UI at a separate API origin.
export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

export function apiUrl(path) {
  return `${API_BASE}${path}`
}

async function handle(res) {
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail)
  }
  return res.json()
}

export async function apiGet(path, init = {}) {
  return handle(await fetch(apiUrl(path), { cache: 'no-store', ...init }))
}

export async function apiPost(path, body, init = {}) {
  return handle(
    await fetch(apiUrl(path), {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
      body: JSON.stringify(body),
      ...init,
    }),
  )
}
