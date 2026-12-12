import { Check, ChevronLeft, ChevronRight, Funnel, RefreshCw, Search, X } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '../ui/IconButton'
import { Popover } from '../ui/Popover'

export interface FilterOption {
  value: string
  label: string
}

interface MailboxToolbarProps {
  search: string
  onSearch: (q: string) => void
  filters: FilterOption[]
  filter: string
  onFilter: (value: string) => void
  onRefresh: () => void
  refreshing: boolean
  page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
}

/** Search box, filter menu, refresh and pagination above the list. */
export function MailboxToolbar(props: MailboxToolbarProps) {
  const [filterOpen, setFilterOpen] = useState(false)
  const { page, pageSize, total } = props
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const active = props.filters.find((f) => f.value === props.filter)

  return (
    <div className="flex items-center gap-2 border-b border-dashed border-neutral-300 px-4 py-3">
      <label className="relative max-w-2xl flex-1">
        <span className="sr-only">Search emails</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400" />
        <input
          type="search"
          value={props.search}
          onChange={(e) => props.onSearch(e.target.value)}
          placeholder="Search"
          className="h-9 w-full rounded-full bg-neutral-100 pr-9 pl-9 text-sm outline-none placeholder:text-neutral-400 focus:ring-2 focus:ring-brand-600/30 [&::-webkit-search-cancel-button]:hidden"
        />
        {props.search && (
          <button
            onClick={() => props.onSearch('')}
            aria-label="Clear search"
            className="absolute top-1/2 right-3 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
          >
            <X className="size-4" />
          </button>
        )}
      </label>

      <Popover
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        className="w-44 p-1"
        trigger={
          <IconButton label={`Filter: ${active?.label ?? 'All'}`} active={props.filter !== ''} onClick={() => setFilterOpen((o) => !o)}>
            <Funnel className="size-4" />
          </IconButton>
        }
      >
        {props.filters.map((f) => (
          <button
            key={f.value}
            onClick={() => {
              props.onFilter(f.value)
              setFilterOpen(false)
            }}
            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100"
          >
            {f.label}
            {f.value === props.filter && <Check className="size-4 text-brand-600" />}
          </button>
        ))}
      </Popover>

      <IconButton label="Refresh" onClick={props.onRefresh}>
        <RefreshCw className={`size-4 ${props.refreshing ? 'animate-spin' : ''}`} />
      </IconButton>

      <div className="ml-auto flex items-center gap-1 text-xs text-neutral-500 tabular-nums">
        <span className="mr-1 whitespace-nowrap">
          {from}-{to} of {total}
        </span>
        <IconButton label="Previous page" disabled={page <= 1} onClick={() => props.onPage(page - 1)}>
          <ChevronLeft className="size-4" />
        </IconButton>
        <IconButton label="Next page" disabled={to >= total} onClick={() => props.onPage(page + 1)}>
          <ChevronRight className="size-4" />
        </IconButton>
      </div>
    </div>
  )
}
