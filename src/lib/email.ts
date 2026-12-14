/**
 * Email normalization + hashing helpers shared by import, matching and
 * duplicate detection. Pure functions — no I/O.
 */

/** Lowercase + trim an email address. */
export function normalizeEmail(raw: string | undefined | null): string {
  return (raw ?? '').trim().toLowerCase()
}

/** Strip common reply prefixes (Re:, Fwd:, FW:, Aw: etc). */
export function baseSubject(subject: string): string {
  return subject
    .trim()
    .replace(/^\s*(re|fwd|fw|aw|antwort|sv)\s*:\s*/i, '')
    .trim()
}

/** Simple stable string hash (djb2). NOT cryptographic — fine for dedupe. */
export function hashString(value: string): string {
  let h = 5381
  for (let i = 0; i < value.length; i++) {
    h = ((h << 5) + h + value.charCodeAt(i)) >>> 0
  }
  return h.toString(16)
}

/**
 * Convert an HTML email body into readable plain text. Keeps the content clean
 * for display (no literal tags like `<br>` showing up) while still being
 * human-readable. The backend keeps the original HTML intact.
 */
export function htmlToText(html: string | undefined | null): string {
  return (html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#0*(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * A content fingerprint for duplicate detection. Uses the normalized sender,
 * base subject and a whitespace-collapsed, lowercased body.
 */
export function messageHashOf(
  normalizedFrom: string,
  subject: string,
  body: string,
): string {
  const key = [
    normalizeEmail(normalizedFrom),
    baseSubject(subject).toLowerCase(),
    body.replace(/\s+/g, ' ').trim().toLowerCase(),
  ]
    .filter(Boolean)
    .join('|')
  return hashString(key)
}
