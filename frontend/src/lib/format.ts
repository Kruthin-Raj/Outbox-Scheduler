/** "Tue 9:15:12 AM" - used in the Scheduled list pills (as in the design). */
export function formatPillTime(iso: string): string {
  const d = new Date(iso)
  const sameDay = d.toDateString() === new Date().toDateString()
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })
  if (sameDay) return `Today ${time}`
  const withinWeek = Math.abs(d.getTime() - Date.now()) < 6 * 86_400_000
  const day = withinWeek
    ? d.toLocaleDateString('en-US', { weekday: 'short' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${day} ${time}`
}

/** "Nov 3, 10:23 AM" - used on the email detail page. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** "in 5m", "3h ago", ... */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const diff = new Date(iso).getTime() - now
  const abs = Math.abs(diff)
  const units: [number, string][] = [
    [86_400_000, 'd'],
    [3_600_000, 'h'],
    [60_000, 'm'],
    [1000, 's'],
  ]
  for (const [ms, label] of units) {
    if (abs >= ms) {
      const n = Math.floor(abs / ms)
      return diff > 0 ? `in ${n}${label}` : `${n}${label} ago`
    }
  }
  return diff > 0 ? 'in a moment' : 'just now'
}

/** Value for <input type="datetime-local"> in the user's local time. */
export function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** When an email will actually go out (a rate-limit deferral overrides the original time). */
export function dueAt(e: { scheduledAt: string; deferredUntil: string | null }): string {
  return e.deferredUntil && new Date(e.deferredUntil) > new Date(e.scheduledAt) ? e.deferredUntil : e.scheduledAt
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('') || '?'
