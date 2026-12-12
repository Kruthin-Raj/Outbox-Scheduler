import { Link } from 'react-router-dom'
import type { EmailSummary } from '../../lib/types'
import { StarButton } from './StarButton'
import { StatusPill } from './StatusPill'

/** One line of the Scheduled / Sent list: recipient, status pill, subject - preview, star. */
export function EmailRow({ email }: { email: EmailSummary }) {
  return (
    <li className="flex h-12 items-center border-b border-neutral-100 pr-3 hover:bg-neutral-50">
      <Link to={`/emails/${email.id}`} className="flex h-full min-w-0 flex-1 items-center gap-4 pl-4 text-sm">
        <span className="w-44 shrink-0 truncate text-neutral-900" title={email.to}>
          <span className="text-neutral-500">To: </span>
          {email.to}
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <StatusPill email={email} />
          <span className="truncate">
            <span className="font-semibold text-neutral-900">{email.subject}</span>
            {email.preview && <span className="text-neutral-400"> - {email.preview.replace(/\s+/g, ' ')}</span>}
          </span>
        </span>
      </Link>
      <StarButton emailId={email.id} starred={email.starred} />
    </li>
  )
}
