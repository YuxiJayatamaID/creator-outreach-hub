// Data service layer. The ONLY place that talks to data.
// Today: mock with simulated latency. Future: swap bodies for Supabase
// queries (anon client) without touching components.

import type {
  AuditEntry,
  Campaign,
  CreatorRow,
  DbPreset,
  Deal,
  ID,
  IdentityResolution,
  ImportBatch,
  Message,
  Metric,
  Sequence,
  Suppression,
  TeamMember,
  TemplateVersion,
  TimelineEvent,
  WorkFilter,
  WorkQueue,
  WorkTab,
} from '../types'
import {
  mockAudit,
  mockCampaigns,
  mockClassifications,
  mockCreatorCampaigns,
  mockCreatorEvents,
  mockCreators,
  mockDeals,
  mockFollowupQueue,
  mockImportBatches,
  mockJourneyStages,
  mockMessages,
  mockResolutions,
  mockSampleEvents,
  mockSequences,
  mockSuppressions,
  mockTeam,
  mockTemplates,
  mockTimelines,
  mockCreatorNames,
} from '../data/mockData'

const LATENCY = 120

function delay<T>(value: T, ms = LATENCY): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

// ---------------------------------------------------------------- Campaigns
export async function listCampaigns(): Promise<Campaign[]> {
  return delay(clone(mockCampaigns))
}

// ---------------------------------------------------------------- Templates / settings data
export async function listTemplates(): Promise<TemplateVersion[]> {
  return delay(clone(mockTemplates))
}
export async function listSuppressions(): Promise<Suppression[]> {
  return delay(clone(mockSuppressions))
}
export async function listImports(): Promise<ImportBatch[]> {
  return delay(clone(mockImportBatches))
}
export async function listResolutions(): Promise<IdentityResolution[]> {
  return delay(clone(mockResolutions))
}
export async function listAudit(): Promise<AuditEntry[]> {
  return delay(clone(mockAudit))
}
export async function listTeam(): Promise<TeamMember[]> {
  return delay(clone(mockTeam))
}
export async function listSequences(): Promise<Sequence[]> {
  return delay(clone(mockSequences))
}

// ---------------------------------------------------------------- Aggregated work model
const SAMPLE_RANK: Record<string, number> = {
  none: 0,
  requested: 1,
  approved: 2,
  shipped: 3,
  delivered: 4,
  content_posted: 5,
}

function sampleStateFromEvent(type: string): string {
  const map: Record<string, string> = {
    sample_request_submitted: 'requested',
    sample_approved: 'approved',
    sample_shipped: 'shipped',
    sample_delivered: 'delivered',
    sample_content_posted: 'content_posted',
  }
  return map[type] ?? 'none'
}

// Fresh next-action recommendation for a row. Kept separate from the
// row builder so overrides can recompute it after a quick status update.
function computeNextAction(r: CreatorRow): string {
  switch (r.journey) {
    case 'showcase_updated': return 'Send product list'
    case 'product_selected': return 'Review product selection / process sample'
    case 'sample_flow':
      if (r.sample === 'requested') return 'Review sample request'
      if (r.sample === 'approved') return 'Confirm shipping'
      if (r.sample === 'shipped') return 'Track delivery'
      if (r.sample === 'delivered') return 'Confirm content'
      return 'Process sample'
    case 'paid_negotiating': return 'Reply to terms'
    case 'deal_accepted': return 'Track deliverables'
    case 'deal_completed':
    case 'closed': return 'No action'
    default:
      if (r.followupDue) return 'Approve follow-up'
      if (r.interest === 'interested') return 'Send next steps'
      if (r.interest === 'replied') return 'Classify reply'
      if (r.interest === 'not_interested') return 'Close conversation'
      return 'Waiting on reply'
  }
}

function buildWorkRows(): CreatorRow[] {
  const campByCreator = new Map<ID, ID[]>()
  for (const cc of mockCreatorCampaigns) {
    const arr = campByCreator.get(cc.creatorId) ?? []
    arr.push(cc.campaignId)
    campByCreator.set(cc.creatorId, arr)
  }

  const interestByCreator = new Map<ID, CreatorRow['interest']>()
  for (const c of mockClassifications) {
    const m = mockMessages.find((x) => x.id === c.messageId)
    if (!m) continue
    let st: CreatorRow['interest']
    if (c.intent === 'not_interested' || c.replyCategory.includes('not_interested')) st = 'not_interested'
    else if (c.intent === 'interested') st = 'interested'
    else st = 'replied'
    interestByCreator.set(m.creatorId, st)
  }

  const sampleByCreator = new Map<ID, CreatorRow['sample']>()
  for (const s of mockSampleEvents) {
    const rank = SAMPLE_RANK[sampleStateFromEvent(s.eventType)]
    const prev = SAMPLE_RANK[sampleByCreator.get(s.creatorId) ?? 'none'] ?? 0
    if (rank > prev) sampleByCreator.set(s.creatorId, sampleStateFromEvent(s.eventType) as CreatorRow['sample'])
  }

  const dealByCreator = new Map<ID, CreatorRow['deal']>()
  for (const d of mockDeals) {
    const map: Record<string, CreatorRow['deal']> = {
      proposed: 'negotiating',
      negotiating: 'negotiating',
      accepted: 'accepted',
      deliverables: 'accepted',
      completed: 'completed',
      cancelled: 'none',
    }
    dealByCreator.set(d.creatorId, map[d.status] ?? 'none')
  }

  const fuDue = new Set<ID>()
  for (const f of mockFollowupQueue) {
    if (f.status === 'candidate' || f.status === 'approved') fuDue.add(f.creatorId)
  }

  const lastEventByCreator = new Map<ID, string>()
  for (const e of mockCreatorEvents) {
    const cur = lastEventByCreator.get(e.creatorId)
    if (!cur || e.occurredAt > cur) lastEventByCreator.set(e.creatorId, e.occurredAt)
  }

  return mockCreators.map((cr) => {
    const interest = interestByCreator.get(cr.id) ?? (campByCreator.has(cr.id) ? 'contacted' : 'unknown')
    const sample = sampleByCreator.get(cr.id) ?? 'none'
    const deal = dealByCreator.get(cr.id) ?? 'none'
    const followupDue = fuDue.has(cr.id)
    const journey = mockJourneyStages[Number(cr.id)] ?? ('outreach_sent' as const)
    const row: CreatorRow = {
      id: cr.id,
      username: cr.normalizedTikTok ?? cr.tikTokLink ?? `#${cr.id}`,
      email: cr.normalizedEmail ?? cr.email ?? '',
      category: cr.category,
      campaignIds: campByCreator.get(cr.id) ?? [],
      interest,
      sample,
      deal,
      followupDue,
      journey,
      lastActivity: lastEventByCreator.get(cr.id) ?? '2026-10-01T08:00:00Z',
      nextAction: '',
    }
    row.nextAction = computeNextAction(row)
    return row
  })
}

