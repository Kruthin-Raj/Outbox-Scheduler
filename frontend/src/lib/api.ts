import type { FieldError } from './types'

// When the frontend is hosted separately (e.g. Vercel), VITE_API_URL points at the
// backend, e.g. https://outbox-api.example.com/api. Locally Vite proxies /api.
export const API_BASE = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/+$/, '')
/** Backend origin (for links that are not under /api, like the queue dashboard). */
export const BACKEND_ORIGIN = API_BASE.replace(/\/api$/, '')

const TOKEN_KEY = 'outbox_token'

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  details?: FieldError[]
  constructor(status: number, message: string, details?: FieldError[]) {
    super(message)
    this.status = status
    this.details = details
  }
}

/** Thin fetch wrapper: adds the JWT, sends/parses JSON and turns errors into ApiError. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = tokenStore.get()
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the backend running?')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) window.dispatchEvent(new Event('auth:expired'))
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`, data.details)
  }
  return data as T
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong')
