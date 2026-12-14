/**
 * creatorSuppression — pure filtering for hidden creators (Delete vs Block).
 *
 * Suppressions are keyed by identity (normalized email / TikTok handle). This
 * module provides pure helpers to decide whether a thread / creator / follow-up
 * should be hidden from an active surface. Both `deleted` and `blocked` modes
 * hide a creator from every active surface; `blocked` additionally never
 * reactivates, while `deleted` reactivates on a new inbound message.
 */
import type { CreatorSuppression, CreatorSuppressionMode } from '../types/outreach'

/** Collect the suppression identities that currently hide a creator. */
export function activeSuppressionIdentities(
  suppressions: CreatorSuppression[] | undefined | null,
): { emails: Set<string>; tiktoks: Set<string> } {
  const emails = new Set<string>()
  const tiktoks = new Set<string>()
  for (const s of suppressions ?? []) {
    if (s.restoredAt) continue
    if (s.normalizedEmail) emails.add(s.normalizedEmail.toLowerCase())
    if (s.normalizedTiktok) tiktoks.add(s.normalizedTiktok.toLowerCase())
  }
  return { emails, tiktoks }
}

/** True if a normalized email / TikTok handle is currently suppressed. */
export function isSuppressed(
  suppressions: CreatorSuppression[] | undefined | null,
  identity: { normalizedEmail?: string; normalizedTiktok?: string },
): boolean {
  const { emails, tiktoks } = activeSuppressionIdentities(suppressions)
  if (identity.normalizedEmail && emails.has(identity.normalizedEmail.toLowerCase())) return true
  if (identity.normalizedTiktok && tiktoks.has(identity.normalizedTiktok.toLowerCase())) return true
  return false
}

/** Filter an array of items carrying an identity by suppression status. */
export function filterSuppressed<T>(
  items: readonly T[],
  suppressions: CreatorSuppression[] | undefined | null,
  identityOf: (item: T) => { normalizedEmail?: string; normalizedTiktok?: string } | undefined | null,
): T[] {
  if (!suppressions?.length) return [...items]
  const { emails, tiktoks } = activeSuppressionIdentities(suppressions)
  return items.filter((item) => {
    const id = identityOf(item)
    if (!id) return true
    if (id.normalizedEmail && emails.has(id.normalizedEmail.toLowerCase())) return false
    if (id.normalizedTiktok && tiktoks.has(id.normalizedTiktok.toLowerCase())) return false
    return true
  })
}

/** Human label for a suppression mode. */
export function suppressionModeLabel(mode: CreatorSuppressionMode): string {
  return mode === 'blocked' ? 'Blocked' : 'Deleted'
}
