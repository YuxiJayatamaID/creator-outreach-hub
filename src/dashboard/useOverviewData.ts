import { useEffect, useState } from 'react'
import { getOutreachService } from '../services/outreach.service'
import { isSuppressed } from '../lib/creatorSuppression'
import type {
  AnalyticsReport,
  CampaignContext,
  ClassificationCandidate,
  DashboardMetrics,
  Message,
  StatusEvent,
  Thread,
  CreatorSuppression,
} from '../types/outreach'
import type { InboxCategory, InboxItem, Metric } from './data'

/**
 * Live Overview data.
 *
 * Everything on the Overview page comes from the same `OutreachService` the
 * rest of the app uses, so Supabase mode shows real rows and demo mode shows
 * the mock repository's seed data — the components stay identical.
 */

export type OverviewInboxItem = InboxItem & {
  /** Short label rendered next to the creator name (thread subject). */
  campaignLabel?: string
  messageId?: string
  needsReview?: boolean
  threadId?: string
  creatorId?: string
  /** Provider outlook message id — used to build in-thread replies. */
  outlookMessageId?: string | null
  /** Outlook entry ID (preferred target for same-thread replies). */
  outlookEntryId?: string | null
}

export type SubjectHighlight = { title: string; subject: string; value: string }
export type DonutSlice = { name: string; value: number; color: string; count: number }
export type TopWindow = { rank: number; window: string; rate: string }

export type OverviewInsights = {
  outreachStats: { label: string; value: string }[]
  subjectHighlights: SubjectHighlight[]
  /** null when there is not enough send-time data to draw a meaningful map. */
  heatmap: number[][] | null
  topWindows: TopWindow[]
  donut: DonutSlice[]
  totalCollabs: number
  topBrand: string | null
  topProduct: string | null
}

export type OverviewData = {
  loading: boolean
  error: string | null
  analytics: AnalyticsReport | null
  metrics: Metric[]
  inbox: OverviewInboxItem[]
  insights: OverviewInsights
  isEmpty: boolean
}

const EMPTY_INSIGHTS: OverviewInsights = {
  outreachStats: [],
  subjectHighlights: [],
  heatmap: null,
  topWindows: [],
  donut: [],
  totalCollabs: 0,
  topBrand: null,
  topProduct: null,
}

const AVATAR_COLORS = [
  'from-rose-400 to-pink-500',
  'from-violet-400 to-purple-500',
  'from-emerald-400 to-teal-500',
  'from-sky-400 to-blue-500',
  'from-amber-400 to-orange-500',
  'from-fuchsia-400 to-pink-500',
  'from-indigo-400 to-violet-500',
  'from-lime-400 to-green-500',
]

/** Proposed status -> dashboard category. Drives the badge + filter pills. */
const STATUS_CATEGORY: Record<string, InboxCategory> = {
  interested: 'samples',
  showcase_updated: 'showcase',
  product_list_sent: 'showcase',
  product_selected: 'samples',
  sample_requested: 'samples',
  sample_approved: 'deal',
  negotiating: 'paid',
  offer_sent: 'paid',
  accepted: 'deal',
  completed: 'deal',
  declined: 'needs_reply',
}

const CATEGORY_PRIORITY: Record<InboxCategory, number> = {
  needs_reply: 1,
  deal: 2,
  paid: 3,
  samples: 4,
  showcase: 5,
  follow_up: 6,
}

