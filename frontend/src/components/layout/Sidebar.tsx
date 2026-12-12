import { Clock, LayoutDashboard, Send, type LucideIcon } from 'lucide-react'
import { Link, NavLink } from 'react-router-dom'
import { BACKEND_ORIGIN } from '../../lib/api'
import { useStats } from '../../lib/stats'
import { SlackCard } from '../integrations/SlackCard'
import { Logo } from './Logo'
import { UserMenu } from './UserMenu'

interface NavItemProps {
  to: string
  icon: LucideIcon
  label: string
  count?: number
}

function NavItem({ to, icon: Icon, label, count }: NavItemProps) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
          isActive ? 'bg-brand-100 font-semibold text-neutral-900' : 'text-neutral-700 hover:bg-neutral-100'
        }`
      }
    >
      <Icon className="size-4" />
      <span className="flex-1">{label}</span>
      {count !== undefined && <span className="text-xs font-normal text-neutral-500 tabular-nums">{count}</span>}
    </NavLink>
  )
}

export function Sidebar() {
  const { stats } = useStats()
  const c = stats?.counts
  return (
    <aside className="flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-3 py-4">
      <Link to="/scheduled" className="px-1">
        <Logo />
      </Link>

      <UserMenu />

      <Link
        to="/compose"
        className="flex h-9 items-center justify-center rounded-full border border-brand-600 text-sm font-medium text-brand-700 hover:bg-brand-50"
      >
        Compose
      </Link>

      <nav aria-label="Mailboxes">
        <p className="mb-1 px-2.5 text-[11px] font-medium tracking-wide text-neutral-400 uppercase">Core</p>
        <NavItem to="/scheduled" icon={Clock} label="Scheduled" count={c ? c.scheduled + c.sending : undefined} />
        <NavItem to="/sent" icon={Send} label="Sent" count={c ? c.sent + c.failed : undefined} />
      </nav>

      <div className="mt-auto flex flex-col gap-3">
        <p className="px-2.5 text-[11px] font-medium tracking-wide text-neutral-400 uppercase">Integrations</p>
        <SlackCard />
        <a
          href={`${BACKEND_ORIGIN}/admin/queues`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100"
        >
          <LayoutDashboard className="size-4" />
          <span className="flex-1">Queue dashboard</span>
          <span aria-hidden className="text-xs text-neutral-400">↗</span>
        </a>
      </div>
    </aside>
  )
}
