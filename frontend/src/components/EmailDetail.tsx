import type { EmailItem } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { StatusBadge } from './StatusBadge'

/** Modal showing one email in full. */
export function EmailDetail({ email, onClose }: { email: EmailItem; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold break-words">{email.subject}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Close">
            ✕
          </button>
        </div>
        <dl className="mb-4 grid grid-cols-[7rem_1fr] gap-y-1 text-sm">
          <dt className="text-slate-500">To</dt>
          <dd>{email.to}</dd>
          <dt className="text-slate-500">Status</dt>
          <dd>
            <StatusBadge status={email.status} />
          </dd>
          <dt className="text-slate-500">Scheduled</dt>
          <dd>{formatDateTime(email.scheduledAt)}</dd>
          {email.deferredUntil && (
            <>
              <dt className="text-slate-500">Deferred to</dt>
              <dd>{formatDateTime(email.deferredUntil)} (hourly limit)</dd>
            </>
          )}
          <dt className="text-slate-500">Sent</dt>
          <dd>{formatDateTime(email.sentAt)}</dd>
          <dt className="text-slate-500">Attempts</dt>
          <dd>{email.attempts}</dd>
          {email.error && (
            <>
              <dt className="text-slate-500">Error</dt>
              <dd className="text-red-700">{email.error}</dd>
            </>
          )}
        </dl>
        <pre className="max-h-64 overflow-auto rounded bg-slate-50 p-3 font-sans text-sm whitespace-pre-wrap">
          {email.body}
        </pre>
        {email.previewUrl && (
          <a
            href={email.previewUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-block text-sm font-medium text-blue-600 hover:underline"
          >
            Open in Ethereal ↗
          </a>
        )}
      </div>
    </div>
  )
}
