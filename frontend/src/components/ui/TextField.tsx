import { useId, type InputHTMLAttributes } from 'react'

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Visually hidden label (the design uses placeholders), still read by screen readers. */
  label: string
  error?: string
}

/** Grey filled input used on the login screen. */
export function TextField({ label, error, className = '', ...rest }: TextFieldProps) {
  const id = useId()
  return (
    <div className="w-full">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        placeholder={label}
        aria-invalid={Boolean(error)}
        className={`h-11 w-full rounded-lg bg-neutral-100 px-4 text-sm text-neutral-900 outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-brand-600/40 ${
          error ? 'ring-2 ring-red-300' : ''
        } ${className}`}
        {...rest}
      />
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  )
}
