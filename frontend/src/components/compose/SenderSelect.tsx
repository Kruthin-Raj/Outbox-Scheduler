import { ChevronDown } from 'lucide-react'
import type { Sender } from '../../lib/types'

interface SenderSelectProps {
  senders: Sender[]
  value: string
  onChange: (id: string) => void
  hourlyLimit: number
}

/** "From" dropdown: which Ethereal sender account sends this campaign. */
export function SenderSelect({ senders, value, onChange, hourlyLimit }: SenderSelectProps) {
  const current = senders.find((s) => s.id === value)
  return (
    <div className="flex items-center gap-3">
      <div className="relative">
        <select
          aria-label="From"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 appearance-none rounded-lg bg-neutral-100 pr-8 pl-3 text-sm text-neutral-900 outline-none focus:ring-2 focus:ring-brand-600/30"
        >
          {senders.map((s) => (
            <option key={s.id} value={s.id}>
              {s.email}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-neutral-500" />
      </div>
      {current && (
        <span className="text-xs text-neutral-500 tabular-nums">
          {current.usedThisHour}/{hourlyLimit} sent this hour
        </span>
      )}
    </div>
  )
}
