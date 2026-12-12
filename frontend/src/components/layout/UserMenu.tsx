import { ChevronDown, LogOut } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../../lib/auth'
import { Avatar } from '../ui/Avatar'
import { Popover } from '../ui/Popover'

/** The user card at the top of the sidebar: avatar, name, email and a logout menu. */
export function UserMenu() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  if (!user) return null

  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      className="w-full min-w-48 p-1"
      trigger={
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="menu"
          className="flex w-full items-center gap-2.5 rounded-xl bg-neutral-100 px-2.5 py-2 text-left hover:bg-neutral-200/70"
        >
          <Avatar name={user.name} src={user.avatarUrl} size={32} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-neutral-900">{user.name}</span>
            <span className="block truncate text-[11px] text-neutral-500">{user.email}</span>
          </span>
          <ChevronDown className={`size-4 shrink-0 text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      }
    >
      <button
        role="menuitem"
        onClick={logout}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-100"
      >
        <LogOut className="size-4" />
        Logout
      </button>
    </Popover>
  )
}
