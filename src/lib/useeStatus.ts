/**
 * useeStatus — pure helpers that turn a usee sample row into the single
 * "status chip" + a rule-based draft message preview.
 *
 * Chip semantics (locked with Alex):
 *   - ONE chip, shows the LATEST state derived from the row.
 *   - Ladder order: Not started → Showcase → Posting → GMV.
 *   - Video / LIVE are DETAIL under GMV (used for personalization).
 *   - Only API events drive the chip; outbound/inbound just attach activity.
 *
 * Pure functions: no I/O, no Supabase — unit-testable in isolation.
 */

import type { UseeCreatorSample } from '../data/useeSample'

export type ChipStatus = 'not_started' | 'showcase' | 'posting' | 'gmv'

/** Ordered ladder, lowest → highest. Used for sorting the queue. */
export const CHIP_ORDER: readonly ChipStatus[] = [
  'not_started',
  'showcase',
  'posting',
  'gmv',
]

export const CHIP_LABEL: Record<ChipStatus, string> = {
  not_started: 'Not started',
  showcase: 'Showcase',
  posting: 'Posting',
  gmv: 'GMV',
}

export interface ChipDetail {
  /** Highest-priority status observed for the row. */
  status: ChipStatus
  /** Text shown under the chip when status is GMV. */
  gmvDetail: string
  /** Short, human evidence line for the card. */
  evidenceLine: string
}

/** Derive the chip state from one creator row. */
export function deriveChip(row: UseeCreatorSample): ChipDetail {
  if (row.gmv > 0) {
    const parts: string[] = []
    if (row.video_gmv > 0) parts.push(`Video $${fmt(row.video_gmv)}`)
    if (row.live_gmv > 0) parts.push(`LIVE $${fmt(row.live_gmv)}`)
    const gmvDetail = parts.join(' · ') || `Total $${fmt(row.gmv)}`
    return { status: 'gmv', gmvDetail, evidenceLine: `GMV $${fmt(row.gmv)} · ${row.orders} order` }
  }
  if (row.videos > 0 || row.live_streams > 0) {
    const parts: string[] = []
    if (row.videos > 0) parts.push(`${row.videos} video`)
    if (row.live_streams > 0) parts.push(`${row.live_streams} LIVE`)
    return { status: 'posting', gmvDetail: '', evidenceLine: parts.join(' · ') }
  }
  if (row.showcase_products > 0) {
    return { status: 'showcase', gmvDetail: '', evidenceLine: `${fmt(row.showcase_products)} produk showcase` }
  }
  return { status: 'not_started', gmvDetail: '', evidenceLine: 'Belum ada aktivitas' }
}

export interface DraftMessage {
  subject: string
  body: string
}

/**
 * Personalized outreach drafts per growth stage (Showcase / Posting / GMV).
 * Pure English. Uses the creator's name/username when known, else "there".
 * GMV has its own template too. Terminology: "Ad Code" (unified).
 */
export function buildDraft(creator: string, chip: ChipDetail): DraftMessage {
  const name = (creator.replace(/^@/, '') || '').trim()
  const greeting = name ? name : 'there'
  switch (chip.status) {
    case 'gmv':
      return {
        subject: `Hi ${greeting}, let's keep your momentum going (${chip.evidenceLine})`,
        body:
          `Hi ${greeting}, it's Alex from our company — you've been killing it (${chip.evidenceLine}).\n\n` +
          `I wanted to make sure you're getting the most out of it. Our links are different from anywhere else: we spend $100–200 per video/live, plus you get high commission, flash sale access, and special pricing for your next videos/lives.\n\n` +
          `To keep unlocking higher commissions, flash sales, ad support, and exclusive pricing, just keep using our product links in your content.\n\n` +
          `Once your video is live, share your Ad Code with me so I can help boost it.\n\n` +
          `Best,\nAlex`,
      }
    case 'posting':
      return {
        subject: `Hi ${greeting}, interested in $15K GMV/week with your TikTok content?`,
        body:
          `Hi ${greeting}, it's Alex from our company — thank you so much for posting your video.\n\n` +
          `I wanted to let you know our link is different from anywhere else: we spend $100–200 per video/live, plus you can get high commission, flash sale access, and special pricing for your next videos/lives.\n\n` +
          `And since you're posting, why not share your Ad Code? Our team will help boost your video to grow your views and generate more GMV.\n\n` +
          `We're also launching several campaigns right now (Christmas Haul, Holiday Haul, and more), with $100–200 per video/live plus high commission and flash sale support.\n\n` +
          `To unlock these, please create your videos/lives using our product links — otherwise the $100–200, high commission, and other perks won't be usable.\n\n` +
          `Best,\nAlex`,
      }
    case 'showcase':
      return {
        subject: `Hi ${greeting}, opportunity to get $15K GMV/week + 34% high commission`,
        body:
          `Hi ${greeting}, it's Alex from our company — together we've generated over $15K average per creator per week.\n\n` +
          `Thank you so much for updating your showcase. I wanted to let you know our link is different from anywhere else: we spend $100–200 per video/live, plus you can get high commission, flash sale access, and special pricing for your next videos/lives.\n\n` +
          `To unlock your high commission, flash sale, and ad support, you can start creating content using our product links (if you already have the product). This helps you unlock higher commissions, flash sale opportunities, ad support, and exclusive pricing for your videos.\n\n` +
          `In case you need the links again, here they are:\n\n` +
          `Medicube: https://affiliate-us.tiktok.com/api/v1/share/AJtdXe4gpyBh\n\n` +
          `Dr Melaxin Bundle (21%): https://affiliate-us.tiktok.com/api/v1/share/AJe3yqLp39Ta\n\n` +
          `COSRX (29%): https://affiliate-us.tiktok.com/api/v1/share/AJoWk2StXIJ3\n\n` +
          `SKIN1004 (24%): https://affiliate-us.tiktok.com/api/v1/share/AJs3r8v7eUXk\n\n` +
          `Epais (21%): https://affiliate-us.tiktok.com/api/v1/share/AK7hCdrfZLbr\n\n` +
          `Biodance (16%): https://affiliate-us.tiktok.com/api/v1/share/AJXR1XTd28IW\n\n` +
          `Phofay (13%): https://affiliate-us.tiktok.com/api/v1/share/AJSkxJHH6wRt\n\n` +
          `Laura Geller (11%): https://affiliate-us.tiktok.com/api/v1/share/AJr3tleYxpAy\n\n` +
          `Once your video is live, please share your Ad Code with me so I can help boost your content.\n\n` +
          `Best,\nAlex`,
      }
    default:
      return {
        subject: `Hi ${greeting}, let's start a collaboration`,
        body:
          `Hi ${greeting}, it's Alex from our company.\n\n` +
          `We haven't worked together yet, and I'd love to invite you to join our upcoming launch. We offer high commission, flash sale access, and ad support for creators.\n\n` +
          `Happy to share the details if you're keen.\n\n` +
          `Best,\nAlex`,
      }
  }
}

function fmt(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}