let cachedRows: CreatorRow[] | null = null

// Session-level quick-status overrides (mock stand-in for a real write
// path). Applied on read so the UI reflects changes immediately; never
// touches the seed data. With Supabase these become UPDATE calls.
const statusOverrides = new Map<ID, Partial<CreatorRow>>()
const timelineAppend = new Map<ID, TimelineEvent[]>()

export function updateCreatorStatus(creatorId: ID, patch: Partial<CreatorRow>, action: string): void {
  const cur = statusOverrides.get(creatorId) ?? {}
  statusOverrides.set(creatorId, { ...cur, ...patch })
  const ev: TimelineEvent = { kind: 'correction', at: new Date().toISOString(), summary: action, author: 'me' }
  const arr = timelineAppend.get(creatorId) ?? []
  arr.push(ev)
  timelineAppend.set(creatorId, arr)
}

export function workRows(): CreatorRow[] {
  if (!cachedRows) cachedRows = buildWorkRows()
  return cachedRows.map((r) => {
    const o = statusOverrides.get(r.id)
    if (!o) return r
    const merged = { ...r, ...o }
    merged.nextAction = computeNextAction(merged)
    return merged
  })
}

export function matchesStatusFilter(r: CreatorRow, status: string): boolean {
  switch (status) {
    case 'all': return true
    case 'contacted': return r.interest === 'contacted'
    case 'replied': return r.interest === 'replied'
    case 'interested': return r.interest === 'interested'
    case 'not_interested': return r.interest === 'not_interested'
    case 'sample_requested': return r.sample === 'requested'
    case 'sample_approved': return r.sample === 'approved'
    case 'sample_shipped': return r.sample === 'shipped'
    case 'sample_delivered': return r.sample === 'delivered'
    case 'content_posted': return r.sample === 'content_posted'
    case 'paid_negotiating': return r.deal === 'negotiating'
    case 'paid_accepted': return r.deal === 'accepted'
    case 'paid_completed': return r.deal === 'completed'
    case 'followup_due': return r.followupDue
    default: return true
  }
}

export function applyWorkFilter(rows: CreatorRow[], filter: WorkFilter): CreatorRow[] {
  let out = rows
  if (filter.campaign && filter.campaign !== 'all') {
    const cid = Number(filter.campaign)
    out = out.filter((r) => r.campaignIds.includes(cid))
  }
  const st = filter.status
  if (st && st !== 'all') {
    out = out.filter((r) => matchesStatusFilter(r, st))
  }
  if (filter.q) {
    const q = filter.q.toLowerCase()
    out = out.filter((r) => r.email.toLowerCase().includes(q) || r.username.toLowerCase().includes(q) || String(r.id).includes(q))
  }
  return out
}

export async function listWorkRows(filter: WorkFilter = {}): Promise<CreatorRow[]> {
  return delay(applyWorkFilter(workRows(), filter))
}

export function queueRows(queue: WorkQueue): CreatorRow[] {
  const all = workRows()
  switch (queue) {
    case 'interested': return all.filter((r) => r.interest === 'interested')
    case 'sample_requested': return all.filter((r) => r.sample === 'requested')
    case 'sample_approved': return all.filter((r) => r.sample === 'approved' || r.sample === 'shipped' || r.sample === 'delivered' || r.sample === 'content_posted')
    case 'deals': return all.filter((r) => r.deal !== 'none')
    case 'followups': return all.filter((r) => r.followupDue)
  }
}

export function workRowsForTab(tab: WorkTab): CreatorRow[] {
  const all = workRows()
  switch (tab) {
    case 'contacted': return all.filter((r) => r.interest === 'contacted')
    case 'interested': return all.filter((r) => r.interest === 'interested')
    case 'showcase_updated': return all.filter((r) => r.journey === 'showcase_updated')
    case 'product_list_sent': return all.filter((r) => r.journey === 'product_list_sent')
    case 'product_selected': return all.filter((r) => r.journey === 'product_selected')
    case 'paid': return all.filter((r) => r.deal !== 'none')
    case 'samples': return all.filter((r) => r.sample !== 'none')
    case 'followups': return all.filter((r) => r.followupDue)
    default: return all
  }
}

export async function listWorkRowsTab(tab: WorkTab, filter: WorkFilter = {}): Promise<CreatorRow[]> {
  return delay(applyWorkFilter(workRowsForTab(tab), filter))
}

// ---------------------------------------------------------------- Dashboard metrics
export async function getDashboardMetrics(): Promise<Metric[]> {
  const all = workRows()
  const contacted = mockCampaigns.reduce((s, c) => s + c.totalSent, 0)
  const replied = mockCampaigns.reduce((s, c) => s + c.replied, 0)
  const interested = all.filter((r) => r.interest === 'interested').length
  const deals = all.filter((r) => r.deal !== 'none').length
  const sampleRequests = all.filter((r) => r.sample === 'requested').length
  const followups = all.filter((r) => r.followupDue).length
  const replyRate = contacted ? Math.round((replied / contacted) * 100) : 0
  return delay([
    { label: 'Contacted', value: contacted },
    { label: 'Interested', value: interested },
    { label: 'Paid deals', value: deals },
    { label: 'Sample requests', value: sampleRequests },
    { label: 'Follow-ups due', value: followups, tone: followups > 0 ? 'warning' : 'neutral' },
    { label: 'Reply rate', value: `${replyRate}%` },
  ])
}

export async function getQueueCounts(): Promise<{ queue: WorkQueue; count: number }[]> {
  const queues: WorkQueue[] = ['interested', 'sample_requested', 'sample_approved', 'deals', 'followups']
  return delay(queues.map((q) => ({ queue: q, count: queueRows(q).length })))
}

export async function listRecentRows(limit = 5): Promise<CreatorRow[]> {
  const all = workRows().slice().sort((a, b) => b.lastActivity.localeCompare(a.lastActivity))
  return delay(all.slice(0, limit))
}

// ---------------------------------------------------------------- Timeline
export async function getTimeline(creatorId: ID): Promise<TimelineEvent[]> {
  const tl = [...(mockTimelines[Number(creatorId)] ?? []), ...(timelineAppend.get(creatorId) ?? [])]
  tl.sort((a, b) => a.at.localeCompare(b.at))
  return delay(tl)
}