function hashCode(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function avatarFor(id: string): string {
  return AVATAR_COLORS[hashCode(id) % AVATAR_COLORS.length]
}

function handleFromTiktok(link?: string): string | undefined {
  if (!link) return undefined
  const m = link.match(/@([A-Za-z0-9._]+)/)
  return m ? `@${m[1]}` : undefined
}

/** Display name from TikTok handle, falling back to the email local part. */
function displayName(email: string | undefined, tiktokLink: string | undefined, id: string): string {
  const handle = handleFromTiktok(tiktokLink)
  if (handle) {
    const cleaned = handle.slice(1).replace(/[._]+/g, ' ').trim()
    if (cleaned) return cleaned.replace(/\b\w/g, (c) => c.toUpperCase())
  }
  if (email) {
    const local = email.split('@')[0].replace(/[._\d]+/g, ' ').trim()
    if (local) return local.replace(/\b\w/g, (c) => c.toUpperCase())
  }
  return `Creator #${id}`
}

function snippetOf(body: string | undefined, fallback: string): string {
  const text = (body || '').replace(/\s+/g, ' ').trim()
  if (!text) return fallback
  return text.length > 96 ? `${text.slice(0, 96)}…` : text
}

function relativeTime(iso: string | undefined): string {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const diff = Math.max(0, Date.now() - then)
  const mins = Math.round(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days}d ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const HOUR_LABELS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

/** 7 x 15 matrix of reply-rate intensity from send-time buckets. */
function buildHeatmap(report: AnalyticsReport | null): number[][] | null {
  const buckets = report?.sendTime ?? []
  // One or two outbound emails are not a pattern — require a real sample.
  const totalSent = buckets.reduce((sum, b) => sum + b.sent, 0)
  if (buckets.length === 0 || totalSent < 5) return null
  const maxRate = Math.max(...buckets.map((b) => b.rate), 0)
  if (maxRate <= 0) return null

  const grid = DAY_LABELS.map(() => HOUR_LABELS.map(() => 0))
  for (const b of buckets) {
    const [day, hourRaw] = b.key.split(' ')
    const dayIndex = DAY_LABELS.indexOf(day)
    const hour = Number(hourRaw)
    const hourIndex = HOUR_LABELS.indexOf(hour)
    if (dayIndex === -1 || hourIndex === -1) continue
    grid[dayIndex][hourIndex] = Math.round((b.rate / maxRate) * 100)
  }
  return grid
}

/**
 * Best windows by reply rate. Requires at least 3 sent emails in a bucket so a
 * single lucky reply never becomes "your strongest window".
 */
function topWindows(report: AnalyticsReport | null): TopWindow[] {
  const buckets = (report?.sendTime ?? []).filter((b) => b.sent >= 3)
  return [...buckets]
    .sort((a, b) => b.rate - a.rate || b.sent - a.sent)
    .slice(0, 3)
    .map((b, i) => {
      const [day, hourRaw] = b.key.split(' ')
      const hour = Number(hourRaw)
      const window =
        Number.isFinite(hour) && DAY_LABELS.includes(day) && HOUR_LABELS.includes(hour)
          ? `${day}, ${formatHour(hour)}–${formatHour((hour + 2) % 24)}`
          : b.key
      return { rank: i + 1, window, rate: `${b.rate}%` }
    })
}

function formatHour(h: number): string {
  if (h === 12) return '12 PM'
  if (h > 12) return `${h - 12} PM`
  return `${h} AM`
}

/** Daily counts for the last `days` days, used by the KPI sparklines. */
function dailySeries(dates: (string | undefined)[], days = 10): number[] {
  const buckets = new Array(days).fill(0)
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const start = now.getTime() - (days - 1) * 86_400_000
  for (const iso of dates) {
    if (!iso) continue
    const t = new Date(iso).getTime()
    if (Number.isNaN(t) || t < start) continue
    const idx = Math.floor((t - start) / 86_400_000)
    if (idx >= 0 && idx < days) buckets[idx]++
  }
  return buckets
}

function buildMetrics(
  report: AnalyticsReport | null,
  messages: Message[],
  followups: number,
  events: StatusEvent[],
  followUpStages?: DashboardMetrics['followUpStages'],
): Metric[] {
  const s = report?.summary
  const inbound = messages.filter((m) => m.direction === 'inbound')
  const sampleEvents = events.filter((e) => e.workflow === 'sample')
  const paidEvents = events.filter((e) => e.workflow === 'paid' && (e.status === 'accepted' || e.status === 'completed'))

  // Sample pipeline: everyone in the sample journey combined into a single number.
  const sampleInterested = s?.interested ?? 0
  const sampleRequested = s?.sampleRequested ?? 0
  const sampleApproved = s?.sampleApproved ?? 0
  const samplePipeline = sampleInterested + sampleRequested + sampleApproved

  // Paid pipeline: active (negotiating/offer sent) + closed (accepted/completed).
  const paidActive = (s?.paidNegotiating ?? 0) + (s?.paidOfferSent ?? 0)
  const paidDone = (s?.paidAccepted ?? 0) + (s?.paidCompleted ?? 0)
  const paidPipeline = paidActive + paidDone

  const replyRate = s?.replyRate ?? 0
  const contacted = s?.uniqueCreatorsContacted ?? 0

  return [
    {
      label: 'Replies',
      value: String(s?.replies ?? inbound.length),
      delta: '',
      deltaTone: 'flat',
      spark: dailySeries(inbound.map((m) => m.receivedAt)),
      accent: 'blue',
      note: `${replyRate}% of ${contacted} contacted replied`,
    },
    {
      label: 'Follow-ups',
      value: String(followups),
      delta: '',
      deltaTone: 'flat',
      spark: dailySeries([]),
      accent: 'indigo',
      note: buildFollowUpNote(followups, followUpStages),
    },
    {
      label: 'Samples',
      value: String(samplePipeline),
      delta: '',
      deltaTone: 'flat',
      spark: dailySeries(sampleEvents.map((e) => e.confirmedAt)),
      accent: 'purple',
      note: 'all sample stages combined',
    },
    {
      label: 'Collaborations',
      value: String(paidPipeline),
      delta: '',
      deltaTone: 'flat',
      spark: dailySeries(paidEvents.map((e) => e.confirmedAt)),
      accent: 'violet',
      note: `${paidActive} negotiating · ${paidDone} done`,
    },
  ]
}

/** Compose the "Follow-ups" card note from the cadence stage breakdown. */
function buildFollowUpNote(
  followups: number,
  stages?: DashboardMetrics['followUpStages'],
): string {
  if (followups === 0) return 'nothing due — all caught up'
  const base = `${followups} due for follow-up`
  if (!stages) return `${base} — re-engage`
  const parts = ([1, 2, 3, 4] as const)
    .filter((st) => (stages[st] ?? 0) > 0)
    .map((st) => `S${st}: ${stages[st]}`)
  return parts.length ? `${base} (${parts.join(' · ')})` : base
}

function buildInsights(
  report: AnalyticsReport | null,
  campaigns: CampaignContext[],
): OverviewInsights {
  const s = report?.summary
  if (!s) return EMPTY_INSIGHTS

  // Top 5 subjects by most replies. Subject analytics are grouped by the
  // thread's real subject (see SupabaseRepository.getAnalytics), so these are
  // real campaigns — not template-filled generic subjects.
  const subjectHighlights: SubjectHighlight[] = [...(report?.subjects ?? [])]
    .filter((s) => s.replied > 0)
    .sort((a, b) => b.replied - a.replied || b.sent - a.sent)
    .slice(0, 5)
    .map((s) => ({
      title: s.replied === 1 ? 'reply' : 'replies',
      subject: s.subject,
      value: `${s.replied} ${s.replied === 1 ? 'reply' : 'replies'}`,
    }))

  const donutCounts = [
    { name: 'Negotiating', count: s.paidNegotiating, color: '#B8CCF0' },
    { name: 'Offer Sent', count: s.paidOfferSent, color: '#5cbfa8' },
    { name: 'Accepted', count: s.paidAccepted, color: '#1352BF' },
    { name: 'Completed', count: s.paidCompleted, color: '#0A2A6B' },
  ]
  const donutTotal = donutCounts.reduce((sum, d) => sum + d.count, 0)
  const donut: DonutSlice[] = donutCounts.map((d) => ({
    ...d,
    value: donutTotal > 0 ? Math.round((d.count / donutTotal) * 100) : 0,
  }))

  const activeCampaign =
    campaigns.find((c) => c.status === 'active') ?? campaigns[0] ?? null
  const firstProduct = activeCampaign?.products?.[0]

  return {
    outreachStats: [
      { label: 'Emails Sent', value: String(s.emailsSent) },
      { label: 'Unique Contacted', value: String(s.uniqueCreatorsContacted) },
      { label: 'Replies', value: String(s.replies) },
      { label: 'Reply Rate', value: `${Math.min(100, Math.round(s.replyRate))}%` },
    ],
    subjectHighlights,
    heatmap: buildHeatmap(report),
    topWindows: topWindows(report),
    donut,
    totalCollabs: donutTotal,
    topBrand: activeCampaign?.brand ?? null,
    topProduct: firstProduct ? firstProduct.name : null,
  }
}

export function useOverviewData(): OverviewData {
  const [data, setData] = useState<OverviewData>({
    loading: true,
    error: null,
    analytics: null,
    metrics: [],
    inbox: [],
    insights: EMPTY_INSIGHTS,
    isEmpty: true,
  })

  useEffect(() => {
    let cancelled = false

    async function load() {
      const service = getOutreachService()
      try {
        const [analytics, candidates, messages, events, campaigns, threads, dm, suppressions] = await Promise.all([
          service.getAnalytics(),
          service.listCandidates({ decision: 'pending' }),
          service.listMessages(),
          service.listStatusEvents(),
          service.listCampaigns(),
          service.listThreads(),
          service.getDashboardMetrics(),
          service.listSuppressions().catch(() => [] as CreatorSuppression[]),
        ])
        if (cancelled) return

        const messageById = new Map(messages.map((m) => [m.id, m]))
        const threadById = new Map<string, Thread>(threads.map((t) => [t.id, t]))

        // One inbox row per message that has pending candidates. When a message
        // produced several proposals, the highest-confidence one drives the label.
        const byMessage = new Map<string, ClassificationCandidate[]>()
        for (const c of candidates) {
          const list = byMessage.get(c.messageId) ?? []
          list.push(c)
          byMessage.set(c.messageId, list)
        }

        const creatorCache = new Map<string, { email?: string; tiktokLink?: string }>()
        async function creatorOf(id: string | null | undefined) {
          if (!id) return null
          if (!creatorCache.has(id)) {
            const creator = await service.getCreator(id).catch(() => null)
            creatorCache.set(id, creator ?? {})
          }
          return creatorCache.get(id) ?? null
        }

        const rows: OverviewInboxItem[] = []
        for (const [messageId, list] of byMessage) {
          const message = messageById.get(messageId)
          if (!message) continue
          const top = [...list].sort((a, b) => b.confidence - a.confidence)[0]
          const category = STATUS_CATEGORY[top.proposedStatus ?? ''] ?? 'needs_reply'
          const creator = await creatorOf(message.creatorId)
          const thread = threadById.get(message.threadId)
          const name = displayName(creator?.email ?? message.fromAddress, creator?.tiktokLink, String(message.creatorId ?? messageId))

          rows.push({
            id: `msg-${messageId}`,
            messageId,
            threadId: message.threadId,
            creatorId: message.creatorId ?? undefined,
            outlookMessageId: message.outlookMessageId ?? null,
            outlookEntryId: message.outlookEntryId ?? null,
            user: name,
            username: handleFromTiktok(creator?.tiktokLink),
            email: creator?.email ?? message.fromAddress ?? '',
            verified: false,
            campaign: 'Creator Outreach',
            campaignLabel: thread?.subject || message.subject,
            snippet: snippetOf(message.body, top.evidenceText || 'Awaiting review'),
            category,
            time: relativeTime(message.receivedAt || message.sentAt),
            avatarColor: avatarFor(String(message.creatorId ?? messageId)),
            needsReview: list.length === 0,
          })
        }

        // Inbound messages with no AI proposal still need a human decision.
        const covered = new Set(byMessage.keys())
        const unmatched = messages
          .filter((m) => m.direction === 'inbound' && !covered.has(m.id))
          .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
          .slice(0, 25)

        for (const message of unmatched) {
          const creator = await creatorOf(message.creatorId)
          const thread = threadById.get(message.threadId)
          const name = displayName(creator?.email ?? message.fromAddress, creator?.tiktokLink, String(message.creatorId ?? message.id))
          rows.push({
            id: `msg-${message.id}`,
            messageId: message.id,
            threadId: message.threadId,
            creatorId: message.creatorId ?? undefined,
            outlookMessageId: message.outlookMessageId ?? null,
            outlookEntryId: message.outlookEntryId ?? null,
            user: name,
            username: handleFromTiktok(creator?.tiktokLink),
            email: creator?.email ?? message.fromAddress ?? '',
            verified: false,
            campaign: 'Creator Outreach',
            campaignLabel: thread?.subject || message.subject,
            snippet: snippetOf(message.body, 'No AI proposal — needs a manual decision'),
            category: 'needs_reply',
            time: relativeTime(message.receivedAt || message.sentAt),
            avatarColor: avatarFor(String(message.creatorId ?? message.id)),
            needsReview: true,
          })
        }

        rows.sort((a, b) => {
          const pa = CATEGORY_PRIORITY[a.category] ?? 99
          const pb = CATEGORY_PRIORITY[b.category] ?? 99
          if (pa !== pb) return pa - pb
          return (a.time || '').localeCompare(b.time || '')
        })

        // Hide suppressed creators (Delete or Block) from the active inbox.
        const visible = rows.filter(
          (r) => !isSuppressed(suppressions, { normalizedEmail: r.email, normalizedTiktok: r.username }),
        )

        if (cancelled) return
        setData({
          loading: false,
          error: null,
          analytics,
          metrics: buildMetrics(analytics, messages, dm.followups, events, dm.followUpStages),
          inbox: visible,
          insights: buildInsights(analytics, campaigns),
          isEmpty: messages.length === 0 && candidates.length === 0,
        })
      } catch (err) {
        if (cancelled) return
        setData((prev) => ({
          ...prev,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        }))
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  return data
}
