import { Upload, X } from 'lucide-react'
import { useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react'
import { extractEmails, mergeEmails } from '../../lib/recipients'

interface RecipientInputProps {
  recipients: string[]
  onChange: (list: string[]) => void
  /** Called after a CSV/TXT upload with how many addresses it contained. */
  onUpload: (info: { fileName: string; found: number; added: number }) => void
  onError: (message: string) => void
  max: number
}

const COLLAPSED_CHIPS = 3

/**
 * The "To" field: typed or pasted addresses become chips (Enter, comma, space or Tab),
 * and "Upload List" reads every email address out of a CSV or text file.
 */
export function RecipientInput({ recipients, onChange, onUpload, onError, max }: RecipientInputProps) {
  const [draft, setDraft] = useState('')
  const [focused, setFocused] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  /** Returns how many new addresses were added, or null if the list would be too long. */
  const add = (incoming: string[]): number | null => {
    const merged = mergeEmails(recipients, incoming)
    if (merged.length > max) {
      onError(`At most ${max} recipients per campaign (this would make ${merged.length})`)
      return null
    }
    onChange(merged)
    return merged.length - recipients.length
  }

  const commit = () => {
    const text = draft.trim()
    if (!text) return
    const found = extractEmails(text)
    if (found.length === 0) {
      onError(`"${text}" is not a valid email address`)
      return
    }
    if (add(found) !== null) setDraft('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (['Enter', ',', ';', ' ', 'Tab'].includes(e.key) && draft.trim()) {
      e.preventDefault()
      commit()
    } else if (e.key === 'Backspace' && !draft && recipients.length) {
      onChange(recipients.slice(0, -1))
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const found = extractEmails(e.clipboardData.getData('text'))
    if (found.length > 1) {
      e.preventDefault()
      add(found)
    }
  }

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // allow choosing the same file again
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      onError('That file is too large (max 5 MB)')
      return
    }
    const found = extractEmails(await file.text())
    if (found.length === 0) {
      onError(`No email addresses found in ${file.name}`)
      return
    }
    const added = add(found)
    if (added !== null) onUpload({ fileName: file.name, found: found.length, added })
  }

  const showAll = focused || expanded || recipients.length <= COLLAPSED_CHIPS
  const visible = showAll ? recipients : recipients.slice(0, COLLAPSED_CHIPS)
  const hidden = recipients.length - visible.length

  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <div
        className="flex max-h-40 min-h-9 min-w-0 flex-1 cursor-text flex-wrap items-center gap-1.5 overflow-y-auto py-1"
        onClick={() => inputRef.current?.focus()}
      >
        {visible.map((r) => (
          <span
            key={r}
            className="group inline-flex h-6 items-center gap-1 rounded-full border border-brand-600/70 bg-brand-50 pr-1 pl-2.5 text-xs text-neutral-800"
          >
            {r}
            <button
              type="button"
              aria-label={`Remove ${r}`}
              onClick={(e) => {
                e.stopPropagation()
                onChange(recipients.filter((x) => x !== r))
              }}
              className="rounded-full p-0.5 text-neutral-400 hover:bg-brand-100 hover:text-neutral-800"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {hidden > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setExpanded(true)
            }}
            className="inline-flex h-6 items-center rounded-full border border-brand-600/70 bg-brand-50 px-2.5 text-xs font-medium text-neutral-800"
          >
            +{hidden}
          </button>
        )}
        <input
          ref={inputRef}
          type="text"
          inputMode="email"
          aria-label="Recipients"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            commit()
          }}
          placeholder={recipients.length ? '' : 'recipient@example.com'}
          className="h-7 min-w-40 flex-1 bg-transparent text-sm outline-none placeholder:text-neutral-400"
        />
      </div>
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="mt-1.5 inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-600"
      >
        <Upload className="size-4" />
        Upload List
      </button>
      <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={onFile} />
    </div>
  )
}