// ---------------------------------------------------------------- Analytics
export interface SubjectPerf {
  subject: string
  sent: number
  replied: number
  interested: number
  deals: number
  replyRate: number
  interestedRate: number
  dealConv: number
}

export async function getSubjectPerformance(): Promise<SubjectPerf[]> {
  const out = mockMessages.filter((m) => m.direction === 'outbound')
  const inboundCreators = new Set(mockMessages.filter((m) => m.direction === 'inbound').map((m) => m.creatorId))
  const interestedCreators = new Set<ID>()
  for (const c of mockClassifications) {
    const m = mockMessages.find((x) => x.id === c.messageId)
    if (m && m.direction === 'inbound' && c.intent === 'interested') interestedCreators.add(m.creatorId)
  }
  const acceptedCreators = new Set(mockDeals.filter((d) => d.status === 'accepted').map((d) => d.creatorId))

  const bySubj = new Map<string, { sent: number; replied: Set<ID>; inter: Set<ID>; deal: Set<ID> }>()
  for (const m of out) {
    let e = bySubj.get(m.subject)
    if (!e) {
      e = { sent: 0, replied: new Set(), inter: new Set(), deal: new Set() }
      bySubj.set(m.subject, e)
    }
    e.sent++
    if (inboundCreators.has(m.creatorId)) e.replied.add(m.creatorId)
    if (interestedCreators.has(m.creatorId)) e.inter.add(m.creatorId)
    if (acceptedCreators.has(m.creatorId)) e.deal.add(m.creatorId)
  }

  const rows = [...bySubj.entries()].map(([subject, e]) => ({
    subject,
    sent: e.sent,
    replied: e.replied.size,
    interested: e.inter.size,
    deals: e.deal.size,
    replyRate: Math.round((e.replied.size / e.sent) * 100),
    interestedRate: Math.round((e.inter.size / e.sent) * 100),
    dealConv: Math.round((e.deal.size / e.sent) * 100),
  }))
  rows.sort((a, b) => b.replyRate - a.replyRate || b.sent - a.sent)
  return delay(rows)
}

export interface HourBucket {
  label: string
  hour: number
  sent: number
  replied: number
  rate: number
}
export interface DayBucket {
  label: string
  day: number
  sent: number
  replied: number
  rate: number
}
export interface SendTimePerf {
  hours: HourBucket[]
  days: DayBucket[]
}

export async function getSendTimePerformance(): Promise<SendTimePerf> {
  const out = mockMessages.filter((m) => m.direction === 'outbound')
  const inboundCreators = new Set(mockMessages.filter((m) => m.direction === 'inbound').map((m) => m.creatorId))
  const hourMap = new Map<number, { sent: number; rep: number }>()
  const dayMap = new Map<number, { sent: number; rep: number }>()
  for (const m of out) {
    const h = new Date(m.receivedAt).getUTCHours()
    const d = new Date(m.receivedAt).getUTCDay()
    let he = hourMap.get(h) ?? { sent: 0, rep: 0 }
    he.sent++
    if (inboundCreators.has(m.creatorId)) he.rep++
    hourMap.set(h, he)
    let de = dayMap.get(d) ?? { sent: 0, rep: 0 }
    de.sent++
    if (inboundCreators.has(m.creatorId)) de.rep++
    dayMap.set(d, de)
  }
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const hours: HourBucket[] = [...hourMap.entries()]
    .map(([hour, e]) => ({ hour, label: `${String(hour).padStart(2, '0')}:00`, sent: e.sent, replied: e.rep, rate: Math.round((e.rep / e.sent) * 100) }))
    .sort((a, b) => a.hour - b.hour)
  const dayRows: DayBucket[] = [...dayMap.entries()]
    .map(([day, e]) => ({ day, label: days[day], sent: e.sent, replied: e.rep, rate: Math.round((e.rep / e.sent) * 100) }))
    .sort((a, b) => a.day - b.day)
  return delay({ hours, days: dayRows })
}

export interface MonthlyDealsPerf {
  year: number
  month: number
  accepted: number
  completed: number
  value: number
  negotiating: number
  conversion: number
  prevAccepted: number
  prevValue: number
  trend: { label: string; count: number }[]
}

export interface MonthlyOverview {
  metrics: Metric[]
  attention: { key: WorkTab; label: string; count: number }[]
}

export async function getMonthlyOverview(): Promise<MonthlyOverview> {
  const Y = 2026
  const M = 10
  const inMonth = (s?: string) => (s ? new Date(s).getUTCFullYear() === Y && new Date(s).getUTCMonth() === M : false)

  const outThisMonth = mockMessages.filter((m) => m.direction === 'outbound' && inMonth(m.receivedAt)).length
  const inThisMonth = mockMessages.filter((m) => m.direction === 'inbound' && inMonth(m.receivedAt))
  const interestedUnique = new Set<ID>()
  for (const c of mockClassifications) {
    const m = mockMessages.find((x) => x.id === c.messageId)
    if (m && m.direction === 'inbound' && inMonth(m.receivedAt) && c.intent === 'interested') interestedUnique.add(m.creatorId)
  }
  const accepted = mockDeals.filter((d) => d.status === 'accepted' && inMonth(d.acceptedAt))
  const acceptedValue = accepted.reduce((s, d) => s + (d.amount ?? 0), 0)

  const all = workRows()
  const showcaseUpdated = all.filter((r) => r.journey === 'showcase_updated').length
  const productListSent = all.filter((r) => r.journey === 'product_list_sent').length
  const sampleRequests = all.filter((r) => r.sample === 'requested').length
  const sampleWaiting = all.filter((r) => r.sample === 'requested').length
  const needsReply = all.filter((r) => r.journey !== 'outreach_sent' && r.journey !== 'closed' && r.journey !== 'deal_completed' && !r.followupDue).length
  const followups = all.filter((r) => r.followupDue).length
  const negotiating = all.filter((r) => r.deal === 'negotiating').length
  const productSelected = all.filter((r) => r.journey === 'product_selected').length

  const metrics: Metric[] = [
    { label: 'Outreach sent (mo)', value: outThisMonth },
    { label: 'Replies', value: inThisMonth.length },
    { label: 'Interested', value: interestedUnique.size },
    { label: 'Showcase updated', value: showcaseUpdated },
    { label: 'Product lists sent', value: productListSent },
    { label: 'Sample requests', value: sampleRequests },
    { label: 'Deals accepted (mo)', value: accepted.length },
    { label: 'Accepted value (mo)', value: `$${acceptedValue}`, tone: acceptedValue > 0 ? 'positive' : 'neutral' },
  ]

  const attention: { key: WorkTab; label: string; count: number }[] = [
    { key: 'showcase_updated', label: 'Showcase updated — product list not sent', count: showcaseUpdated },
    { key: 'product_selected', label: 'Product selected — not processed', count: productSelected },
    { key: 'samples', label: 'Sample request waiting for review', count: sampleWaiting },
    { key: 'interested', label: 'Creator replied — needs my response', count: needsReply },
    { key: 'followups', label: 'Follow-up due', count: followups },
    { key: 'paid', label: 'Paid deal negotiation waiting', count: negotiating },
  ]

  return delay({ metrics, attention })
}

