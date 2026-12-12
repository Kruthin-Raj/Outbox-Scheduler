import { Clock, LoaderCircle } from 'lucide-react'
import { dueAt, formatPillTime } from '../../lib/format'
import type { EmailSummary } from '../../lib/types'

const base = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium whitespace-nowrap'

/** The coloured label in each row: send time for scheduled emails, otherwise the status. */
export function StatusPill({ email }: { email: Pick<EmailSummary, 'status' | 'scheduledAt' | 'deferredUntil'> }) {
  switch (email.status) {
    case 'scheduled': {
      const deferred = Boolean(email.deferredUntil)
      return (
        <span
          className={`${base} border-orange-200 bg-orange-50 text-orange-700`}
          title={deferred ? 'Hourly limit reached: moved to the next hour window' : 'Scheduled'}
        >
          <Clock className="size-3" />
          {formatPillTime(dueAt(email))}
          {deferred && <span className="text-orange-500">· limit</span>}
        </span>
      )
    }
    case 'sending':
      return (
        <span className={`${base} border-sky-200 bg-sky-50 text-sky-700`}>
          <LoaderCircle className="size-3 animate-spin" />
          Sending
        </span>
      )
    case 'sent':
      return <span className={`${base} border-neutral-200 bg-neutral-100 text-neutral-600`}>Sent</span>
    case 'failed':
      return <span className={`${base} border-red-200 bg-red-50 text-red-700`}>Failed</span>
    case 'cancelled':
      return <span className={`${base} border-neutral-200 bg-white text-neutral-500`}>Cancelled</span>
  }
}
