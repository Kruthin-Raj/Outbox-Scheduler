import { useRef, type ReactNode } from 'react'
import { useDismiss } from '../../lib/hooks'

interface PopoverProps {
  open: boolean
  onClose: () => void
  /** The element the panel hangs from (usually a button). */
  trigger: ReactNode
  children: ReactNode
  align?: 'left' | 'right'
  className?: string
}

/** A trigger plus a floating panel that closes on outside click or Escape. */
export function Popover({ open, onClose, trigger, children, align = 'left', className = '' }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, open, onClose)
  return (
    <div ref={ref} className="relative">
      {trigger}
      {open && (
        <div
          role="dialog"
          className={`absolute top-full z-30 mt-2 rounded-xl border border-neutral-200 bg-white shadow-lg ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${className}`}
        >
          {children}
        </div>
      )}
    </div>
  )
}