export async function getMonthlyDeals(): Promise<MonthlyDealsPerf> {
  const Y = 2026
  const M = 10 // November 2026 (this month per environment)
  const inMonth = (s?: string) => (s ? new Date(s).getUTCFullYear() === Y && new Date(s).getUTCMonth() === M : false)
  const prevM = 9
  const inPrev = (s?: string) => (s ? new Date(s).getUTCFullYear() === Y && new Date(s).getUTCMonth() === prevM : false)

  const accepted = mockDeals.filter((d) => d.status === 'accepted' && inMonth(d.acceptedAt))
  const completed = mockDeals.filter((d) => inMonth(d.completedAt))
  const negotiating = mockDeals.filter((d) => d.status === 'negotiating')
  const value = accepted.reduce((s, d) => s + (d.amount ?? 0), 0)
  const contacted = mockCreators.length
  const conversion = contacted ? Math.round((accepted.length / contacted) * 100) : 0
  const prevAccepted = mockDeals.filter((d) => d.status === 'accepted' && inPrev(d.acceptedAt))
  const prevValue = prevAccepted.reduce((s, d) => s + (d.amount ?? 0), 0)

  const trend: { label: string; count: number }[] = []
  for (let mo = M - 3; mo <= M; mo++) {
    let y = Y
    let m = mo
    if (m < 0) { m += 12; y-- }
    const count = mockDeals.filter((d) => d.status === 'accepted' && d.acceptedAt && new Date(d.acceptedAt).getUTCFullYear() === y && new Date(d.acceptedAt).getUTCMonth() === m).length
    trend.push({ label: `${String(m + 1).padStart(2, '0')}/${y}`, count })
  }

  return delay({ year: Y, month: M, accepted: accepted.length, completed: completed.length, value, negotiating: negotiating.length, conversion, prevAccepted: prevAccepted.length, prevValue, trend })
}

// ---------------------------------------------------------------- Notes (session)
const notesByCreator = new Map<ID, string>()
export async function getNote(creatorId: ID): Promise<string> {
  return delay(notesByCreator.get(creatorId) ?? '')
}
export async function setNote(creatorId: ID, text: string): Promise<void> {
  notesByCreator.set(creatorId, text)
  await delay(undefined, 10)
}

// ---------------------------------------------------------------- Duplicates
export function duplicateStats(): { email: number; username: number } {
  const emails = mockCreators.map((c) => (c.normalizedEmail ?? c.email ?? '').toLowerCase())
  const users = mockCreators.map((c) => (c.normalizedTikTok ?? c.tikTokLink ?? '').toLowerCase())
  const dup = (arr: string[]) => {
    const seen = new Set<string>()
    let n = 0
    for (const v of arr) {
      if (!v) continue
      if (seen.has(v)) n++
      else seen.add(v)
    }
    return n
  }
  return { email: dup(emails), username: dup(users) }
}

// ---------------------------------------------------------------- Unified Overview aggregate
export type QuickAction =
  | { kind: 'mark_replied' }
  | { kind: 'complete_followup' }
  | { kind: 'send_product_list' }
  | { kind: 'approve_sample' }
  | { kind: 'accept_deal' }

export interface TaskItem {
  creatorId: ID
  username: string
  email: string
  campaignIds: ID[]
  area: string
  statusLabel: string
  nextAction: string
  lastActivity: string
  priority: number
  quick: QuickAction[]
}

export interface FunnelStage { stage: string; count: number }
export interface TrendPoint { date: string; sent: number; replied: number; interested: number }
export interface HeatCell { day: number; hour: number; sent: number; replied: number; rate: number }
export interface CampaignCompareRow { id: ID; name: string; brand: string; sent: number; replied: number; replyRate: number; samples: number; deals: number }
export interface DealPipelineStage { label: string; count: number; tone: string }
export interface RecentDeal { creatorId: ID; username: string; status: string; at: string }
export interface ActivityItem { label: string; creator: string; at: string }
export interface CampaignHighlight { id: ID; name: string; brand: string; creators: number; samples: number; deals: number; active: boolean; products: number }

export interface OverviewData {
  summary: { label: string; value: number | string; tone?: string; preset: DbPreset }[]
  tasks: TaskItem[]
  funnel: FunnelStage[]
  trend: TrendPoint[]
  response: { contacted: number; replied: number; replyRate: number; interested: number; interestRate: number }
  campaignCompare: CampaignCompareRow[]
  subjects: (SubjectPerf & { campaign?: string })[]
  heatmap: HeatCell[]
  hours: number[]
  days: string[]
  deals: { pipeline: DealPipelineStage[]; recent: RecentDeal[]; trend: { label: string; accepted: number }[] }
  highlights: CampaignHighlight[]
  activity: ActivityItem[]
}

const JOURNEY_RANK: Record<string, number> = {
  outreach_sent: 0,
  showcase_updated: 1,
  product_list_sent: 2,
  product_selected: 3,
  sample_flow: 4,
  paid_negotiating: 5,
  deal_accepted: 6,
  deal_completed: 7,
  closed: 8,
}

const EVENT_LABELS: Record<string, string> = {
  outreach_sent: 'Outreach sent',
  showcase_updated: 'Showcase updated',
  product_list_sent: 'Product list sent',
  product_selected: 'Product selected',
  sample_flow: 'Sample flow',
  paid_negotiating: 'Negotiation opened',
  deal_accepted: 'Deal accepted',
  deal_completed: 'Deal completed',
  closed: 'Conversation closed',
  sample_request_submitted: 'Sample requested',
  sample_approved: 'Sample approved',
  sample_shipped: 'Sample shipped',
  sample_delivered: 'Sample delivered',
}

