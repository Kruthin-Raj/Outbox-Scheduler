import { Clock } from 'lucide-react'
import { useState } from 'react'
import { formatDateTime, toLocalInputValue } from '../../lib/format'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { Popover } from '../ui/Popover'

interface SendLaterPopoverProps {
  value: Date | null
  onChange: (value: Date | null) => void
}

function tomorrowAt(hours: number | null): Date {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  if (hours !== null) d.setHours(hours, 0, 0, 0)
  else d.setSeconds(0, 0)
  return d
}

const PRESETS: { label: string; make: () => Date }[] = [
  { label: 'Tomorrow', make: () => tomorrowAt(null) },
  { label: 'Tomorrow, 10:00 AM', make: () => tomorrowAt(10) },
  { label: 'Tomorrow, 11:00 AM', make: () => tomorrowAt(11) },
  { label: 'Tomorrow, 3:00 PM', make: () => tomorrowAt(15) },
]

/** Clock button + "Send Later" panel from the design: pick a start time or a quick option. */
export function SendLaterPopover({ value, onChange }: SendLaterPopoverProps) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  const openPanel = () => {
    setDraft(value ? toLocalInputValue(value) : '')
    setError(null)
    setOpen(true)
  }

  const done = () => {
    if (!draft) {
      onChange(null)
      setOpen(false)
      return
    }
    const d = new Date(draft)
    if (Number.isNaN(d.getTime())) return setError('Pick a valid date and time')
    if (d.getTime() < Date.now()) return setError('That time is in the past')
    onChange(d)
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      align="right"
      className="w-72 p-4"
      trigger={
        <IconButton label={value ? `Starts ${formatDateTime(value.toISOString())}` : 'Send later'} active={Boolean(value)} onClick={() => (open ? setOpen(false) : openPanel())}>
          <Clock className="size-4" />
        </IconButton>
      }
    >
      <p className="mb-3 text-sm font-medium text-neutral-900">Send Later</p>
      <label className="block">
        <span className="sr-only">Pick date &amp; time</span>
        <input
          type="datetime-local"
          value={draft}
          min={toLocalInputValue(new Date())}
          onChange={(e) => {
            setDraft(e.target.value)
            setError(null)
          }}
          className="h-9 w-full border-b border-neutral-200 text-sm text-neutral-700 outline-none focus:border-brand-600"
        />
      </label>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      <ul className="mt-3 space-y-0.5">
        {PRESETS.map((p) => (
          <li key={p.label}>
            <button
              type="button"
              onClick={() => {
                setDraft(toLocalInputValue(p.make()))
                setError(null)
              }}
              className="w-full rounded-md px-1 py-1.5 text-left text-sm text-neutral-700 hover:bg-neutral-100"
            >
              {p.label}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex items-center justify-end gap-2">
        {value && (
          <Button
            variant="ghost"
            size="sm"
            className="mr-auto"
            onClick={() => {
              onChange(null)
              setOpen(false)
            }}
          >
            Send now instead
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button variant="outline" size="sm" pill onClick={done}>
          Done
        </Button>
      </div>
    </Popover>
  )
}
