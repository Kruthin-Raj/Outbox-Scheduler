import { LoaderCircle } from 'lucide-react'

export function Spinner({ className = 'size-5' }: { className?: string }) {
  return <LoaderCircle aria-hidden className={`animate-spin ${className}`} />
}

/** Centered spinner with a label, for page/section loading states. */
export function LoadingBlock({ label = 'Loading...' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500">
      <Spinner className="size-4" />
      {label}
    </div>
  )
}