export async function getOverviewData(): Promise<OverviewData> {
  const all = workRows()
  const Y = 2026
  const M = 10 // November 2026 (current reporting month)
  const inMonth = (s?: string) => (s ? new Date(s).getUTCFullYear() === Y && new Date(s).getUTCMonth() === M : false)

  // ----- Summary counts
  const contacted = all.filter((r) => r.interest !== 'unknown').length
  const inMonthMsgs = mockMessages.filter((m) => m.direction === 'inbound' && inMonth(m.receivedAt))
  const interestedUnique = new Set<ID>()
  for (const c of mockClassifications) {
    const m = mockMessages.find((x) => x.id === c.messageId)
    if (m && m.direction === 'inbound' && inMonth(m.receivedAt) && c.intent === 'interested') interestedUnique.add(m.creatorId)
  }
  const followups = all.filter((r) => r.followupDue).length
  const pendingSamples = all.filter((r) => r.sample === 'requested').length
  const activeDeals = all.filter((r) => r.deal === 'negotiating' || r.deal === 'accepted').length

  const summary = [
    { label: 'Total creators', value: all.length, preset: {} as DbPreset },
    { label: 'Contacted', value: contacted, preset: { interest: 'contacted' } as DbPreset },
    { label: 'Replies (mo)', value: inMonthMsgs.length, preset: { interest: 'replied' } as DbPreset },
    { label: 'Interested', value: interestedUnique.size, preset: { interest: 'interested' } as DbPreset },
    { label: 'Follow-ups due', value: followups, tone: followups > 0 ? 'coral' : 'neutral', preset: { followup: 'due' } as DbPreset },
    { label: 'Pending samples', value: pendingSamples, tone: pendingSamples > 0 ? 'amber' : 'neutral', preset: { sample: 'requested' } as DbPreset },
    { label: 'Active deals', value: activeDeals, tone: 'purple', preset: { paid: 'negotiating' } as DbPreset },
  ]

  // ----- Action center tasks
  const tasks: TaskItem[] = []
  for (const r of all) {
    const base = {
      creatorId: r.id,
      username: r.username,
      email: r.email,
      campaignIds: r.campaignIds,
      lastActivity: r.lastActivity,
      nextAction: r.nextAction,
    }
    if (r.journey === 'paid_negotiating') tasks.push({ ...base, area: 'Paid negotiation pending', statusLabel: 'Negotiating', priority: 1, quick: [{ kind: 'accept_deal' }] })
    else if (r.sample === 'requested') tasks.push({ ...base, area: 'Review sample request', statusLabel: 'Sample requested', priority: 2, quick: [{ kind: 'approve_sample' }] })
    else if (r.journey === 'product_selected') tasks.push({ ...base, area: 'Product selected — process', statusLabel: 'Selected', priority: 3, quick: [{ kind: 'send_product_list' }, { kind: 'approve_sample' }] })
    else if (r.journey === 'showcase_updated') tasks.push({ ...base, area: 'Showcase updated — send product list', statusLabel: 'Showcase updated', priority: 4, quick: [{ kind: 'send_product_list' }] })
    else if (r.followupDue) tasks.push({ ...base, area: 'Follow-up due', statusLabel: 'Due', priority: 5, quick: [{ kind: 'complete_followup' }] })
    else if (r.interest === 'interested' || r.interest === 'replied') tasks.push({ ...base, area: 'Needs your reply', statusLabel: r.interest === 'interested' ? 'Interested' : 'Replied', priority: 6, quick: [{ kind: 'mark_replied' }] })
  }
  tasks.sort((a, b) => a.priority - b.priority || b.lastActivity.localeCompare(a.lastActivity))

  // ----- Funnel (unique creators per stage)
  const stageCount = (pred: (r: CreatorRow) => boolean) => all.filter(pred).length
  const funnel: FunnelStage[] = [
    { stage: 'Total', count: all.length },
    { stage: 'Contacted', count: stageCount((r) => r.interest !== 'unknown') },
    { stage: 'Replied', count: stageCount((r) => r.interest === 'replied' || r.interest === 'interested' || r.interest === 'not_interested') },
    { stage: 'Interested', count: stageCount((r) => r.interest === 'interested') },
    { stage: 'Showcase updated', count: stageCount((r) => (JOURNEY_RANK[r.journey] ?? 0) >= 1) },
    { stage: 'Product list sent', count: stageCount((r) => (JOURNEY_RANK[r.journey] ?? 0) >= 2) },
    { stage: 'Sample requested', count: stageCount((r) => r.sample !== 'none') },
  ]

  // ----- Response rate
  const repliedUnique = all.filter((r) => r.interest === 'replied' || r.interest === 'interested' || r.interest === 'not_interested').length
  const response = {
    contacted,
    replied: repliedUnique,
    replyRate: contacted ? Math.round((repliedUnique / contacted) * 100) : 0,
    interested: interestedUnique.size,
    interestRate: contacted ? Math.round((interestedUnique.size / contacted) * 100) : 0,
  }

  // ----- Campaign comparison
  const campaignCompare: CampaignCompareRow[] = mockCampaigns.map((c) => {
    const rows = all.filter((r) => r.campaignIds.includes(c.id))
    return {
      id: c.id,
      name: c.name,
      brand: c.brand,
      sent: c.totalSent,
      replied: c.replied,
      replyRate: c.totalSent ? Math.round((c.replied / c.totalSent) * 100) : 0,
      samples: rows.filter((r) => r.sample !== 'none').length,
      deals: rows.filter((r) => r.deal !== 'none').length,
    }
  })

  // ----- Subject performance w/ campaign
  const outMsgs = mockMessages.filter((m) => m.direction === 'outbound')
  const inboundCreators = new Set(mockMessages.filter((m) => m.direction === 'inbound').map((m) => m.creatorId))
  const acceptedCreators = new Set(mockDeals.filter((d) => d.status === 'accepted').map((d) => d.creatorId))
  const bySubj = new Map<string, { sent: number; replied: Set<ID>; inter: Set<ID>; deal: Set<ID>; campaign?: string }>()
  for (const m of outMsgs) {
    let e = bySubj.get(m.subject)
    if (!e) {
      e = { sent: 0, replied: new Set(), inter: new Set(), deal: new Set(), campaign: String(m.campaignId) }
      bySubj.set(m.subject, e)
    }
    e.sent++
    if (inboundCreators.has(m.creatorId)) e.replied.add(m.creatorId)
    if (interestedUnique.has(m.creatorId)) e.inter.add(m.creatorId)
    if (acceptedCreators.has(m.creatorId)) e.deal.add(m.creatorId)
  }
  const subjects: (SubjectPerf & { campaign?: string })[] = [...bySubj.entries()].map(([subject, e]) => ({
    subject,
    sent: e.sent,
    replied: e.replied.size,
    interested: e.inter.size,
    deals: e.deal.size,
    replyRate: Math.round((e.replied.size / e.sent) * 100),
    interestedRate: Math.round((e.inter.size / e.sent) * 100),
    dealConv: Math.round((e.deal.size / e.sent) * 100),
    campaign: e.campaign,
  }))
  subjects.sort((a, b) => b.replyRate - a.replyRate || b.sent - a.sent)

  // ----- Heatmap (day × hour), times in UTC
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const cellMap = new Map<string, { sent: number; replied: number }>()
  const hourSet = new Set<number>()
  for (const m of mockMessages) {
    const d = new Date(m.receivedAt).getUTCDay()
    const h = new Date(m.receivedAt).getUTCHours()
    hourSet.add(h)
    const key = `${d}:${h}`
    const cell = cellMap.get(key) ?? { sent: 0, replied: 0 }
    if (m.direction === 'outbound') cell.sent++
    else cell.replied++
    cellMap.set(key, cell)
  }
  const hours = [...hourSet].sort((a, b) => a - b)
  const heatmap: HeatCell[] = []
  for (const d of [0, 1, 2, 3, 4, 5, 6]) {
    for (const h of hours) {
      const cell = cellMap.get(`${d}:${h}`) ?? { sent: 0, replied: 0 }
      heatmap.push({ day: d, hour: h, sent: cell.sent, replied: cell.replied, rate: cell.sent ? Math.round((cell.replied / cell.sent) * 100) : 0 })
    }
  }

  // ----- Deals pipeline / value / recent / trend
  const pipelineStages = [
    { label: 'Negotiating', tone: 'purple', test: (d: Deal) => d.status === 'negotiating' || d.status === 'proposed' },
    { label: 'Accepted', tone: 'purple', test: (d: Deal) => d.status === 'accepted' || d.status === 'deliverables' },
    { label: 'Completed', tone: 'mint', test: (d: Deal) => d.status === 'completed' },
    { label: 'Declined', tone: 'coral', test: (d: Deal) => d.status === 'cancelled' },
  ]
  const pipeline: DealPipelineStage[] = pipelineStages.map((s) => ({ label: s.label, count: mockDeals.filter(s.test).length, tone: s.tone }))
  const recent: RecentDeal[] = mockDeals.map((d) => ({
    creatorId: d.creatorId,
    username: mockCreatorNames[d.creatorId as number] ?? `#${d.creatorId}`,
    status: d.status === 'completed' ? 'Completed' : d.status === 'cancelled' ? 'Declined' : d.status === 'accepted' || d.status === 'deliverables' ? 'Accepted' : 'Negotiating',
    at: d.acceptedAt ?? d.completedAt ?? '2026-10-01T00:00:00Z',
  })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6)
  const dealTrend: { label: string; accepted: number }[] = []
  for (let mo = M - 3; mo <= M; mo++) {
    let y = Y
    let mth = mo
    if (mth < 0) { mth += 12; y-- }
    const acc = mockDeals.filter((d) => d.status === 'accepted' && d.acceptedAt && new Date(d.acceptedAt).getUTCFullYear() === y && new Date(d.acceptedAt).getUTCMonth() === mth)
    dealTrend.push({ label: `${String(mth + 1).padStart(2, '0')}/${y}`, accepted: acc.length })
  }

  // ----- Campaign highlights
  const highlights: CampaignHighlight[] = mockCampaigns.map((c) => {
    const rows = all.filter((r) => r.campaignIds.includes(c.id))
    return {
      id: c.id,
      name: c.name,
      brand: c.brand,
      creators: rows.length,
      samples: rows.filter((r) => r.sample !== 'none').length,
      deals: rows.filter((r) => r.deal !== 'none').length,
      active: c.status === 'active',
      products: c.products?.length ?? 0,
    }
  })

  // ----- Recent activity feed
  const activity: ActivityItem[] = []
  const pushEv = (at: string, label: string, creator: string) => {
    if (at) activity.push({ at, label, creator })
  }
  for (const e of mockCreatorEvents) pushEv(e.occurredAt, EVENT_LABELS[e.eventType] ?? e.eventType.replace(/_/g, ' '), mockCreatorNames[e.creatorId as number] ?? `#${e.creatorId}`)
  for (const s of mockSampleEvents) pushEv(s.occurredAt, EVENT_LABELS[s.eventType] ?? s.eventType.replace(/_/g, ' '), mockCreatorNames[s.creatorId as number] ?? `#${s.creatorId}`)
  for (const d of mockDeals) {
    if (d.status === 'accepted' && d.acceptedAt) pushEv(d.acceptedAt, 'Deal accepted', mockCreatorNames[d.creatorId as number] ?? `#${d.creatorId}`)
  }
  activity.sort((a, b) => b.at.localeCompare(a.at))
  const feed = activity.slice(0, 24)

  // ----- Activity trend (last 14 days)
  const trend: TrendPoint[] = []
  const today = new Date(Date.UTC(2026, 10, 1))
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000)
    const key = d.toISOString().slice(0, 10)
    const sent = mockMessages.filter((m) => m.direction === 'outbound' && m.receivedAt.slice(0, 10) === key).length
    const replied = mockMessages.filter((m) => m.direction === 'inbound' && m.receivedAt.slice(0, 10) === key).length
    const inter = [...interestedUnique].filter((id) => mockClassifications.some((c) => {
      if (c.intent !== 'interested') return false
      const msg = mockMessages.find((x) => x.id === c.messageId)
      return msg?.creatorId === id && msg.receivedAt.slice(0, 10) === key
    })).length
    trend.push({ date: key.slice(5), sent, replied, interested: inter })
  }

  return delay({
    summary,
    tasks,
    funnel,
    trend,
    response,
    campaignCompare,
    subjects,
    heatmap,
    hours,
    days,
    deals: { pipeline, recent, trend: dealTrend },
    highlights,
    activity: feed,
  })
}

