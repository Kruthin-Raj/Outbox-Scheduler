import { useMemo, useState, type ChangeEvent, type SubmitEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, api } from '../lib/api'
import { extractEmails, formatDateTime, toLocalInputValue } from '../lib/format'

export function ComposePage() {
  const navigate = useNavigate()
  const [recipientsText, setRecipientsText] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [when, setWhen] = useState<'now' | 'later'>('later')
  const [sendAt, setSendAt] = useState(() => toLocalInputValue(new Date(Date.now() + 5 * 60_000)))
  const [intervalSeconds, setIntervalSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const recipients = useMemo(() => extractEmails(recipientsText), [recipientsText])

  // CSV / TXT upload: grab every email address in the file.
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const found = extractEmails(await file.text())
    setRecipientsText((prev) => [...new Set([...extractEmails(prev), ...found])].join('\n'))
    e.target.value = ''
  }

  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    setError(null)
    if (recipients.length === 0) return setError('Add at least one valid recipient email.')
    const scheduledAt = when === 'now' ? null : new Date(sendAt)
    if (scheduledAt && scheduledAt.getTime() < Date.now() - 60_000) return setError('Pick a time in the future.')

    setBusy(true)
    try {
      await api('/emails', {
        method: 'POST',
        body: { recipients, subject, body, scheduledAt: scheduledAt?.toISOString() ?? null, intervalSeconds },
      })
      navigate('/')
    } catch (err) {
      setError(
        err instanceof ApiError && err.details?.length
          ? err.details.map((d) => `${d.field}: ${d.message}`).join('. ')
          : err instanceof Error
            ? err.message
            : 'Failed to schedule',
      )
    } finally {
      setBusy(false)
    }
  }

  const start = when === 'now' ? new Date() : new Date(sendAt)
  const last = new Date(start.getTime() + Math.max(0, recipients.length - 1) * intervalSeconds * 1000)
  const input = 'w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none'

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold">Compose</h1>
      <form onSubmit={submit} className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-sm font-medium">Recipients</label>
            <label className="cursor-pointer text-sm text-blue-600 hover:underline">
              Upload CSV
              <input type="file" accept=".csv,.txt" className="hidden" onChange={onFile} />
            </label>
          </div>
          <textarea
            className={`${input} h-28 font-mono`}
            placeholder={'one@example.com\ntwo@example.com, three@example.com'}
            value={recipientsText}
            onChange={(e) => setRecipientsText(e.target.value)}
          />
          <p className="mt-1 text-xs text-slate-500">
            {recipients.length} valid recipient{recipients.length === 1 ? '' : 's'} (separate with commas, spaces or new
            lines; each gets their own email)
          </p>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Subject</label>
          <input className={input} value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={200} />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Message</label>
          <textarea className={`${input} h-40`} value={body} onChange={(e) => setBody(e.target.value)} required />
        </div>

        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-medium">When</legend>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" checked={when === 'now'} onChange={() => setWhen('now')} /> Send now
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={when === 'later'} onChange={() => setWhen('later')} /> Schedule
            </label>
          </div>
          {when === 'later' && (
            <input
              type="datetime-local"
              className={`${input} max-w-xs`}
              value={sendAt}
              min={toLocalInputValue(new Date())}
              onChange={(e) => setSendAt(e.target.value)}
              required
            />
          )}
          <div className="flex items-center gap-2 text-sm">
            <span>Gap between recipients</span>
            <input
              type="number"
              min={0}
              max={86400}
              className="w-24 rounded-md border border-slate-300 px-2 py-1"
              value={intervalSeconds}
              onChange={(e) => setIntervalSeconds(Math.max(0, Number(e.target.value) || 0))}
            />
            <span className="text-slate-500">seconds</span>
          </div>
          {recipients.length > 0 && !Number.isNaN(start.getTime()) && (
            <p className="text-xs text-slate-500">
              {recipients.length === 1 || intervalSeconds === 0
                ? `All ${recipients.length} will be queued for ${when === 'now' ? 'right now' : formatDateTime(start.toISOString())}.`
                : `First at ${formatDateTime(start.toISOString())}, last at ${formatDateTime(last.toISOString())}.`}{' '}
              The worker's rate limits may space them out further.
            </p>
          )}
        </fieldset>

        {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => navigate('/')} className="rounded-md px-4 py-2 text-sm hover:bg-slate-100">
            Cancel
          </button>
          <button
            disabled={busy}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            {busy ? 'Scheduling…' : when === 'now' ? 'Send now' : 'Schedule'}
          </button>
        </div>
      </form>
    </div>
  )
}
