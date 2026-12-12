import { Hash, Plug, Unplug } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, errorMessage } from '../../lib/api'
import type { SlackStatus } from '../../lib/types'
import { Button } from '../ui/Button'
import { Spinner } from '../ui/Spinner'
import { useToast } from '../ui/Toast'

/** "Connect Slack" card: where rate-limit alerts go. */
export function SlackCard() {
  const toast = useToast()
  const [status, setStatus] = useState<SlackStatus | null>(null)
  const [busy, setBusy] = useState<'connect' | 'disconnect' | 'test' | null>(null)

  const load = useCallback(() => {
    api<SlackStatus>('/integrations/slack')
      .then(setStatus)
      .catch(() => setStatus(null))
  }, [])
  useEffect(load, [load])

  const connect = async () => {
    setBusy('connect')
    try {
      const { url } = await api<{ url: string }>('/integrations/slack/connect', { method: 'POST' })
      window.location.assign(url) // off to Slack; it redirects back to /?slack=...
    } catch (err) {
      toast.error(errorMessage(err))
      setBusy(null)
    }
  }

  const disconnect = async () => {
    setBusy('disconnect')
    try {
      await api('/integrations/slack', { method: 'DELETE' })
      toast.info('Slack disconnected. Rate-limit alerts are off.')
      load()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const test = async () => {
    setBusy('test')
    try {
      await api('/integrations/slack/test', { method: 'POST' })
      toast.success('Test message sent to Slack.')
    } catch (err) {
      toast.error(errorMessage(err))
      load()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="rounded-xl border border-neutral-200 p-3">
      <div className="mb-2 flex items-center gap-2">
        <SlackMark />
        <span className="text-sm font-medium text-neutral-900">Slack alerts</span>
      </div>

      {!status ? (
        <div className="flex justify-center py-1 text-neutral-400">
          <Spinner className="size-4" />
        </div>
      ) : status.connected ? (
        <>
          <p className="mb-2 flex items-center gap-1 truncate text-xs text-neutral-600" title={status.teamName ?? undefined}>
            <Hash className="size-3 shrink-0" />
            <span className="truncate">
              {status.channel?.replace(/^#/, '') ?? 'channel'}
              {status.teamName ? ` · ${status.teamName}` : ''}
            </span>
          </p>
          <div className="flex gap-1.5">
            <Button size="sm" variant="ghost" className="flex-1 border border-neutral-200" loading={busy === 'test'} onClick={test}>
              Send test
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="border border-neutral-200"
              aria-label="Disconnect Slack"
              title="Disconnect Slack"
              loading={busy === 'disconnect'}
              icon={<Unplug className="size-3.5" />}
              onClick={disconnect}
            />
          </div>
        </>
      ) : (
        <>
          <p className="mb-2 text-xs text-neutral-500">Get a message when a sender hits its hourly limit.</p>
          <Button
            size="sm"
            variant="outline"
            className="w-full"
            icon={<Plug className="size-3.5" />}
            loading={busy === 'connect'}
            disabled={!status.configured}
            title={status.configured ? undefined : 'Set SLACK_CLIENT_ID and SLACK_CLIENT_SECRET on the server'}
            onClick={connect}
          >
            Connect Slack
          </Button>
          {!status.configured && <p className="mt-1.5 text-[11px] text-neutral-400">Not configured on the server.</p>}
        </>
      )}
    </div>
  )
}

/** Four-colour Slack-style mark (drawn here; icon packs no longer ship brand logos). */
function SlackMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <rect x="10" y="2" width="4" height="9" rx="2" fill="#36C5F0" />
      <rect x="13" y="10" width="9" height="4" rx="2" fill="#2EB67D" />
      <rect x="10" y="13" width="4" height="9" rx="2" fill="#ECB22E" />
      <rect x="2" y="10" width="9" height="4" rx="2" fill="#E01E5A" />
    </svg>
  )
}