// ================================================================
// v2 Overview service — CPS/product-exchange focused dashboard.
// Replaces the old fixed-fee paid-deal overview shape. Reads the
// same underlying records; no writes, no migrations, no mock swaps.
// ================================================================

export interface InboxRow {
  creatorId: ID
  username: string
  email: string
  campaignId: ID | null
  campaignName: string
  brand: string
  preview: string
  status: string
  tone: string
  lastActivity: string
  actionLabel: string
  isPaid: boolean
  declined: boolean
  buckets: InboxBucket[]
}

export type InboxBucket = 'all' | 'needs_reply' | 'followups' | 'samples' | 'paid_only' | 'collaborated'

export const INBOX_BUCKETS: { key: InboxBucket; label: string }[] = [
  { key: 'all', label: 'All actions' },
  { key: 'needs_reply', label: 'Needs Reply' },
  { key: 'followups', label: 'Follow-ups' },
  { key: 'samples', label: 'Samples' },
  { key: 'paid_only', label: 'Paid-only' },
  { key: 'collaborated', label: 'Collaborated' },
]

// Paid-only creators who were sent a polite decline and excluded.
// Records are preserved — only the visible status flips.
const PAID_DECLINED = new Set<ID>()
export function isPaidDeclined(id: ID): boolean {
  return PAID_DECLINED.has(id)
}
export function markPaidDeclined(id: ID): void {
  PAID_DECLINED.add(id)
  const ev: TimelineEvent = { kind: 'correction', at: new Date().toISOString(), summary: 'Polite decline sent — paid-only creator excluded', author: 'me' }
  const arr = timelineAppend.get(id) ?? []
  arr.push(ev)
  timelineAppend.set(id, arr)
}

