/**
 * Percentage with one decimal, clamped to 0–100.
 *
 * A data quirk in the analytics can make distinct replied > distinct contacted
 * (inbound messages whose creator has no tracked outbound), which would surface
 * an impossible >100% reply/conversion rate. Clamping keeps the displayed rate
 * sensible without changing the underlying counts.
 */
export const clampedPct = (a: number, b: number): number =>
  b > 0 ? Math.min(100, Math.round((a / b) * 1000) / 10) : 0
