import DOMPurify from 'dompurify'
import { ArrowLeft, ChevronDown, CircleExclamationPoint, ExternalLink, RotateCcw, Trash } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { StarButton } from '../components/emails/StarButton'
import { StatusPill } from '../components/emails/StatusPill'
import { Avatar } from '../components/ui/Avatar'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { IconButton } from '../components/ui/IconButton'
import { LoadingBlock } from '../components/ui/Spinner'
import { useToast } from '../components/ui/Toast'
import { api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dueAt, formatDateTime, relativeTime } from '../lib/format'
import { useInterval } from '../lib/hooks'
import { useStats } from '../lib/stats'
import type { EmailDetail } from '../lib/types'

export function EmailDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { user } = useAuth()
  const { refreshStats } = useStats()
  const [email, setEmail] = useState<EmailDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    api<{ email: EmailDetail }>(`/emails/${id}`)
      .then((r) => {
        setEmail(r.email)
        setError(null)
      })
      .catch((err) => setError(err instanceof ApiError && err.status === 404 ? 'This email does not exist.' : errorMessage(err)))
  }, [id])

  useEffect(load, [load])
  // While it is still pending, keep the status live.
  useInterval(() => {
    if (email && (email.status === 'scheduled' || email.status === 'sending')) load()
  }, 3000)

  const back = () => navigate(email?.status === 'sent' || email?.status === 'failed' ? '/sent' : '/scheduled')

  const act = async (action: 'cancel' | 'retry') => {
    if (!email) return
    if (action === 'cancel' && !window.confirm(`Cancel the email to ${email.to}? It will not be sent.`)) return
    setBusy(true)
    try {
      await api(`/emails/${email.id}/${action}`, { method: 'POST' })
      toast.success(action === 'cancel' ? 'Email cancelled.' : 'Email queued to send again.')
      refreshStats()
      if (action === 'cancel') navigate('/scheduled')
      else load()
    } catch (err) {
      toast.error(errorMessage(err))
      load()
    } finally {
      setBusy(false)
    }
  }

  if (error && !email) {
    return (
      <EmptyState
        icon={<CircleExclamationPoint className="size-5" />}
        title="Could not open this email"
        description={error}
        action={
          <Button variant="outline" size="sm" onClick={() => navigate('/scheduled')}>
            Back to Scheduled
          </Button>
        }
      />
    )
  }
  if (!email) return <LoadingBlock label="Loading email..." />

  const when = email.sentAt ?? dueAt(email)

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <header className="flex items-center gap-3 px-5 py-4">
        <IconButton label="Back" onClick={back}>
          <ArrowLeft className="size-5 text-neutral-800" />
        </IconButton>
        <h1 className="min-w-0 flex-1 truncate text-xl text-neutral-900">{email.subject}</h1>
        <div className="flex items-center gap-1">
          <StarButton emailId={email.id} starred={email.starred} />
          {email.status === 'scheduled' && (
            <IconButton label="Cancel this email" disabled={busy} onClick={() => void act('cancel')}>
              <Trash className="size-4" />
            </IconButton>
          )}
          {email.status === 'failed' && (
            <IconButton label="Retry sending" disabled={busy} onClick={() => void act('retry')}>
              <RotateCcw className="size-4" />
            </IconButton>
          )}
          <span className="mx-2 h-6 w-px bg-neutral-200" />
          {user && <Avatar name={user.name} src={user.avatarUrl} size={30} />}
        </div>
      </header>

      <article className="mx-auto w-full max-w-3xl px-6 pb-12">
        <div className="flex items-start gap-3">
          <Avatar name={user?.name ?? email.senderEmail} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">
              <span className="font-semibold text-neutral-900">{user?.name}</span>{' '}
              <span className="text-xs text-neutral-500">&lt;{email.senderEmail}&gt;</span>
            </p>
            <button
              onClick={() => setShowDetails((s) => !s)}
              aria-expanded={showDetails}
              className="flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800"
            >
              to {email.to}
              <ChevronDown className={`size-3 transition-transform ${showDetails ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="text-xs text-neutral-500" title={new Date(when).toString()}>
              {formatDateTime(when)}
            </span>
            <StatusPill email={email} />
          </div>
        </div>

        {showDetails && <DeliveryDetails email={email} />}

        <StatusNote email={email} />

        <div
          className="rich-content mt-6"
          // Sanitised: scripts, event handlers and other active content are removed.
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(email.bodyHtml) }}
        />
      </article>
    </div>
  )
}

function DeliveryDetails({ email }: { email: EmailDetail }) {
  const rows: [string, string][] = [
    ['From', email.senderEmail],
    ['To', email.to],
    ['Status', email.status],
    ['Scheduled for', formatDateTime(email.scheduledAt)],
    ...(email.deferredUntil ? ([['Moved by hourly limit to', formatDateTime(email.deferredUntil)]] as [string, string][]) : []),
    ['Sent at', formatDateTime(email.sentAt)],
    ['Attempts', String(email.attempts)],
    ['Campaign hourly limit', email.hourlyLimit ? `${email.hourlyLimit} / hour` : 'none'],
    ['Delay between emails', `${email.delaySeconds}s`],
  ]
  return (
    <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-neutral-500">{k}</dt>
          <dd className="text-neutral-800">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function StatusNote({ email }: { email: EmailDetail }) {
  if (email.status === 'sent' && email.previewUrl) {
    return (
      <a
        href={email.previewUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-700 hover:bg-brand-100"
      >
        Delivered to Ethereal - open the received message
        <ExternalLink className="size-3.5" />
      </a>
    )
  }
  if (email.status === 'failed') {
    return (
      <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
        Sending failed after {email.attempts} attempt{email.attempts === 1 ? '' : 's'}: {email.error ?? 'unknown error'}
      </p>
    )
  }
  if (email.status === 'scheduled' && email.deferredUntil) {
    return (
      <p className="mt-4 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800">
        An hourly sending limit was reached, so this email moved to the next hour window. It will send{' '}
        {relativeTime(email.deferredUntil)} ({formatDateTime(email.deferredUntil)}).
      </p>
    )
  }
  if (email.status === 'scheduled') {
    return (
      <p className="mt-4 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800">
        Scheduled to send {relativeTime(email.scheduledAt)}.
      </p>
    )
  }
  return null
}
