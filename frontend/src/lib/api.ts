// Thin fetch wrapper: adds the JWT and turns error responses into ApiError.
const BASE = import.meta.env.VITE_API_URL ?? '/api'
const TOKEN_KEY = 'outbox_token'

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  details?: { field: string; message: string }[]
  constructor(status: number, message: string, details?: { field: string; message: string }[]) {
    super(message)
    this.status = status
    this.details = details
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = tokenStore.get()
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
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

// ---- Shared types (mirror the backend responses) ----
export type EmailStatus = 'scheduled' | 'sending' | 'sent' | 'failed' | 'cancelled'

export interface User {
  id: string
  name: string
  email: string
}

export interface EmailItem {
  id: string
  batchId: string
  to: string
  subject: string
  body: string
  status: EmailStatus
  scheduledAt: string
  deferredUntil: string | null
  sentAt: string | null
  previewUrl: string | null
  attempts: number
  error: string | null
  createdAt: string
}

export interface EmailPage {
  items: EmailItem[]
  total: number
  page: number
  pageSize: number
}

export interface Stats {
  counts: Record<EmailStatus, number>
  quota: { used: number; limit: number; resetsAt: string }
  queue: Record<string, number>
}
