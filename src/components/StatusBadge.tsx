import type { ReactNode } from 'react'
import { Badge } from './ui'

// Maps known statuses to visual tones per PRD visual style:
// blue primary, teal positive, amber waiting/due, red negative, gray inactive.
// Unknown statuses fall back to neutral gray.

const TONE_MAP: Record<string, string> = {
  active: 'blue',
  approved: 'positive',
  completed: 'positive',
  added: 'positive',
  sent: 'positive',
  confirmed: 'positive',
  candidate: 'warning',
  waiting: 'warning',
  paused: 'warning',
  pending: 'warning',
  negotiating: 'warning',
  open: 'warning',
  rejected: 'negative',
  cancelled: 'negative',
  failed: 'negative',
  bounced: 'negative',
  not_interested: 'negative',
  suppressed: 'negative',
  closed: 'neutral',
  ended: 'neutral',
  draft: 'neutral',
  unknown: 'neutral',
  not_required: 'neutral',
  paid: 'blue',
  manual: 'neutral',
  standard: 'neutral',
  // workspace per-dimension labels
  interested: 'blue',
  replied: 'blue',
  contacted: 'neutral',
  'not interested': 'negative',
  requested: 'warning',
  shipped: 'neutral',
  delivered: 'positive',
  'content posted': 'positive',
  accepted: 'positive',
  due: 'warning',
  'not started': 'neutral',
  'not requested': 'neutral',
  // journey labels
  'outreach sent': 'neutral',
  'showcase updated': 'blue',
  'product list sent': 'blue',
  'product selected': 'blue',
  'sample flow': 'warning',
  'paid negotiating': 'warning',
  'deal accepted': 'positive',
  'deal completed': 'positive',
}

export function StatusBadge(props: { label: string }) {
  const tone = TONE_MAP[props.label.toLowerCase()] ?? 'neutral'
  return <Badge tone={tone}>{props.label}</Badge>
}

export function StatusBadgeFrom(value: string | null | undefined, fallback?: ReactNode) {
  if (!value) return fallback ?? <Badge tone="neutral">—</Badge>
  return <StatusBadge label={value} />
}

export function ConfidenceBadge(props: { confidence: number }) {
  const tone = props.confidence >= 0.9 ? 'positive' : props.confidence >= 0.7 ? 'warning' : 'negative'
  return <Badge tone={tone}>{Math.round(props.confidence * 100)}%</Badge>
}
