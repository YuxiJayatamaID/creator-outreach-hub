/**
 * templateEcosystem — the "template ecosystem" model for the reply templates
 * shown in Admin. It groups the otherwise-flat category list into scenario
 * groups (Follow-up with cadence buckets, Performance stages, and the rest) so
 * Alex can trace which message applies to which situation.
 *
 * Pure helpers: no I/O. The cadence auto-pick maps a creator's idle days to the
 * follow-up bucket that should be used (e.g. 11 days → the Day 10+ template).
 */

import type { ReplyTemplateCategory } from '../dashboard/data'

/** Ordered follow-up cadence buckets (category key → max idle days it covers). */
export const CADENCE_BUCKETS: { key: ReplyTemplateCategory; maxDays: number; label: string }[] = [
  { key: 'follow_up_day3', maxDays: 3, label: 'Day 3' },
  { key: 'follow_up_day7', maxDays: 7, label: 'Day 7' },
  { key: 'follow_up_day10', maxDays: Infinity, label: 'Day 10+' },
]

/**
 * Pick the follow-up cadence bucket for a given number of idle days.
 * Returns the category key (and its label). Always returns a bucket — never
 * undefined — so a thread with unknown idle time still gets a follow-up.
 */
export function cadenceBucketForDays(days: number): { key: ReplyTemplateCategory; label: string } {
  const n = Number(days)
  // Explicitly infinite idle → escalate to the farthest bucket (Day 10+).
  if (n === Infinity) {
    const last = CADENCE_BUCKETS[CADENCE_BUCKETS.length - 1]
    return { key: last.key, label: last.label }
  }
  // Unknown (NaN) or negative/zero → treat as fresh contact, use the mildest
  // bucket (Day 3). This is the safe default for threads we can't date.
  if (!Number.isFinite(n) || n < 0) {
    const first = CADENCE_BUCKETS[0]
    return { key: first.key, label: first.label }
  }
  for (const b of CADENCE_BUCKETS) {
    if (n <= b.maxDays) return { key: b.key, label: b.label }
  }
  const last = CADENCE_BUCKETS[CADENCE_BUCKETS.length - 1]
  return { key: last.key, label: last.label }
}

/** Scenario groups for the ecosystem Admin view. Each group lists its categories. */
export interface EcosystemGroup {
  key: string
  label: string
  description: string
  categories: ReplyTemplateCategory[]
}

export const ECOSYSTEM_GROUPS: EcosystemGroup[] = [
  {
    key: 'followup',
    label: 'Follow-up',
    description: 'Re-engage creators who have a conversation but have gone quiet. Auto-picks by how long it\'s been (3 / 7 / 10+ days).',
    categories: ['follow_up_day3', 'follow_up_day7', 'follow_up_day10'],
  },
  {
    key: 'performance',
    label: 'Performance',
    description: 'Outreach for creators by their USEE stage: added to showcase (make content), posting (scale it), or already generating GMV.',
    categories: ['showcase', 'posting', 'gmv'],
  },
  {
    key: 'other',
    label: 'Other',
    description: 'Everything else — initial interest, samples, paid collabs.',
    categories: ['needs_reply', 'samples', 'paid', 'paid_offer', 'paid_showcase'],
  },
]

/** Flat ordered list of every ecosystem-relevant category (for mapping). */
export const ECOSYSTEM_CATEGORIES: ReplyTemplateCategory[] = ECOSYSTEM_GROUPS.flatMap((g) => g.categories)

/** Given a category, return which group it belongs to (for grouping in Admin). */
export function ecosystemGroupOf(cat: string): EcosystemGroup | undefined {
  return ECOSYSTEM_GROUPS.find((g) => g.categories.includes(cat as ReplyTemplateCategory))
}
