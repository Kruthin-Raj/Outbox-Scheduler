const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

export const isEmail = (s: string) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s.trim())

/** Pull every email address out of free text or a CSV/TXT file, de-duplicated, lowercase. */
export function extractEmails(text: string): string[] {
  const matches = text.match(EMAIL_RE) ?? []
  return [...new Set(matches.map((m) => m.toLowerCase()))]
}

/** Merge new addresses into a list, keeping order and skipping duplicates. */
export function mergeEmails(current: string[], incoming: string[]): string[] {
  const seen = new Set(current)
  const merged = [...current]
  for (const e of incoming) {
    if (!seen.has(e)) {
      seen.add(e)
      merged.push(e)
    }
  }
  return merged
}
