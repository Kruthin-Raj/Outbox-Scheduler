import { ArrowLeft, Paperclip, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { RecipientInput } from '../components/compose/RecipientInput'
import { RichTextEditor } from '../components/compose/RichTextEditor'
import { SendLaterPopover } from '../components/compose/SendLaterPopover'
import { SenderSelect } from '../components/compose/SenderSelect'
import { Button } from '../components/ui/Button'
import { IconButton } from '../components/ui/IconButton'
import { Spinner } from '../components/ui/Spinner'
import { useToast } from '../components/ui/Toast'
import { api, ApiError, errorMessage } from '../lib/api'
import { formatDateTime, formatPillTime } from '../lib/format'
import { useStats } from '../lib/stats'
import type { ScheduleRequest, ScheduleResponse, SendersResponse } from '../lib/types'

const MAX_RECIPIENTS = 5000

type Errors = Partial<Record<'senderId' | 'recipients' | 'subject' | 'bodyHtml' | 'delaySeconds' | 'hourlyLimit' | 'startAt', string>>

// DOMParser builds an inert document (no scripts run, no images load).
const plainText = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? ''

export function ComposePage() {
  const navigate = useNavigate()
  const toast = useToast()
  const { refreshStats } = useStats()

  const [senders, setSenders] = useState<SendersResponse | null>(null)
  const [sendersError, setSendersError] = useState<string | null>(null)
  const [senderId, setSenderId] = useState('')
  const [recipients, setRecipients] = useState<string[]>([])
  const [upload, setUpload] = useState<{ fileName: string; found: number; added: number } | null>(null)
  const [subject, setSubject] = useState('')
  const [bodyHtml, setBodyHtml] = useState('')
  const [delay, setDelay] = useState('')
  const [hourlyLimit, setHourlyLimit] = useState('')
  const [startAt, setStartAt] = useState<Date | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    api<SendersResponse>('/senders')
      .then((r) => {
        setSenders(r)
        setSenderId((id) => id || r.senders[0]?.id || '')
      })
      .catch((err) => setSendersError(errorMessage(err)))
  }, [])

  const clearError = (field: keyof Errors) => setErrors((e) => ({ ...e, [field]: undefined }))

  const validate = (): Errors => {
    const e: Errors = {}
    if (!senderId) e.senderId = 'Choose a sender'
    if (recipients.length === 0) e.recipients = 'Add at least one recipient'
    if (!subject.trim()) e.subject = 'Subject is required'
    if (!plainText(bodyHtml)) e.bodyHtml = 'Write a message'
    if (delay && !(Number.isInteger(Number(delay)) && Number(delay) >= 0 && Number(delay) <= 86_400)) {
      e.delaySeconds = 'Whole seconds between 0 and 86400'
    }
    if (hourlyLimit && !(Number.isInteger(Number(hourlyLimit)) && Number(hourlyLimit) >= 1)) {
      e.hourlyLimit = 'Whole number, at least 1'
    }
    if (startAt && startAt.getTime() < Date.now() - 60_000) e.startAt = 'Start time is in the past'
    return e
  }

  const submit = async () => {
    const found = validate()
    setErrors(found)
    if (Object.values(found).some(Boolean)) return

    const body: ScheduleRequest = {
      senderId,
      recipients,
      subject: subject.trim(),
      bodyHtml,
      startAt: startAt ? startAt.toISOString() : null,
      delaySeconds: delay ? Number(delay) : 0,
      hourlyLimit: hourlyLimit ? Number(hourlyLimit) : null,
    }
    setSubmitting(true)
    try {
      const res = await api<ScheduleResponse>('/emails', { method: 'POST', body })
      toast.success(
        `Scheduled ${res.count} email${res.count === 1 ? '' : 's'}` +
          (startAt ? `, starting ${formatDateTime(res.firstSendAt)}.` : '. Sending now.'),
      )
      refreshStats()
      navigate('/scheduled')
    } catch (err) {
      if (err instanceof ApiError && err.details?.length) {
        const next: Errors = {}
        for (const d of err.details) {
          const field = d.field.split('.')[0] as keyof Errors
          next[field] ??= d.message
        }
        setErrors(next)
      }
      toast.error(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const delaySeconds = delay ? Number(delay) || 0 : 0
  const firstSend = startAt ?? null
  const lastSend =
    recipients.length > 1 && delaySeconds > 0
      ? new Date((startAt?.getTime() ?? Date.now()) + (recipients.length - 1) * delaySeconds * 1000)
      : null

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <header className="sticky top-0 z-20 flex items-center gap-3 bg-white px-5 py-4">
        <IconButton label="Back" onClick={() => navigate(-1)}>
          <ArrowLeft className="size-5 text-neutral-800" />
        </IconButton>
        <h1 className="flex-1 text-xl text-neutral-900">Compose New Email</h1>
        {startAt && (
          <span className="inline-flex h-7 items-center gap-1 rounded-full border border-orange-200 bg-orange-50 pr-1 pl-2.5 text-xs text-orange-700">
            Starts {formatPillTime(startAt.toISOString())}
            <button
              aria-label="Send now instead"
              onClick={() => setStartAt(null)}
              className="rounded-full p-0.5 hover:bg-orange-100"
            >
              <X className="size-3" />
            </button>
          </span>
        )}
        <IconButton label="Attachments are not supported in this version" disabled>
          <Paperclip className="size-4" />
        </IconButton>
        <SendLaterPopover
          value={startAt}
          onChange={(d) => {
            setStartAt(d)
            clearError('startAt')
          }}
        />
        <Button variant="outline" pill loading={submitting} onClick={() => void submit()} className="min-w-24">
          {startAt ? 'Send Later' : 'Send'}
        </Button>
      </header>

      <div className="mx-auto w-full max-w-4xl px-6 pb-12">
        <Row label="From" error={errors.senderId ?? sendersError ?? undefined}>
          {senders ? (
            senders.senders.length ? (
              <SenderSelect
                senders={senders.senders}
                value={senderId}
                onChange={setSenderId}
                hourlyLimit={senders.hourlyLimitPerSender}
              />
            ) : (
              <span className="text-sm text-neutral-500">No sender accounts yet - start the worker so it can register them.</span>
            )
          ) : sendersError ? null : (
            <Spinner className="size-4 text-neutral-400" />
          )}
        </Row>

        <Row label="To" border error={errors.recipients}>
          <RecipientInput
            recipients={recipients}
            max={MAX_RECIPIENTS}
            onChange={(list) => {
              setRecipients(list)
              clearError('recipients')
            }}
            onUpload={(info) => {
              setUpload(info)
              toast.success(`${info.found} email address${info.found === 1 ? '' : 'es'} detected in ${info.fileName}`)
            }}
            onError={(m) => toast.error(m)}
          />
        </Row>
        {(recipients.length > 0 || upload) && (
          <p className="-mt-1 mb-2 pl-24 text-xs text-neutral-500">
            {recipients.length} recipient{recipients.length === 1 ? '' : 's'}
            {upload && ` · ${upload.found} detected in ${upload.fileName} (${upload.added} new)`}
          </p>
        )}

        <Row label="Subject" border error={errors.subject}>
          <input
            aria-label="Subject"
            value={subject}
            maxLength={200}
            onChange={(e) => {
              setSubject(e.target.value)
              clearError('subject')
            }}
            placeholder="Subject"
            className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-neutral-400"
          />
        </Row>

        <div className="flex flex-wrap items-start gap-x-8 gap-y-2 py-3">
          <SmallNumber
            label="Delay between 2 emails"
            unit="sec"
            value={delay}
            error={errors.delaySeconds}
            onChange={(v) => {
              setDelay(v)
              clearError('delaySeconds')
            }}
          />
          <SmallNumber
            label="Hourly Limit"
            unit="/ hour"
            value={hourlyLimit}
            error={errors.hourlyLimit}
            onChange={(v) => {
              setHourlyLimit(v)
              clearError('hourlyLimit')
            }}
          />
          {errors.startAt && <p className="text-xs text-red-600">{errors.startAt}</p>}
        </div>

        <RichTextEditor
          invalid={Boolean(errors.bodyHtml)}
          onChange={(html) => {
            setBodyHtml(html)
            clearError('bodyHtml')
          }}
        />
        {errors.bodyHtml && <p className="mt-1 text-xs text-red-600">{errors.bodyHtml}</p>}

        {recipients.length > 0 && (
          <p className="mt-3 text-xs text-neutral-500">
            {firstSend ? `First email ${formatDateTime(firstSend.toISOString())}` : 'First email right away'}
            {lastSend && `, last one around ${formatDateTime(lastSend.toISOString())}`}
            {hourlyLimit && ` · at most ${hourlyLimit} per hour (extra emails wait for the next hour)`}
            {senders && ` · sender limit ${senders.hourlyLimitPerSender}/hour`}
          </p>
        )}
      </div>
    </div>
  )
}

function Row({ label, children, border = false, error }: { label: string; children: ReactNode; border?: boolean; error?: string }) {
  return (
    <div className={`py-2 ${border ? 'border-b border-neutral-200' : ''}`}>
      <div className="flex items-start gap-4">
        <span className="w-20 shrink-0 pt-2 text-sm text-neutral-700">{label}</span>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {error && <p className="mt-1 pl-24 text-xs text-red-600">{error}</p>}
    </div>
  )
}

function SmallNumber(props: { label: string; unit: string; value: string; error?: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center gap-2 text-sm text-neutral-700">
        {props.label}
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder="00"
          className={`h-9 w-16 rounded-lg border px-2 text-sm outline-none placeholder:text-neutral-400 focus:border-brand-600 ${
            props.error ? 'border-red-300' : 'border-neutral-200'
          }`}
        />
        <span className="text-xs text-neutral-400">{props.unit}</span>
      </span>
      {props.error && <span className="text-xs text-red-600">{props.error}</span>}
    </label>
  )
}
