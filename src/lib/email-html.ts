/**
 * Convert a plain-text email body into simple HTML for sending.
 *
 * Why: outgoing mail is composed as HTML (Outlook / Power Automate), which
 * collapses `\n` newlines. Converting to HTML preserves line breaks (`<br>`)
 * and turns full URLs into blue, clickable hyperlinks (`<a href>`).
 *
 * Consumers:
 *  - Frontend `sendReply` (dashboard + genz) when creating an outbox draft.
 *  - The `paid-autoreply` bot when enqueuing templates.
 */

const LINK_RE = /(https?:\/\/[^\s]+)/g

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** Plain text (with `\n` line breaks) -> HTML body for email. */
export function toEmailHtml(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      escapeHtml(line).replace(LINK_RE, '<a href="$1" style="color:#0563C1">$1</a>'),
    )
    .join('<br>')
}

/** HTML body -> plain text (strips tags, turns `<br>` back into newlines). */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/a>/gi, '')
    .replace(/<a [^>]*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}