const CAMP_BY_ID = new Map(mockCampaigns.map((c) => [c.id, c]))

function isCollaborator(r: CreatorRow): boolean {
  return r.journey === 'product_selected' || r.journey === 'sample_flow'
}

function isPaidRow(r: CreatorRow): boolean {
  return r.category === 'paid' || r.deal !== 'none'
}

const MSGS_BY_CREATOR = new Map<ID, Message[]>()
for (const m of mockMessages) {
  const arr = MSGS_BY_CREATOR.get(m.creatorId) ?? []
  arr.push(m)
  MSGS_BY_CREATOR.set(m.creatorId, arr)
}

function latestPreview(r: CreatorRow): string {
  const msgs = (MSGS_BY_CREATOR.get(r.id) ?? []).slice().sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
  const last = msgs[0]
  if (!last) return r.nextAction || 'Waiting on reply'
  if (last.direction === 'inbound') return last.body.length > 96 ? last.body.slice(0, 96) + '…' : last.body
  return `Sent: ${last.subject}`
}

function statusFor(r: CreatorRow, declined: boolean): { label: string; tone: string } {
  if (declined) return { label: 'Declined · paid', tone: 'neutral' }
  if (isPaidRow(r)) return { label: 'Paid-only', tone: 'purple' }
  if (isCollaborator(r)) return { label: 'Collaborating', tone: 'mint' }
  if (r.sample === 'approved') return { label: 'Sample approved', tone: 'mint' }
  if (r.sample === 'requested') return { label: 'Sample requested', tone: 'amber' }
  if (r.interest === 'not_interested') return { label: 'Declined', tone: 'coral' }
  if (r.interest === 'interested') return { label: 'Interested', tone: 'blue' }
  if (r.interest === 'replied') return { label: 'Replied', tone: 'purple' }
  if (r.followupDue) return { label: 'Follow-up due', tone: 'amber' }
  if (r.interest === 'contacted') return { label: 'Contacted', tone: 'blue' }
  return { label: 'Not contacted', tone: 'neutral' }
}

function bucketsOf(r: CreatorRow, declined: boolean): InboxBucket[] {
  const b: InboxBucket[] = ['all']
  if (declined) return b
  if (r.interest === 'interested' || r.interest === 'replied') b.push('needs_reply')
  if (r.followupDue) b.push('followups')
  if (r.sample !== 'none') b.push('samples')
  if (isPaidRow(r)) b.push('paid_only')
  if (isCollaborator(r)) b.push('collaborated')
  return b
}

function buildInboxRows(): InboxRow[] {
  const declined = new Set(PAID_DECLINED)
  return workRows().map((r) => {
    const isDeclined = declined.has(r.id)
    const st = statusFor(r, isDeclined)
    const camp = r.campaignIds.length ? CAMP_BY_ID.get(r.campaignIds[0]) : undefined
    return {
      creatorId: r.id,
      username: r.username,
      email: r.email,
      campaignId: camp?.id ?? null,
      campaignName: camp?.name ?? '—',
      brand: camp?.brand ?? '',
      preview: latestPreview(r),
      status: st.label,
      tone: st.tone,
      lastActivity: r.lastActivity,
      actionLabel: isDeclined ? 'Declined' : isPaidRow(r) ? 'Decline politely' : 'Reply',
      isPaid: isPaidRow(r),
      declined: isDeclined,
      buckets: bucketsOf(r, isDeclined),
    }
  })
}

export interface KpiCard {
  key: string
  label: string
  value: number | string
  tone: string
  preset: DbPreset
}

export interface SubjectInsight {
  subject: string
  campaignName: string
  sent: number
  replied: number
  uniqueCreators: number
  replyRate: number
}

export interface InboxBucketMeta {
  key: InboxBucket
  count: number
}

export interface NewOverviewData {
  kpis: KpiCard[]
  inbox: InboxRow[]
  bucketCounts: InboxBucketMeta[]
  insights: {
    emailsSent: number
    creatorsContacted: number
    replies: number
    replyRate: number
    trend: TrendPoint[]
    funnel: FunnelStage[]
    campaigns: CampaignCompareRow[]
  }
  subjects: {
    rows: SubjectInsight[]
    highestReplies: SubjectInsight | null
    highestRate: SubjectInsight | null
  }
  sendtime: SendTimePerf
  heatmap: HeatCell[]
  hours: number[]
  days: string[]
  topWindows: { day: string; hour: number; sent: number; replied: number; rate: number }[]
  collaborators: { creatorId: ID; username: string; campaignName: string; status: string; tone: string; lastActivity: string }[]
  activity: ActivityItem[]
}

