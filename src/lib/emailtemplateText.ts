/**
 * Pure text helpers for the Email Template composer's "Manage brands" flow.
 * Kept dependency-free so they are unit-testable in a Node environment.
 */

const escHtml = (s: string) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * "Block paste" parser: blank-line-separated blocks, first line = brand name,
 * following lines = subjects (one per line). Blank blocks are skipped.
 */
export function parseBulkBrands(text: string): Array<{ name: string; subjects: string[] }> {
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      if (!lines.length) return null
      const [name, ...subjects] = lines
      if (!name) return null
      return { name, subjects }
    })
    .filter((x): x is { name: string; subjects: string[] } => x !== null)
}

/**
 * Convert a plain-text body to Outlook-friendly HTML: blank-line-separated
 * paragraphs, `-`/`*`/`•`/numbered lines become a bullet list, and pasted URLs
 * become blue, underlined, clickable links.
 */
export function plainToBodyHtml(text: string): string {
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  let list: string[] = []

  const flushList = () => {
    if (list.length) {
      out.push(`<ul style="margin:0 0 10px;padding-left:20px;">${list.join('')}</ul>`)
      list = []
    }
  }

  for (const line of lines) {
    const t = line.trim()
    if (!t) {
      flushList()
      continue
    }
    const bullet = t.match(/^([-*•]|\d+[.)])\s+(.*)$/)
    if (bullet) {
      list.push(`<li style="margin:0 0 4px;">${inlineHtml(bullet[2])}</li>`)
      continue
    }
    flushList()
    out.push(`<p style="margin:0 0 10px;">${inlineHtml(t)}</p>`)
  }
  flushList()
  return out.join('')
}

function inlineHtml(t: string): string {
  const parts: string[] = []
  let lastIndex = 0
  const urlRe = /https?:\/\/[^\s]+/g
  let m: RegExpExecArray | null
  while ((m = urlRe.exec(t)) !== null) {
    parts.push(escHtml(t.slice(lastIndex, m.index)))
    const raw = m[0]
    const clean = raw.replace(/[.,;:!?"']+$/, '')
    const tail = raw.slice(clean.length)
    const href = escHtml(clean)
    const anchor = `<a href="${href}" target="_blank" rel="noopener" style="color:#0563C1;text-decoration:underline;">${href}</a>`
    parts.push(anchor + (tail ? escHtml(tail) : ''))
    lastIndex = m.index + raw.length
  }
  parts.push(escHtml(t.slice(lastIndex)))
  return parts.join('')
}
