import { useState } from 'react'
import { initials } from '../../lib/format'

interface AvatarProps {
  name: string
  src?: string | null
  size?: number
  className?: string
}

/** Profile picture, or the person's initials on a green circle when there is none. */
export function Avatar({ name, src, size = 32, className = '' }: AvatarProps) {
  const [broken, setBroken] = useState(false)
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.4) }
  if (src && !broken) {
    return (
      <img
        src={src}
        alt={name}
        style={style}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    )
  }
  return (
    <span
      aria-label={name}
      style={style}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-brand-500 font-semibold text-white ${className}`}
    >
      {initials(name)}
    </span>
  )
}