export async function getNewOverview(): Promise<NewOverviewData> {
  const all = workRows()
  const Y = 2026
  const M = 10
  const inMonth = (s?: string) => (s ? new Date(s).getUTCFullYear() === Y && new Date(s).getUTCMonth() === M : false)

  const contacted = all.filter((r) => r.interest !== 'unknown').length
  const repliedUnique = all.filter((r) => r.interest === 'replied' || r.interest === 'interested' || r.interest === 'not_interested').length
  const repliesThisMonth = mockMessages.filter((m) => m.direction === 'inbound' && inMonth(m.receivedAt)).length
  const emailsThisMonth = mockMessages.filter((m) => m.direction === 'outbound' && inMonth(m.receivedAt)).length
  const followups = all.filter((r) => r.followupDue).length
  const samples = all.filter((r) => r.sample !== 'none').length
  const collab = all.filter(isCollaborator).length

  const kpis: KpiCard[] = [
    { key: 'replies', label: 'Replies', value: repliesThisMonth, tone: 'blue', preset: { interest: 'replied' } },
    { key: 'followups', label: 'Follow-ups', value: followups, tone: 'amber', preset: { followup: 'due' } },
    { key: 'samples', label: 'Samples', value: samples, tone: 'mint', preset: { sample: 'requested' } },
    { key: 'collaborated', label: 'Collaborated', value: collab, tone: 'purple', preset: { journey: 'sample_flow' } },
  ]

  const inbox = buildInboxRows()
  const bucketCounts: InboxBucketMeta[] = INBOX_BUCKETS.map((b) => ({
    key: b.key,
    count: inbox.filter((row) => row.buckets.includes(b.key)).length,
  }))

  // Outreach insights
  const trend: TrendPoint[] = []
  const today = new Date(Date.UTC(2026, 10, 1))
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000)
    const key = d.toISOString().slice(0, 10)
    trend.push({
      date: key.slice(5),
      sent: mockMessages.filter((m) => m.direction === 'outbound' && m.receivedAt.slice(0, 10) === key).length,
      replied: mockMessages.filter((m) => m.direction === 'inbound' && m.receivedAt.slice(0, 10) === key).length,
      interested: 0,
    })
  }

  const funnel: FunnelStage[] = [
    { stage: 'Total', count: all.length },
    { stage: 'Contacted', count: contacted },
    { stage: 'Replied', count: repliedUnique },
    { stage: 'Interested', count: all.filter((r) => r.interest === 'interested').length },
    { stage: 'Collaborated', count: collab },
  ]

  const campaigns: CampaignCompareRow[] = mockCampaigns.map((c) => {
    const rows = all.filter((r) => r.campaignIds.includes(c.id))
    return {
      id: c.id, name: c.name, brand: c.brand,
      sent: c.totalSent, replied: c.replied,
      replyRate: c.totalSent ? Math.round((c.replied / c.totalSent) * 100) : 0,
      samples: rows.filter((r) => r.sample !== 'none').length,
      deals: rows.filter(isCollaborator).length,
    }
  })

  // Subject insights (real per-subject aggregates)
  const outMsgs = mockMessages.filter((m) => m.direction === 'outbound')
  const inboundCreators = new Set(mockMessages.filter((m) => m.direction === 'inbound').map((m) => m.creatorId))
  const bySubj = new Map<string, { sent: number; rep: Set<ID>; camp: ID }>()
  for (const m of outMsgs) {
    const e = bySubj.get(m.subject) ?? { sent: 0, rep: new Set<ID>(), camp: m.campaignId }
    e.sent++
    if (inboundCreators.has(m.creatorId)) e.rep.add(m.creatorId)
    bySubj.set(m.subject, e)
  }
  const subjectRows: SubjectInsight[] = [...bySubj.entries()].map(([subject, e]) => ({
    subject,
    campaignName: CAMP_BY_ID.get(e.camp)?.name ?? '—',
    sent: e.sent,
    replied: e.rep.size,
    uniqueCreators: e.rep.size,
    replyRate: e.sent ? Math.round((e.rep.size / e.sent) * 100) : 0,
  }))
  const highestReplies = subjectRows.slice().sort((a, b) => b.replied - a.replied)[0] ?? null
  const highestRate = subjectRows.slice().sort((a, b) => b.replyRate - a.replyRate || b.replied - a.replied)[0] ?? null
  subjectRows.sort((a, b) => b.replied - a.replied)

  // Best-time heatmap (day × hour), bucketed by send + reply timestamps
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const cellMap = new Map<string, { sent: number; replied: number }>()
  const hourSet = new Set<number>()
  for (const m of mockMessages) {
    const d = new Date(m.receivedAt).getUTCDay()
    const h = new Date(m.receivedAt).getUTCHours()
    hourSet.add(h)
    const key = `${d}:${h}`
    const cell = cellMap.get(key) ?? { sent: 0, replied: 0 }
    if (m.direction === 'outbound') cell.sent++
    else cell.replied++
    cellMap.set(key, cell)
  }
  const hours = [...hourSet].sort((a, b) => a - b)
  const heatmap: HeatCell[] = []
  for (const d of [0, 1, 2, 3, 4, 5, 6]) {
    for (const h of hours) {
      const cell = cellMap.get(`${d}:${h}`) ?? { sent: 0, replied: 0 }
      heatmap.push({ day: d, hour: h, sent: cell.sent, replied: cell.replied, rate: cell.sent ? Math.round((cell.replied / cell.sent) * 100) : 0 })
    }
  }
  const topWindows = heatmap
    .filter((c) => c.sent >= 3)
    .sort((a, b) => b.rate - a.rate || b.replied - a.replied)
    .slice(0, 3)
    .map((c) => ({ day: days[c.day], hour: c.hour, sent: c.sent, replied: c.replied, rate: c.rate }))

  const sendtime = await getSendTimePerformance()

  const collaborators = all.filter(isCollaborator).map((r) => {
    const st = statusFor(r, false)
    const camp = r.campaignIds.length ? CAMP_BY_ID.get(r.campaignIds[0]) : undefined
    return { creatorId: r.id, username: r.username, campaignName: camp?.name ?? '—', status: st.label, tone: st.tone, lastActivity: r.lastActivity }
  })

  // Recent activity feed
  const activity: ActivityItem[] = []
  const pushEv = (at: string, label: string, creator: string) => { if (at) activity.push({ at, label, creator }) }
  for (const e of mockCreatorEvents) pushEv(e.occurredAt, EVENT_LABELS[e.eventType] ?? e.eventType.replace(/_/g, ' '), mockCreatorNames[e.creatorId as number] ?? `#${e.creatorId}`)
  for (const s of mockSampleEvents) pushEv(s.occurredAt, EVENT_LABELS[s.eventType] ?? s.eventType.replace(/_/g, ' '), mockCreatorNames[s.creatorId as number] ?? `#${s.creatorId}`)
  activity.sort((a, b) => b.at.localeCompare(a.at))

  return delay({
    kpis,
    inbox,
    bucketCounts,
    insights: {
      emailsSent: emailsThisMonth,
      creatorsContacted: contacted,
      replies: repliesThisMonth,
      replyRate: contacted ? Math.round((repliedUnique / contacted) * 100) : 0,
      trend,
      funnel,
      campaigns,
    },
    subjects: { rows: subjectRows, highestReplies, highestRate },
    sendtime,
    heatmap,
    hours,
    days,
    topWindows,
    collaborators,
    activity: activity.slice(0, 20),
  })
}

export interface CreatorContext {
  timeline: TimelineEvent[]
  messages: { direction: 'inbound' | 'outbound'; body: string; at: string; subject: string }[]
}

export async function getCreatorContext(creatorId: ID): Promise<CreatorContext> {
  const tl = await getTimeline(creatorId)
  const messages = (mockMessages.filter((m) => m.creatorId === creatorId))
    .slice()
    .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
    .map((m) => ({ direction: m.direction, body: m.body, at: m.receivedAt, subject: m.subject }))
  return delay({ timeline: tl, messages })
}
