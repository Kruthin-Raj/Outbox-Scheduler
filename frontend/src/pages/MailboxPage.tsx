import { CircleExclamationPoint, Clock, SearchX, Send } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { EmailRow } from '../components/emails/EmailRow'
import { MailboxToolbar, type FilterOption } from '../components/emails/MailboxToolbar'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { LoadingBlock } from '../components/ui/Spinner'
import { api, errorMessage } from '../lib/api'
import { useDebounced, useInterval } from '../lib/hooks'
import type { EmailPage, MailboxTab } from '../lib/types'

const PAGE_SIZE = 25

const FILTERS: Record<MailboxTab, FilterOption[]> = {
  scheduled: [
    { value: '', label: 'All scheduled' },
    { value: 'starred', label: 'Starred' },
  ],
  sent: [
    { value: '', label: 'All' },
    { value: 'sent', label: 'Sent only' },
    { value: 'failed', label: 'Failed only' },
    { value: 'starred', label: 'Starred' },
  ],
}

/** The Scheduled and Sent tabs: a searchable, paginated, auto-refreshing list. */
export function MailboxPage({ tab }: { tab: MailboxTab }) {
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<EmailPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const latest = useRef(0) // ignore responses to outdated requests
  const navigate = useNavigate()

  const load = useCallback(
    async (manual = false) => {
      const id = ++latest.current
      if (manual) setRefreshing(true)
      const params = new URLSearchParams({ tab, page: String(page), pageSize: String(PAGE_SIZE) })
      if (q) params.set('q', q)
      if (filter === 'starred') params.set('starred', 'true')
      else if (filter) params.set('status', filter)
      try {
        const res = await api<EmailPage>(`/emails?${params}`)
        if (id !== latest.current) return
        setData(res)
        setError(null)
      } catch (err) {
        if (id === latest.current) setError(errorMessage(err))
      } finally {
        if (manual) setRefreshing(false)
      }
    },
    [tab, page, q, filter],
  )

  useEffect(() => {
    void load()
  }, [load])
  // Statuses change in the background (scheduled -> sent), so keep the list fresh.
  useInterval(() => void load(), 4000)

  const onSearch = (value: string) => {
    setSearch(value)
    setPage(1)
  }
  const onFilter = (value: string) => {
    setFilter(value)
    setPage(1)
  }

  return (
    <div className="flex h-full flex-col">
      <MailboxToolbar
        search={search}
        onSearch={onSearch}
        filters={FILTERS[tab]}
        filter={filter}
        onFilter={onFilter}
        onRefresh={() => void load(true)}
        refreshing={refreshing}
        page={page}
        pageSize={PAGE_SIZE}
        total={data?.total ?? 0}
        onPage={setPage}
      />

      {q && data && (
        <p className="border-b border-neutral-100 px-4 py-1.5 text-xs text-neutral-500">
          {data.total} result{data.total === 1 ? '' : 's'} for "{q}"
          {data.searchEngine === 'elasticsearch' ? ' · Elasticsearch' : ' · database search'}
        </p>
      )}

      {error && data && (
        <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-1.5 text-xs text-red-700">
          Could not refresh: {error}
        </p>
      )}

      <div className="flex-1 overflow-y-auto">
        {!data && !error && <LoadingBlock label="Loading emails..." />}

        {!data && error && (
          <EmptyState
            icon={<CircleExclamationPoint className="size-5" />}
            title="Could not load emails"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load(true)}>
                Try again
              </Button>
            }
          />
        )}

        {data && data.items.length === 0 && (q || filter ? (
          <EmptyState
            icon={<SearchX className="size-5" />}
            title="No matching emails"
            description={q ? `Nothing in this tab matches "${q}".` : 'Nothing matches this filter.'}
          />
        ) : tab === 'scheduled' ? (
          <EmptyState
            icon={<Clock className="size-5" />}
            title="No scheduled emails"
            description="Emails you schedule appear here until they are sent."
            action={
              <Button variant="outline" size="sm" pill onClick={() => navigate('/compose')}>
                Compose
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Send className="size-5" />}
            title="No sent emails yet"
            description="Sent and failed emails appear here."
          />
        ))}

        {data && data.items.length > 0 && (
          <ul>
            {data.items.map((email) => (
              <EmailRow key={email.id} email={email} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
