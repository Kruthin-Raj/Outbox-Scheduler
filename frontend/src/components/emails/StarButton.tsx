import { Star } from 'lucide-react'
import { useState, type MouseEvent } from 'react'
import { api, errorMessage } from '../../lib/api'
import { useToast } from '../ui/Toast'

interface StarButtonProps {
  emailId: string
  starred: boolean
  onChange?: (starred: boolean) => void
}

/** Star toggle with an optimistic update (rolls back if the request fails). */
export function StarButton({ emailId, starred, onChange }: StarButtonProps) {
  const toast = useToast()
  const [value, setValue] = useState(starred)
  const [prev, setPrev] = useState(starred)
  // Follow the server value when the list refreshes.
  if (prev !== starred) {
    setPrev(starred)
    setValue(starred)
  }

  const toggle = async (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const next = !value
    setValue(next)
    try {
      await api(`/emails/${emailId}`, { method: 'PATCH', body: { starred: next } })
      onChange?.(next)
    } catch (err) {
      setValue(!next)
      toast.error(errorMessage(err))
    }
  }

  return (
    <button
      onClick={toggle}
      aria-pressed={value}
      aria-label={value ? 'Unstar' : 'Star'}
      title={value ? 'Starred' : 'Star'}
      className="inline-flex size-7 items-center justify-center rounded-md text-neutral-300 hover:bg-neutral-100 hover:text-neutral-500"
    >
      <Star className={`size-4 ${value ? 'fill-amber-400 text-amber-400' : ''}`} />
    </button>
  )
}
