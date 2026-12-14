import type { CreatorRow } from '../types'

// Separate per-dimension labels. Never collapsed into one status.
export function relationshipLabel(r: CreatorRow): string {
  if (r.interest === 'interested') return 'Interested'
  if (r.interest === 'replied') return 'Replied'
  if (r.interest === 'not_interested') return 'Not interested'
  if (r.interest === 'contacted') return 'Contacted'
  return 'Unknown'
}

export function sampleLabel(r: CreatorRow): string {
  switch (r.sample) {
    case 'requested': return 'Requested'
    case 'approved': return 'Approved'
    case 'shipped': return 'Shipped'
    case 'delivered': return 'Delivered'
    case 'content_posted': return 'Content posted'
    default: return 'Not requested'
  }
}

export function paidLabel(r: CreatorRow): string {
  switch (r.deal) {
    case 'negotiating': return 'Negotiating'
    case 'accepted': return 'Accepted'
    case 'completed': return 'Completed'
    default: return 'Not started'
  }
}

export function followupLabel(r: CreatorRow): string {
  return r.followupDue ? 'Due' : '—'
}

export function journeyLabel(r: CreatorRow): string {
  const map: Record<string, string> = {
    outreach_sent: 'Outreach sent',
    showcase_updated: 'Showcase updated',
    product_list_sent: 'Product list sent',
    product_selected: 'Product selected',
    sample_flow: 'Sample flow',
    paid_negotiating: 'Paid negotiating',
    deal_accepted: 'Deal accepted',
    deal_completed: 'Deal completed',
    closed: 'Closed',
  }
  return map[r.journey] ?? r.journey
}

export interface StatusOption {
  value: string
  label: string
}

// Secondary filter within a tab (relationship-centric).
export const STATUS_OPTIONS: StatusOption[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'replied', label: 'Replied' },
  { value: 'interested', label: 'Interested' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'sample_requested', label: 'Sample requested' },
  { value: 'sample_approved', label: 'Sample approved' },
  { value: 'sample_shipped', label: 'Sample shipped' },
  { value: 'sample_delivered', label: 'Sample delivered' },
  { value: 'paid_negotiating', label: 'Paid negotiating' },
  { value: 'paid_accepted', label: 'Paid accepted' },
  { value: 'paid_completed', label: 'Paid completed' },
  { value: 'followup_due', label: 'Follow-up due' },
]
