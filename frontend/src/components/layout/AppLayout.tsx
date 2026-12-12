import { useEffect } from 'react'
import { Outlet, useSearchParams } from 'react-router-dom'
import { StatsProvider } from '../../lib/stats'
import { useToast } from '../ui/Toast'
import { Sidebar } from './Sidebar'

const SLACK_MESSAGES: Record<string, [kind: 'success' | 'error' | 'info', text: string]> = {
  connected: ['success', 'Slack connected. Rate-limit alerts will be posted to your channel.'],
  cancelled: ['info', 'Slack connection was cancelled.'],
  expired: ['error', 'The Slack connect link expired. Please try again.'],
  error: ['error', 'Could not connect Slack. Please try again.'],
}

/** Sidebar on the left, the current page on the right. */
export function AppLayout() {
  const [params, setParams] = useSearchParams()
  const toast = useToast()

  // Slack's OAuth flow comes back to /?slack=<result>.
  const slackResult = params.get('slack')
  useEffect(() => {
    if (!slackResult) return
    const [kind, text] = SLACK_MESSAGES[slackResult] ?? SLACK_MESSAGES.error!
    toast[kind](text)
    setParams(
      (p) => {
        p.delete('slack')
        return p
      },
      { replace: true },
    )
  }, [slackResult, setParams, toast])

  return (
    <StatsProvider>
      <div className="flex h-screen overflow-hidden bg-white">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-hidden border-l border-neutral-200">
          <Outlet />
        </main>
      </div>
    </StatsProvider>
  )
}
