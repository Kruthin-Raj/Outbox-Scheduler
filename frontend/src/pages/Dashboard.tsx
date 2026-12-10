import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmailDetail } from '../components/EmailDetail'
import { StatusBadge } from '../components/StatusBadge'
import { api, type EmailItem, type EmailPage, type Stats } from '../lib/api'
import { formatDateTime, relativeTime } from '../lib/format'

type Tab = 'scheduled' | 'sent' | 'failed' | 'cancelled'

const TABS: { key: Tab; label: string; statuses: string }[] = [
  { key: 'scheduled', label: 'Scheduled', statuses: 'scheduled,sending' },
  { key: 'sent', label: 'Sent', statuses: 'sent' },
  { key: 'failed', label: 'Failed', statuses: 'failed' },
  { key: 'cancelled', label: 'Cancelled', statuses: 'cancelled' },
]

const PAGE_SIZE = 15
const REFRESH_MS = 3000

export function DashboardPage() {
  const [tab, setTab] = useState<Tab>('scheduled')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [data, setData] = useState<EmailPage | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<EmailItem | null>(null)
  const [now, setNow] = useState(() => Date.now())

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(async () => {
    const statuses = TABS.find((t) => t.key === tab)!.statuses
    const params = new URLSearchParams({ status: statuses, page: String(page), pageSize: String(PAGE_SIZE) })
    if (query) params.set('q', query)
    try {
      const [list, s] = await Promise.all([api<EmailPage>(`/emails?${params}`), api<Stats>('/emails/stats')])
      setData(list)
      setStats(s)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load')
    }
  }, [tab, page, query])

  // Poll so the tables move on their own as the worker sends emails.
  useEffect(() => {
    load()
    const t = setInterval(() => {
      setNow(Date.now())
      load()
    }, REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  const action = async (id: string, kind: 'cancel' | 'retry') => {
    try {
      await api(`/emails/${id}/${kind}`, { method: 'POST' })
      await load()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Action failed')
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const c = stats?.counts

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Link to="/compose" className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">
          + Compose
        </Link>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Scheduled" value={c ? c.scheduled + c.sending : '–'} />
        <StatCard label="Sent" value={c?.sent ?? '–'} />
        <StatCard label="Failed" value={c?.failed ?? '–'} />
        <StatCard
          label="Sent this hour"
          value={stats ? `${stats.quota.used} / ${stats.quota.limit}` : '–'}
          hint={stats ? `limit resets ${relativeTime(stats.quota.resetsAt, now)}` : undefined}
        />
      </div>

      {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="rounded-lg border border-slate-200 bg-white">
        {/* Tabs + search */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => {
                setTab(t.key)
                setPage(1)
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                tab === t.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
              {c && (
                <span className="ml-1.5 opacity-70">
                  {t.key === 'scheduled' ? c.scheduled + c.sending : c[t.key]}
                </span>
              )}
            </button>
          ))}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recipient or subject"
            className="ml-auto w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm sm:w-64"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">To</th>
                <th className="px-4 py-2">Subject</th>
                {tab === 'sent' ? (
                  <>
                    <th className="px-4 py-2">Scheduled for</th>
                    <th className="px-4 py-2">Sent at</th>
                    <th className="px-4 py-2">Preview</th>
                  </>
                ) : tab === 'failed' ? (
                  <>
                    <th className="px-4 py-2">Error</th>
                    <th className="px-4 py-2">Attempts</th>
                    <th className="px-4 py-2" />
                  </>
                ) : (
                  <>
                    <th className="px-4 py-2">Send time</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2" />
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    No {tab} emails{query ? ' match your search' : ''}.
                  </td>
                </tr>
              )}
              {data?.items.map((e) => (
                <tr key={e.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSelected(e)}>
                  <td className="px-4 py-2 font-medium">{e.to}</td>
                  <td className="max-w-xs truncate px-4 py-2 text-slate-600">{e.subject}</td>
                  {tab === 'sent' ? (
                    <>
                      <td className="px-4 py-2 text-slate-500">{formatDateTime(e.scheduledAt)}</td>
                      <td className="px-4 py-2">{formatDateTime(e.sentAt)}</td>
                      <td className="px-4 py-2">
                        {e.previewUrl && (
                          <a
                            href={e.previewUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(ev) => ev.stopPropagation()}
                            className="text-blue-600 hover:underline"
                          >
                            View ↗
                          </a>
                        )}
                      </td>
                    </>
                  ) : tab === 'failed' ? (
                    <>
                      <td className="max-w-xs truncate px-4 py-2 text-red-700">{e.error}</td>
                      <td className="px-4 py-2">{e.attempts}</td>
                      <td className="px-4 py-2 text-right">
                        <RowButton onClick={() => action(e.id, 'retry')}>Retry</RowButton>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-2">
                        {formatDateTime(e.deferredUntil ?? e.scheduledAt)}
                        {tab === 'scheduled' && (
                          <span className="ml-2 text-xs text-slate-400">
                            {relativeTime(e.deferredUntil ?? e.scheduledAt, now)}
                          </span>
                        )}
                        {e.deferredUntil && (
                          <span className="ml-2 rounded bg-amber-50 px-1.5 text-xs text-amber-700">rate-limited</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <StatusBadge status={e.status} />
                      </td>
                      <td className="px-4 py-2 text-right">
                        {e.status === 'scheduled' && <RowButton onClick={() => action(e.id, 'cancel')}>Cancel</RowButton>}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-sm text-slate-500">
          <span>{data ? `${data.total} email${data.total === 1 ? '' : 's'}` : 'Loading…'}</span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              ‹ Prev
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              Next ›
            </button>
          </div>
        </div>
      </div>

      {selected && <EmailDetail email={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function StatCard({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-400">{hint}</div>}
    </div>
  )
}

function RowButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className="rounded border border-slate-300 px-2 py-1 text-xs font-medium hover:bg-slate-100"
    >
      {children}
    </button>
  )
}
