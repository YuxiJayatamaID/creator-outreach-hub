import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Ban,
  Check,
  CheckSquare,
  DollarSign,
  ChevronDown,
  RotateCcw,
  ExternalLink,
  FileText,
  History,
  Layers,
  ListFilter,
  Loader2,
  Mail,
  Package,
  Paperclip,
  Search,
  Send,
  Sparkles,
  Target,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import { getSupabaseClient } from '../lib/supabase'
import { IS_STAGING_READONLY } from '../lib/runtimeEnv'
import { toEmailHtml } from '../lib/email-html'
import { EVENT_TRACK_ENABLED, fetchPerfByHandle, fetchPerfRows, startPerfPolling, subscribePerf, type PerfSignal } from '../lib/eventTrack'
import { fetchHubMatches, type HubMatch } from '../lib/useeBridge'
import { PerfBadges, PerfCard } from './eventTrackUi'
import { CHIP_ORDER, CHIP_LABEL, buildDraft, type ChipDetail, type ChipStatus } from '../lib/useeStatus'
import { enrichUnmatchedFromMessages } from '../lib/creatorMatch'
import { isSuppressed } from '../lib/creatorSuppression'
import { normalizeEmail, htmlToText } from '../lib/email'
import { useCreatorSuppressions } from './useCreatorSuppressions'
import { isReadOnlyService } from '../lib/readOnlyService'
import { resolvePerfHandles, type PerfBridgeLink } from '../lib/perfBridge'
import { PERF_STATE_LABEL, PERF_STATE_PILL, derivePerfDisplayState, type PerfContactState, type PerfStateInfo } from '../lib/perfState'
import {
  CATEGORY_FROM_STATUS,
  buildOwnerList,
  buildThreadByCreator,
  renderTemplate,
  snippetOf,
  awaitingDays,
  followUpPhrase,
  campaignFromThread,
  latestMessageOf,
  sortMessagesOldestFirst,
  type InboxCategory,
} from '../lib/outreachHelpers'
import { decideCategory, matchesInboxSearch } from '../lib/filterLogic'
import { cadenceBucketForDays } from '../lib/templateEcosystem'
import { resolveBulkEmail, shouldSkipBulkTarget } from '../lib/bulkTarget'
import {
  buildContactHistory,
  buildReAttemptDraft,
  buildSpreadSchedule,
  classifyColdReach,
  MIN_STAGGER_MIN,
  type SpamStream,
} from '../lib/spamSafeSchedule'
import {
  DEFAULT_TEMPLATE_FOLDERS,
  QUICK_TEMPLATES,
  TEMPLATE_META,
  type ReplyTemplateCategory,
} from './data'

import type {
  CampaignContext,
  ClassificationCandidate,
  CreatorMemory,
  CreatorMemoryKind,
  CreatorRecord,
  FollowupTask,
  Message,
  OutboxAttachmentRef,
  OutboxItem,
  ReplyTemplate,
  ReplyTemplateMap,
  StatusEvent,
  Thread,
  Workflow,
  WorkflowStage,
  WorkflowType,
} from '../types/outreach'

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const STAGE_LABELS: Record<string, string> = {
  interested: 'Interested',
  showcase_updated: 'Showcase updated',
  product_list_sent: 'List sent',
  product_selected: 'Selected',
  sample_requested: 'Requested',
  sample_approved: 'Approved',
  not_started: 'Not started',
  negotiating: 'Negotiating',
  offer_sent: 'Offer sent',
  accepted: 'Accepted',
  completed: 'Completed',
  declined: 'Declined',
}

function stageLabel(stage?: WorkflowStage | string): string {
  return stage ? STAGE_LABELS[stage] ?? stage : 'Not started'
}

const WF_DOT: Record<WorkflowType, string> = { sample: 'bg-[#1352BF]', paid: 'bg-[#7C3AED]' }
const WF_LABEL: Record<WorkflowType, string> = { sample: 'Sample', paid: 'Paid' }

// Map each status label back to the workflow track it belongs to. Used to
// provision a workflow on the fly when a creator has none yet (so the status
// dropdown is never disabled).
const STAGE_WORKFLOW: Record<string, WorkflowType> = {
  interested: 'sample',
  showcase_updated: 'sample',
  product_list_sent: 'sample',
  product_selected: 'sample',
  sample_requested: 'sample',
  sample_approved: 'sample',
  not_started: 'sample',
  negotiating: 'paid',
  offer_sent: 'paid',
  accepted: 'paid',
  completed: 'paid',
  declined: 'paid',
}

// Maps an inbox category to the reply-draft scenario so the AI's system prompt
// matches the situation (paid vs samples vs follow-up vs ...). Mirrors Inbox.
const CATEGORY_TO_SCENARIO: Record<InboxCategory, string> = {
  needs_reply: 'general',
  follow_up: 'follow_up',
  showcase: 'showcase_collab',
  samples: 'samples',
  paid: 'paid',
}

// Pull a few of Alex's past replies in similar situations so the AI draft
// sounds like him, not a generic LLM. Scoring: same category + keyword overlap
// with the thread subject and current message. Mirrors the classic Inbox.
const pickReplyExamples = async (
  ctxText: string,
  cat?: InboxCategory | null,
): Promise<{ subject?: string; body: string }[]> => {
  try {
    const history = await getOutreachService().listReplyHistory(300)
    const ctxWords = new Set(ctxText.split(/[^a-z0-9]+/).filter((w) => w.length > 3))
    return history
      .map((h) => {
        const hText = `${h.subject ?? ''} ${h.body} ${h.threadSubject ?? ''}`.toLowerCase()
        const hWords = hText.split(/[^a-z0-9]+/).filter((w) => w.length > 3)
        const overlap = [...new Set(hWords)].filter((w) => ctxWords.has(w)).length
        const catMatch = h.category && cat && h.category === cat ? 2 : 0
        return { h, score: overlap + catMatch }
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((s) => ({ subject: s.h.subject ?? undefined, body: s.h.body }))
  } catch {
    return []
  }
}

function displayName(record: CreatorRecord | null): string {
  if (record?.email) {
    const local = record.email.split('@')[0].replace(/[._\d]+/g, ' ').trim()
    if (local) return local.replace(/\b\w/g, (c) => c.toUpperCase())
  }
  if (record?.normalizedTiktok) {
    const h = record.normalizedTiktok.replace(/[._]+/g, ' ').trim()
    if (h) return h.replace(/\b\w/g, (c) => c.toUpperCase())
  }
  const id = (record?.id ?? '').replace(/^perf:/, '')
  return id ? `#${id}` : '—'
}

function avatarSeed(record: CreatorRecord | null): string {
  // Canonical, single-source seed: the same creator renders the same avatar in
  // every view (inbox list, chat, profile). Normalized email → TikTok handle →
  // id, in that order.
  if (record?.normalizedEmail) return record.normalizedEmail
  if (record?.email) return record.email.split('@')[0]
  if (record?.normalizedTiktok) return record.normalizedTiktok
  return record ? `u${record.id}` : 'user'
}

/** One source of truth for a creator's avatar (seed + initial letter). */
function avatarFor(record: CreatorRecord | null, nameOverride?: string): { seed: string; letter: string } {
  const name = nameOverride || displayName(record)
  const letter = (name || '?')[0]?.toUpperCase() ?? '?'
  return { seed: avatarSeed(record), letter }
}

function fmtNum(v?: number | null): string {
  if (v == null) return '—'
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  return String(v)
}

function relTime(iso?: string): string {
  if (!iso) return ''
  try {
    const diff = Date.now() - new Date(iso).getTime()
    const m = Math.floor(diff / 60_000)
    if (m < 1) return 'just now'
    if (m < 60) return `${m}m`
    const h = Math.floor(m / 60)
    if (h < 24) return `${h}h`
    return `${Math.floor(h / 24)}d`
  } catch {
    return ''
  }
}

function fmtDate(iso?: string): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

const chip = 'inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-medium text-gray-600'

const AVATAR_GRADIENTS: [string, string][] = [
  ['#2E6BD8', '#0A2A6B'],
  ['#7C3AED', '#2E1065'],
  ['#DB2777', '#701A75'],
  ['#0284C7', '#0C4A6E'],
  ['#059669', '#064E3B'],
  ['#D97706', '#78350F'],
]

function avatarGradient(seed: string): [string, string] {
  let h = 0
  const s = (seed || 'user').toLowerCase()
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return AVATAR_GRADIENTS[Math.abs(h) % AVATAR_GRADIENTS.length]
}

/** Deterministic local avatar — gradient + initial, no network call (fast). */
function AvatarImg({ seed, letter }: { seed: string; letter: string }) {
  const [from, to] = avatarGradient(seed)
  return (
    <span
      className="relative flex h-full w-full shrink-0 items-center justify-center overflow-hidden"
      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
      aria-hidden
    >
      <span className="text-sm font-bold text-white">{letter}</span>
    </span>
  )
}

/**
 * Tapback avatar. Downloads https://tapback.co/api/avatar/{name}.webp once per
 * creator and caches it (module-level), so every pane — inbox list, chat, and
 * detail — renders the identical image without re-fetching. While loading or on
 * error it falls back to the deterministic gradient + initial.
 */
const tapbackCache = new Map<string, string>()

function dataUrlFromBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('read failed'))
    reader.readAsDataURL(blob)
  })
}

async function loadTapback(name: string): Promise<string> {
  const key = (name || 'user').toLowerCase()
  const cached = tapbackCache.get(key)
  if (cached !== undefined) return cached
  try {
    const res = await fetch(`https://tapback.co/api/avatar/${encodeURIComponent(key)}.webp`)
    if (!res.ok) throw new Error('not ok')
    const url = await dataUrlFromBlob(await res.blob())
    tapbackCache.set(key, url)
    return url
  } catch {
    tapbackCache.set(key, '')
    return ''
  }
}

function TapbackAvatar({ seed, letter }: { seed: string; letter: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void loadTapback(seed).then((u) => {
      if (active) setSrc(u || null)
    })
    return () => {
      active = false
    }
  }, [seed])
  if (!src) return <AvatarImg seed={seed} letter={letter} />
  return (
    <span className="relative flex h-full w-full shrink-0 items-center justify-center overflow-hidden">
      <img src={src} alt="" className="h-full w-full object-cover" />
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* LEFT — Creator data list (categories + bulk, like Inbox)            */
/* ------------------------------------------------------------------ */

type FilterKey = 'all' | InboxCategory

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'needs_reply', label: 'Needs reply' },
  { key: 'follow_up', label: 'Follow-up' },
  { key: 'showcase', label: 'Showcase' },
  { key: 'paid', label: 'Paid' },
]

// --- Event Track (Performa tab) chip helpers ------------------------------

const CHIP_FILTERS: { key: ChipStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'showcase', label: 'Showcase' },
  { key: 'posting', label: 'Posting' },
  { key: 'gmv', label: 'GMV' },
]

type PerfSortKey = 'auto' | 'gmv_desc' | 'newest' | 'videos_desc'
type PerfSortOption = { key: PerfSortKey; label: string }

const PERF_SORTS: Record<ChipStatus | 'all', PerfSortOption[]> = {
  all: [{ key: 'auto', label: 'Default (chip)' }],
  gmv: [
    { key: 'auto', label: 'GMV tertinggi' },
    { key: 'newest', label: 'Terbaru (bulan)' },
  ],
  posting: [
    { key: 'auto', label: 'Video terbanyak' },
    { key: 'newest', label: 'Terbaru (bulan)' },
  ],
  showcase: [{ key: 'auto', label: 'Default' }],
  not_started: [{ key: 'auto', label: 'Default' }],
}

/** Default active sort per filter. */
const PERF_DEFAULT_SORT: Record<ChipStatus | 'all', PerfSortKey> = {
  all: 'auto',
  gmv: 'auto',
  posting: 'auto',
  showcase: 'auto',
  not_started: 'auto',
}

const CHIP_DOT: Record<ChipStatus, string> = {
  not_started: 'bg-gray-300',
  showcase: 'bg-violet-400',
  posting: 'bg-sky-400',
  gmv: 'bg-emerald-500',
}

const CHIP_PILL: Record<ChipStatus, string> = {
  not_started: 'bg-gray-100 text-gray-500 border-gray-200',
  showcase: 'bg-violet-50 text-violet-700 border-violet-200',
  posting: 'bg-sky-50 text-sky-700 border-sky-200',
  gmv: 'bg-emerald-50 text-emerald-700 border-emerald-200',
}

const fmtMoney = (n: number) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 })

/** One clean metric line per tier: GMV -> $ (+prev mo), Posting -> videos. */
function perfMetricLine(s: PerfSignal): string {
  const parts: string[] = []
  switch (s.chip) {
    case 'gmv':
      parts.push(`${fmtMoney(s.gmv)} GMV`)
      if (s.videos > 0) parts.push(`${s.videos} video${s.videos === 1 ? '' : 's'}`)
      if (s.prevGmv && s.prevGmv > 0) parts.push(`vs ${fmtMoney(s.prevGmv)} last mo`)
      break
    case 'posting':
      parts.push(`${s.videos} video${s.videos === 1 ? '' : 's'}`)
      if (s.prevVideos && s.prevVideos > 0) parts.push(`vs ${s.prevVideos} last mo`)
      break
    case 'showcase':
      parts.push('showcase')
      break
    default:
      parts.push(s.gmv > 0 ? `${fmtMoney(s.gmv)} GMV` : 'No activity yet')
  }
  return parts.join(' · ')
}

/**
 * Sort performer rows by the given key (respecting chip order for "auto").
 *
 * `needByHandle` maps a perf handle to a contact-need score (0 = not
 * contacted / never chatted → lowest; 3 = fully engaged). For the showcase and
 * posting tiers we surface the highest-need creators first (unanswered /
 * not-chatted on top) so we keep TikTok momentum; the GMV tier keeps its
 * existing default (highest GMV first).
 */
function sortPerf(a: PerfSignal[], key: PerfSortKey, needByHandle?: Map<string, number>): PerfSignal[] {
  const arr = [...a]
  switch (key) {
    case 'gmv_desc':
      arr.sort((x, y) => y.gmv - x.gmv)
      break
    case 'newest':
      arr.sort((x, y) => {
        const mx = x.month || ''
        const my = y.month || ''
        if (mx && my && mx !== my) return mx > my ? -1 : 1
        return y.gmv - x.gmv
      })
      break
    case 'videos_desc':
      arr.sort((x, y) => y.videos - x.videos)
      break
    default:
      arr.sort((x, y) => {
        const ci = CHIP_ORDER.indexOf(x.chip) - CHIP_ORDER.indexOf(y.chip)
        if (ci !== 0) return ci
        // Showcase / posting: highest-need (unanswered / not-chatted) first.
        if (x.chip === 'showcase' || x.chip === 'posting') {
          const nx = needByHandle?.get(x.handle) ?? 3
          const ny = needByHandle?.get(y.handle) ?? 3
          if (nx !== ny) return nx - ny
        }
        // GMV (and ties) keep the default: highest GMV first.
        return y.gmv - x.gmv
      })
  }
  return arr
}

function chipDetailFrom(sig: PerfSignal): ChipDetail {
  if (sig.chip === 'gmv') {
    return {
      status: 'gmv',
      gmvDetail: fmtMoney(sig.gmv),
      evidenceLine: `GMV ${fmtMoney(sig.gmv)} · ${sig.orders} order`,
    }
  }
  switch (sig.chip) {
    case 'posting':
      return { status: 'posting', gmvDetail: '', evidenceLine: `${sig.videos} video · ${sig.liveStreams} LIVE` }
    case 'showcase':
      return { status: 'showcase', gmvDetail: '', evidenceLine: `${sig.showcaseProducts} produk showcase` }
    default:
      return { status: 'not_started', gmvDetail: '', evidenceLine: 'No activity yet' }
  }
}

/**
 * Senders deliberately held back from blasts — their threads always stay visible
 * as follow-ups, even when archived, matched, or already engaged. Mirrors the
 * classic Inbox's `protectedThreads` rule.
 */
const PROTECTED_FOLLOWUP_SENDERS = ['creator.example.011@example.com', 'creator.example.012@example.com']

const CAT_DOT: Record<InboxCategory, string> = {
  needs_reply: 'bg-rose-400',
  follow_up: 'bg-amber-400',
  showcase: 'bg-sky-400',
  samples: 'bg-[#1352BF]',
  paid: 'bg-emerald-500',
}

const CAT_LABEL: Record<InboxCategory, string> = {
  needs_reply: 'Needs reply',
  follow_up: 'Follow-up',
  showcase: 'Showcase',
  samples: 'Samples',
  paid: 'Paid',
}

type BulkTemplate = { name: string; subject: string; body: string }

type LastMsgMeta = {
  direction: string
  receivedAt: string
  messageId: string
  body?: string
  fromAddress?: string
  matchStatus?: string
  outlookEntryId?: string | null
  outlookMessageId?: string | null
}

/**
 * Resolve the Outlook entry/message id of the LAST inbound message in a thread.
 * The outbound flow's Condition_1 gates on reply_to_outlook_id starting with
 * "AAMkAD" — if it's null the email is sent as a NEW standalone message instead
 * of a reply inside the thread. So we must always attach the last inbound
 * message's outlook id (not the last message overall, which may be outbound).
 */
function lastInboundOutlookId(msgs: Message[]): string | undefined {
  const inbound = [...msgs]
    .filter((m) => m.direction === 'inbound')
    .sort(sortMessagesOldestFirst)
    .pop()
  if (!inbound) return undefined
  return inbound.outlookEntryId ?? inbound.outlookMessageId ?? undefined
}

const DEFAULT_BULK_TEMPLATE: BulkTemplate = {
  name: 'Personalized',
  subject: 'Re: {campaign}',
  body:
    '{{last_msg_block}}Hey {name}, it\'s been {days_phrase} since you said "{last_message}". Just wanted to make sure everything\'s okay on your end.{{/last_msg_block}}' +
    '{{no_last_msg_block}}Hey {name}, it\'s been {days_phrase} since we last spoke. Just wanted to make sure everything\'s okay on your end.{{/no_last_msg_block}}\n\n' +
    '{{goal}}I remember we set a goal here: {goal}. I\'d love to help you hit it.{{/goal}}\n\n' +
    'btw {name}, I have had several creators hit $15K/week working with me on {campaign}, and I would love to help you do the same, to grow your content, increase your GMV, and build a personalized TikTok strategy.\n\n' +
    "Here's what I offer if you're interested in joining our campaign (live/videos too):\n" +
    '- Higher commission up to 34%\n' +
    '- Free PR packages from top brands\n' +
    '- Flash sale vouchers\n' +
    '- Ad boosts\n' +
    '- Paid collabs for top performers\n\n' +
    'Just let me know when you are interested!\n\nBest,\nAlex',
}

/** Follow-up template — the canonical "re-engage" message used when blasting
 *  a creator who already has a conversation/thread (routed through it). This is
 *  Alex's rich follow-up copy (name, days idle, campaign, $15K/week offer). */
const FOLLOWUP_TEMPLATE: BulkTemplate = DEFAULT_BULK_TEMPLATE

/**
 * Paid — rates received. Acknowledges the creator's rate card, confirms they've
 * been added to the showcase, and frames the first video as the mandatory
 * initial step of the paid collaboration. Built-in so it's always available in
 * the Inbox bulk dropdown regardless of what's seeded in the DB.
 */
const PAID_TEMPLATE: BulkTemplate = {
  name: 'Paid — Rates Received',
  subject: 'Re: Paid Collaboration — Next Steps',
  body:
    'Hi {name},\n\n' +
    'Thank you for sharing your rates — I appreciate it.\n\n' +
    'To move forward, I\'ve added you to our showcase and scheduled your first video as the initial step of this collaboration. Please note that producing this video is required to proceed.\n\n' +
    'Once your video is live, send me the link or your Ad Code so I can help boost it.\n\n' +
    'Best,\nAlex',
}

/** Built-in bulk templates keyed by their dropdown value (always available). */
const BUILTIN_BULK_TEMPLATES: Record<string, BulkTemplate> = {
  paid: PAID_TEMPLATE,
}

/**
 * Build the human-facing blast-result notice. Centralizes the auto-spread
 * ("don't re-click") and dedup-skip reporting so both blasts stay consistent.
 */
function formatBlastNotice(opts: {
  queued: number
  viaThread: number
  skippedByReason: Map<string, number>
  daysWarm: number
  daysCold: number
}): string {
  const { queued, viaThread, skippedByReason, daysWarm, daysCold } = opts
  const parts: string[] = []
  if (queued > 0) {
    const via = viaThread > 0 ? ` (${viaThread} replied through their existing thread)` : ''
    parts.push(`Queued ${queued} draft${queued === 1 ? '' : 's'} for review${via}.`)
  }
  if (daysWarm > 1 || daysCold > 1) {
    const spread: string[] = []
    if (daysWarm > 1) spread.push(`warm ~${daysWarm} days`)
    if (daysCold > 1) spread.push(`cold ~${daysCold} days`)
    parts.push(`Auto-spread over ${spread.join(', ')} — no need to re-click.`)
  }
  if (skippedByReason.size > 0) {
    const total = [...skippedByReason.values()].reduce((a, b) => a + b, 0)
    const detail = [...skippedByReason.entries()].map(([k, n]) => `${n} ${k}`).join('; ')
    parts.push(`${total} skipped — ${detail}.`)
  }
  parts.push('Approve them in the outbox to send — Power Automate handles delivery in production.')
  return parts.join('\n')
}

/** Limit picker for bulk sends: All / 25 / 50 / 100, shown as chips. */
function BulkLimitChips({ value, onChange }: { value: 'all' | number; onChange: (v: 'all' | number) => void }) {
  const opts: Array<{ label: string; val: 'all' | number }> = [
    { label: 'All', val: 'all' },
    { label: '25', val: 25 },
    { label: '50', val: 50 },
    { label: '100', val: 100 },
  ]
  return (
    <div className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-gray-200 bg-white p-0.5">
      {opts.map((o) => (
        <button
          key={o.label}
          type="button"
          onClick={() => onChange(o.val)}
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
            value === o.val ? 'bg-[#1352BF] text-white' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/**
 * Demo template shown in the Template Library so the owner has a visible,
 * editable example right away. It is a seed only — the owner edits and saves
 * it as a real DB template (nothing is created until they hit Simpan).
 */
const DEMO_TEMPLATE = {
  name: 'Showcase Strategi A (contoh)',
  subject: 'Re: {campaign} — mau bantu kamu ke $15K?',
  body:
    'Hey {name},\n\n' +
    'Saya lihat showcase kamu di {campaign} — potensi kamu besar. Saya pengen bantu kamu naikin GMV dan ngembangin konten TikTok kamu.\n\n' +
    'Yang saya tawarkan:\n' +
    '- Komisi lebih tinggi sampai 34%\n' +
    '- Paket PR gratis dari brand top\n' +
    '- Voucher flash sale\n\n' +
    'Mau saya jelasin detailnya? Balas aja ya!',
}

function CreatorDataList({
  selectedId,
  onSelect,
  onPerfCompose,
  reloadKey,
  perfByHandle,
}: {
  selectedId: string | null
  onSelect: (id: string, threadId?: string, record?: CreatorRecord | null, category?: InboxCategory | null) => void
  onPerfCompose?: (seed: { handle: string; subject: string; body: string; email?: string }) => void
  reloadKey?: number
  perfByHandle: Map<string, PerfSignal>
}) {
  // Staging runs the exact production UI but must never send. The branch flag
  // (CF_PAGES_BRANCH=staging) is the single source of truth — production
  // (master) is always fully active. This disables ALL send surfaces on staging.
  const stagingReadOnly = IS_STAGING_READONLY
  const [q, setQ] = useState('')
  const [creators, setCreators] = useState<CreatorRecord[]>([])
  // Full creator catalog (paged from the proxy) so every thread owner has its
  // real record — including normalizedTiktok — even when it falls outside the
  // search-limited resolveCreators(200) window. Without this, the Performa tab
  // cannot link a handle to its existing conversation (synthetic placeholder has
  // no tiktok handle), which silently hid conversation histories.
  const [allCreators, setAllCreators] = useState<CreatorRecord[]>([])
  const { suppressions: suppressionRows } = useCreatorSuppressions()
  const [loading, setLoading] = useState(true)
  const [openTasks, setOpenTasks] = useState<FollowupTask[]>([])
  const [allThreads, setAllThreads] = useState<Thread[]>([])
  // Full message list — used for Phase A email↔creator enrichment (read-only).
  const [allMessages, setAllMessages] = useState<Message[]>([])
  // Threads whose newest inbound sender is in PROTECTED_FOLLOWUP_SENDERS. They
  // are kept visible as follow-ups even when archived / engaged, matching the
  // classic Inbox's protectedThreads rule.
  const [protectedThreadIds, setProtectedThreadIds] = useState<Set<string>>(new Set())
  // Server-authoritative set of thread ids currently due for a follow-up (the
  // same cadence rule the dashboard card uses). It drives the Follow-up category
  // so the inbox pane shows exactly what the card reports.
  const [dueFollowupThreadIds, setDueFollowupThreadIds] = useState<Set<string>>(new Set())
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [lastMsgMeta, setLastMsgMeta] = useState<Record<string, LastMsgMeta>>({})
  const [candidates, setCandidates] = useState<ClassificationCandidate[]>([])
  const [campaigns, setCampaigns] = useState<CampaignContext[]>([])

  // Categories + bulk
  const [filter, setFilter] = useState<FilterKey>('all')
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set())
  const [bulkTpl, setBulkTpl] = useState('')
  const [bulkStaggerMin, setBulkStaggerMin] = useState(5)
  const [bulkLimit, setBulkLimit] = useState<'all' | number>('all')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkNote, setBulkNote] = useState('')
  const [templates, setTemplates] = useState<ReplyTemplate[]>([])
  // Event Track (performa usee) — read-only overlay, staging-only.
  // perfByHandle is lifted to InboxThreeCol so both the creator list and the
  // ChatPane (AI-reply personalization) share the same perf map.

  // Dual-tab: "Inbox" (email threads) vs "Performa" (usee performance).
  const [source, setSource] = useState<'inbox' | 'performa'>('inbox')
  const [perfRows, setPerfRows] = useState<PerfSignal[]>([])
  const [chipFilter, setChipFilter] = useState<ChipStatus | 'all'>('all')
  const [perfConnectFilter, setPerfConnectFilter] = useState<'all' | 'connected' | 'unmatched'>('all')
  const [perfSort, setPerfSort] = useState<PerfSortKey>('auto')
  const [perfQuery, setPerfQuery] = useState('')
  // Bulk blast (unmatched) selection — handles selected for a one-message blast.
  const [perfBulk, setPerfBulk] = useState<Set<string>>(new Set())
  const [perfBulkBusy, setPerfBulkBusy] = useState(false)
  const [perfBulkNotice, setPerfBulkNotice] = useState<string | null>(null)
  const [perfBulkActive, setPerfBulkActive] = useState(false)
  const [perfBulkStaggerMin, setPerfBulkStaggerMin] = useState(5)
  const [perfBulkLimit, setPerfBulkLimit] = useState<'all' | number>('all')
  // Template library (bulk toolbar): manage saved DB templates.
  const [templateLibOpen, setTemplateLibOpen] = useState(false)
  const [libTemplates, setLibTemplates] = useState<ReplyTemplate[]>([])
  const [libBusy, setLibBusy] = useState(false)
  const [libMsg, setLibMsg] = useState<string | null>(null)
  const [libDraft, setLibDraft] = useState<{ id?: string; name: string; subject: string; body: string } | null>(null)
  // Virtualized list (windows): only render the visible slice.
  const [scrollTop, setScrollTop] = useState(0)
  const perfListRef = useRef<HTMLDivElement | null>(null)
  // Modal action hub for a selected performer.
  const [newOutreach, setNewOutreach] = useState<{
    handle: string
    sig: PerfSignal
    state: PerfContactState
    ownerId?: string
    threadId?: string
  } | null>(null)
  const [stateInfo, setStateInfo] = useState<PerfStateInfo | null>(null)
  const [timelineLoading, setTimelineLoading] = useState(false)
  const [outreachBusy, setOutreachBusy] = useState(false)
  const [outreachNotice, setOutreachNotice] = useState<string | null>(null)
  // Editable message-bar composer for the Performa action hub (draft-first).
  const [outreachSubject, setOutreachSubject] = useState('')
  const [outreachBody, setOutreachBody] = useState('')
  // Phase A bridge: performer handle → creator/email/matching thread (read-only).
  const [bridgeByHandle, setBridgeByHandle] = useState<Map<string, PerfBridgeLink>>(new Map())
  // Creator-hub reply/contact matches (read-only) — authoritative "she replied".
  const [hubMatchByHandle, setHubMatchByHandle] = useState<Map<string, HubMatch>>(new Map())
  // Outbox rows (draft/approved/sending/sent) per thread/creator — used to hide
  // "handled" performers from the Showcase view until they reply or a follow-up
  // cadence re-opens. `sent` is included so cold/unmatched performers (which have
  // no thread to archive) stay hidden for the whole wait cycle, not just while a
  // draft is queued.
  const [outboxByThread, setOutboxByThread] = useState<Map<string, OutboxItem>>(new Map())
  const [outboxByCreator, setOutboxByCreator] = useState<Map<string, OutboxItem>>(new Map())
  // Cold/unmatched drafts have no thread/creator id, so they can only be linked
  // back to a performer by their recipient email (to_address).
  const [outboxByEmail, setOutboxByEmail] = useState<Map<string, OutboxItem>>(new Map())

  // Reload outbox so handled performers are hidden from the Showcase view
  // immediately after a bulk/single send — no need to wait for a full page reload.
  const reloadActiveOutbox = useCallback(() => {
    // Fetch ALL outbox rows (paginated), not just the newest 200. The hide logic
    // keys on these rows, so a handled email must stay hidden even after many
    // newer sends push its row beyond the old 200-row limit (which was causing
    // blasted creators to reappear once the queue grew past 200).
    const PAGE = 1000
    const loadAll = async (): Promise<OutboxItem[]> => {
      const items: OutboxItem[] = []
      let offset = 0
      for (;;) {
        const page = await getOutreachService()
          .listOutbox({ limit: PAGE, offset })
          .catch(() => [])
        items.push(...page)
        if (page.length < PAGE) break
        offset += PAGE
      }
      return items
    }
    void loadAll().then((items) => {
      const byThread = new Map<string, OutboxItem>()
      const byCreator = new Map<string, OutboxItem>()
      const byEmail = new Map<string, OutboxItem>()
      for (const it of items) {
        if (
          it.status !== 'draft' &&
          it.status !== 'approved' &&
          it.status !== 'sending' &&
          it.status !== 'sent'
        ) {
          continue
        }
        if (it.threadId) byThread.set(it.threadId, it)
        if (it.creatorId) byCreator.set(it.creatorId, it)
        const email = it.toAddress?.trim().toLowerCase()
        if (email && !it.threadId && !it.creatorId) byEmail.set(email, it)
      }
      setOutboxByThread(byThread)
      setOutboxByCreator(byCreator)
      setOutboxByEmail(byEmail)
    })
  }, [])

  // Suppressed TikTok handles (lowercased, no '@') — used to hide blocked/deleted
  // creators from the Performa pane. Pure client-side, so staging stays read-only.
  const suppressedTiktoks = useMemo(() => {
    const s = new Set<string>()
    for (const sup of suppressionRows) {
      if (sup.normalizedTiktok) s.add(sup.normalizedTiktok.toLowerCase().replace(/^@/, ''))
    }
    return s
  }, [suppressionRows])

  useEffect(() => {
    if (!EVENT_TRACK_ENABLED || source !== 'performa') return
    let active = true
    const apply = () => {
      void fetchPerfRows().then((rows) => {
        if (!active) return
        const visible = rows.filter((r) => !suppressedTiktoks.has(r.handle.toLowerCase().replace(/^@/, '')))
        setPerfRows(visible)
      })
    }
    apply()
    const unsub = subscribePerf(apply)
    // Q3: periodic background refresh — the office data updates daily and GMV
    // grows, so poll quietly every 30s. Reads are read-only + debounced; the UI
    // is never blocked (snapshot-first).
    startPerfPolling(30_000)
    return () => {
      active = false
      unsub()
    }
  }, [source, suppressedTiktoks])

  // Phase A bridge: resolve performer handles → creator/email/thread (read-only).
  useEffect(() => {
    if (!EVENT_TRACK_ENABLED || source !== 'performa') return
    if (perfRows.length === 0 || allMessages.length === 0) return
    let active = true
    const handles = perfRows.map((r) => r.handle)
    void resolvePerfHandles(handles, allMessages).then((m) => {
      if (active) setBridgeByHandle(m)
    })
    return () => {
      active = false
    }
  }, [source, perfRows, allMessages])

  // Creator-hub reply/contact matches: authoritative "she replied" + outreach
  // email. Read-only; bounded to the visible perf window so it stays fast.
  useEffect(() => {
    if (!EVENT_TRACK_ENABLED || source !== 'performa') return
    if (perfRows.length === 0) return
    let active = true
    const handles = perfRows.slice(0, 400).map((r) => r.handle)
    void fetchHubMatches(handles).then((list) => {
      if (!active) return
      const m = new Map<string, HubMatch>()
      for (const x of list) m.set(x.handle.toLowerCase().replace(/^@/, ''), x)
      setHubMatchByHandle(m)
    })
    return () => {
      active = false
    }
  }, [source, perfRows])

  const messagesByThread = useMemo(() => {
    const m = new Map<string, Message[]>()
    for (const msg of allMessages) {
      if (!msg.threadId) continue
      const list = m.get(msg.threadId) ?? []
      list.push(msg)
      m.set(msg.threadId, list)
    }
    return m
  }, [allMessages])

  // Phase A: enrich unmatched threads ("thread:<id>") with the resolved creator so
  // perf badges + identity appear on more rows. Read-only, staging-only.
  const [enrichedOwners, setEnrichedOwners] = useState<Map<string, CreatorRecord>>(new Map())
  useEffect(() => {
    if (!EVENT_TRACK_ENABLED || allThreads.length === 0) return
    let active = true
    void enrichUnmatchedFromMessages(allThreads, messagesByThread).then((m) => {
      if (active) setEnrichedOwners(m)
    })
    return () => {
      active = false
    }
  }, [allThreads, messagesByThread])

  useEffect(() => {
    const svc = getOutreachService()
    void svc.listFollowupTasks({ status: 'open' }).then(setOpenTasks).catch(() => setOpenTasks([]))
    void svc.listThreads().then(setAllThreads).catch(() => setAllThreads([]))
    void svc.listCandidates().then(setCandidates).catch(() => setCandidates([]))
    void svc.listCampaigns().then(setCampaigns).catch(() => setCampaigns([]))
    void svc.getReplyTemplates().then((m) => setTemplates(Object.values(m).flat())).catch(() => setTemplates(Object.values(DEFAULT_TEMPLATE_FOLDERS).flat()))
    // Protected threads: any thread whose newest inbound sender is held back from
    // blasts stays visible as a follow-up (mirrors classic Inbox protectedThreads).
    void svc.listMessages({}).then((msgs) => {
      setAllMessages(msgs)
      const set = new Set<string>()
      for (const m of msgs) {
        if (m.direction !== 'inbound' || !m.threadId) continue
        if (PROTECTED_FOLLOWUP_SENDERS.includes((m.fromAddress || '').toLowerCase())) set.add(m.threadId)
      }
      setProtectedThreadIds(set)
    }).catch(() => undefined)
    void svc.listFollowupDueThreadIds().then((ids) => setDueFollowupThreadIds(new Set(ids))).catch(() => setDueFollowupThreadIds(new Set()))
    // Active outbox (draft/approved/sending) — used to hide "handled" performers
    // from the Showcase view until they reply.
    reloadActiveOutbox()
  }, [reloadKey, reloadActiveOutbox])

  // Load the full creator catalog once (paged from the proxy) so the Performa
  // tab can resolve a handle → existing conversation even for creators outside
  // the search-limited resolveCreators(200) window. Read-only.
  useEffect(() => {
    let active = true
    void getOutreachService()
      .listAllCreators()
      .then((rows) => {
        if (active && Array.isArray(rows)) setAllCreators(rows)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    const t = setTimeout(() => {
      void getOutreachService()
        .resolveCreators({ search: q, limit: 200 })
        .then((rows) => {
          if (active) setCreators(rows)
        })
        .catch(() => {
          if (active) setCreators([])
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 220)
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [q])

  // Latest thread per owner. Group by creatorId when we have one; otherwise key
  // by the thread itself ("thread:<id>") so conversations that are not yet
  // matched to a creator still appear — never hiding history. Non-archived
  // threads always show. Archived threads are re-added ONLY when the server
  // says the follow-up is still due and the creator has NOT been blasted yet
  // (first follow-up pending — cadence stage 1), so the daily "who hasn't
  // answered" loop stays visible until the creator replies. Creators who
  // already received a follow-up ("blasted") stay archived and don't reappear.
  const threadByCreator = useMemo(() => {
    const map = buildThreadByCreator(allThreads)
    for (const t of allThreads) {
      if (!t.archivedAt) continue
      if (!dueFollowupThreadIds.has(t.id)) continue
      const key = t.creatorId ?? `thread:${t.id}`
      const prev = map.get(key)
      if (!prev || !prev.lastMessageAt || (t.lastMessageAt && t.lastMessageAt > prev.lastMessageAt)) {
        map.set(key, t)
      }
    }
    return map
  }, [allThreads, protectedThreadIds, dueFollowupThreadIds])

  // Canonical owner list: every creator that owns a visible (non-archived) thread,
  // enriched from resolveCreators when available, with a synthetic fallback so
  // history is never hidden just because the creators-proxy returned little/nothing.
  const creatorsById = useMemo(() => {
    const m = new Map<string, CreatorRecord>()
    for (const c of creators) if (c.id) m.set(c.id, c)
    // Layer the full catalog so every thread owner has its real record even when
    // it falls outside the search-limited set (fixes Performa handle→thread link).
    for (const c of allCreators) if (c.id) m.set(c.id, c)
    return m
  }, [creators, allCreators])

  // Merge Phase A enrichment (resolved email→creator) into the creator map so
  // unmatched threads inherit identity/perf badges.
  const mergedCreatorsById = useMemo(() => {
    if (enrichedOwners.size === 0) return creatorsById
    const m = new Map(creatorsById)
    for (const [k, rec] of enrichedOwners) m.set(k, rec)
    return m
  }, [creatorsById, enrichedOwners])

  const ownerList = useMemo(
    () =>
      buildOwnerList(threadByCreator.keys(), mergedCreatorsById).filter((rec) => {
        let normalizedEmail = rec.normalizedEmail
        const normalizedTiktok = rec.normalizedTiktok
        // Unmatched threads (keyed "thread:<id>") have no creator record; fall
        // back to the thread's newest inbound sender so Delete/Block by email
        // also hides them (previously these leaked through the sidebar).
        if (!normalizedEmail && !normalizedTiktok && rec.id?.startsWith('thread:')) {
          const t = threadByCreator.get(rec.id)
          const msgs = t ? messagesByThread.get(t.id) ?? [] : []
          const sender = [...msgs].reverse().find((m) => m.direction === 'inbound')?.fromAddress
          if (sender) normalizedEmail = normalizeEmail(sender)
        }
        return !isSuppressed(suppressionRows, { normalizedEmail, normalizedTiktok })
      }),
    [threadByCreator, mergedCreatorsById, suppressionRows, messagesByThread],
  )

  // Q2 dedup: a creator who has reached a USEE stage (showcase/posting/GMV)
  // belongs in Performance, not Inbox. Build the set of handles with stage
  // activity so we can hide them from the Inbox left list (unique, no dup).
  const activePerfHandles = useMemo(() => {
    const s = new Set<string>()
    for (const r of perfRows) {
      if (r.chip === 'showcase' || r.chip === 'posting' || r.chip === 'gmv') {
        s.add(r.handle.toLowerCase().replace(/^@/, ''))
      }
    }
    return s
  }, [perfRows])

  // Non-duplicated inbox list: hide creators who already have a USEE stage
  // (they live in Performance), so each creator appears once across Inbox/Perf.
  const dedupOwnerList = useMemo(() => {
    return ownerList.filter((rec) => {
      const h = rec.normalizedTiktok?.toLowerCase().replace(/^@/, '')
      return !h || !activePerfHandles.has(h)
    })
  }, [ownerList, activePerfHandles])

  // Phase A bridge: performer handle → email (for "Send first email" targeting).
  const bridgeEmailByHandle = useMemo(() => {
    const m = new Map<string, string>()
    for (const [handle, link] of bridgeByHandle) {
      if (link.email) m.set(handle, link.email)
    }
    return m
  }, [bridgeByHandle])

  // Outreach-creator email by TikTok handle (the same store the Inbox uses), so
  // a perf creator we already have in the outreach DB resolves even if USEE's
  // master record lacks a contact.
  const emailByHandleFromCreators = useMemo(() => {
    const m = new Map<string, string>()
    for (const rec of mergedCreatorsById.values()) {
      if (rec.normalizedTiktok && rec.email) m.set(rec.normalizedTiktok.toLowerCase(), rec.email)
    }
    return m
  }, [mergedCreatorsById])

  // M3/M4: performa owner map that INCLUDES archived threads, so archived or
  // reactivated performers stay visible and their state is derivable.
  const perfThreadByOwner = useMemo(() => {
    const map = new Map<string, Thread>()
    for (const t of allThreads) {
      const key = t.creatorId ?? `thread:${t.id}`
      const prev = map.get(key)
      if (!prev || !prev.lastMessageAt || (t.lastMessageAt && t.lastMessageAt > prev.lastMessageAt)) {
        map.set(key, t)
      }
    }
    return map
  }, [allThreads])

  const perfHandleToOwner = useMemo(() => {
    const m = new Map<string, string>()
    // Include ALL thread owners — archived included — so performers whose only
    // conversation is archived still link to it. Keyed with the same owner key
    // perfThreadByOwner uses, resolved through the full creator record. Without
    // this, a matched-but-archived performer fell back to "New contact" even
    // though its conversation exists (e.g. Gio / Lynette collab threads).
    for (const [ownerKey] of perfThreadByOwner) {
      const rec = mergedCreatorsById.get(ownerKey)
      if (rec?.normalizedTiktok && !m.has(rec.normalizedTiktok.toLowerCase())) {
        m.set(rec.normalizedTiktok.toLowerCase(), ownerKey)
      }
    }
    // Active (non-archived) owners as a fallback, then bridge links.
    for (const rec of ownerList) {
      if (rec.normalizedTiktok && !m.has(rec.normalizedTiktok.toLowerCase())) {
        m.set(rec.normalizedTiktok.toLowerCase(), rec.id)
      }
    }
    for (const [handle, link] of bridgeByHandle) {
      if (link.threadId && link.ownerId && !m.has(handle)) m.set(handle, link.ownerId)
    }
    return m
  }, [perfThreadByOwner, mergedCreatorsById, ownerList, bridgeByHandle])

  // Unified matched/unmatched: a perf creator is "matched" (connected) if we have
  // a conversation (perfHandleToOwner) OR the creator hub records a reply
  // (repliedAt — the authoritative "she replied" signal).
  const matchedPerfHandles = useMemo(() => {
    const s = new Set<string>()
    for (const h of perfHandleToOwner.keys()) s.add(h)
    for (const [h, m] of hubMatchByHandle) {
      if (m.repliedAt) s.add(h)
    }
    return s
  }, [perfHandleToOwner, hubMatchByHandle])

  // Contact-need score per perf handle: 0 = not contacted / never chatted
  // (highest need), 1 = they wrote and we haven't answered, 2 = we wrote and
  // await their reply, 3 = engaged/replied. Drives the reverse-attention sort
  // for showcase & posting tiers.
  const needByHandle = useMemo(() => {    const m = new Map<string, number>()
    for (const handle of perfHandleToOwner.keys()) {
      const ownerId = perfHandleToOwner.get(handle)!
      const ownerThread = perfThreadByOwner.get(ownerId)
      const meta = lastMsgMeta[ownerId]
      let need: number
      if (!ownerThread) {
        need = 0
      } else if (meta?.direction === 'inbound') {
        need = 1
      } else if (meta?.direction === 'outbound') {
        need = 2
      } else {
        need = 3
      }
      m.set(handle, need)
    }
    return m
  }, [perfHandleToOwner, perfThreadByOwner, lastMsgMeta])

  // Thread id → perf handle, for mapping active outbox drafts back to performers.
  const handleByThread = useMemo(() => {
    const m = new Map<string, string>()
    for (const [h, ownerId] of perfHandleToOwner) {
      const t = perfThreadByOwner.get(ownerId)
      if (t) m.set(t.id, h)
    }
    return m
  }, [perfHandleToOwner, perfThreadByOwner])

  // Email → perf handle, for mapping COLD/unmatched outbox rows (which have no
  // thread/creator id) back to the performer. Built from the same sources the
  // blast uses to resolve an email, so a match is reliable for what we sent.
  const handleByEmail = useMemo(() => {
    const m = new Map<string, string>()
    const add = (email: string | undefined, handle: string) => {
      const e = email?.trim().toLowerCase()
      if (e) m.set(e, handle)
    }
    for (const [h, rec] of hubMatchByHandle) add(rec.email, h)
    for (const [h, email] of emailByHandleFromCreators) add(email, h)
    for (const [h, email] of bridgeEmailByHandle) add(email, h)
    // The blast resolves cold/unmatched target emails from USEE's master contact
    // (`perfRows[].contact`), so the hide linkage must include the same source —
    // otherwise a blasted creator whose email only exists in USEE stays visible
    // as New/Unmatched even after the send.
    for (const r of perfRows) add(r.contact, r.handle)
    return m
  }, [hubMatchByHandle, emailByHandleFromCreators, bridgeEmailByHandle, perfRows])

  // Handles that are "handled" = outreach sent + no reply yet. They are hidden
  // from the Showcase/Performa view until the creator replies (the webhook / hub
  // match then surfaces them again). This matches the Inbox "archive until they
  // reply" model, applied to performance rows: bulk reply / single send → hidden;
  // creator replies → reappears. Nothing is deleted — it's just not shown while
  // we're waiting on them.
  const perfHandledHandles = useMemo(() => {
    const s = new Set<string>()
    const ownerToHandle = new Map<string, string>()
    for (const [h, o] of perfHandleToOwner) ownerToHandle.set(o, h)
    // 1) Threaded warm targets: we wrote last and are awaiting their reply
    //    (need === 2) → hidden.
    for (const [h, need] of needByHandle) {
      if (need === 2) s.add(h)
    }
    // 2) Cold/unmatched targets with an outbox row (outreach queued or sent) and
    //    no hub-confirmed reply → hidden.
    for (const [threadId] of outboxByThread) {
      const h = handleByThread.get(threadId)
      if (h) s.add(h)
    }
    for (const [ownerId] of outboxByCreator) {
      const h = ownerToHandle.get(ownerId)
      if (h) s.add(h)
    }
    // 3) Cold/unmatched targets have no thread/creator id, so the only linkage is
    //    the recipient email. Hide anyone with a cold outbox row (queued or sent)
    //    until they reply or the follow-up cadence re-opens.
    for (const [email] of outboxByEmail) {
      const h = handleByEmail.get(email)
      if (h) s.add(h)
    }
    // Never hide a creator who has replied (hub-confirmed or last-message inbound).
    for (const [h, m] of hubMatchByHandle) {
      if (m.repliedAt) s.delete(h)
    }
    for (const [h, need] of needByHandle) {
      if (need === 1 || need === 3) s.delete(h)
    }
    // Never hide a thread whose follow-up cadence (3/7/10/14 days) is now due —
    // the server says it should surface again in the queue for a nudge.
    for (const [threadId] of outboxByThread) {
      const h = handleByThread.get(threadId)
      if (h && dueFollowupThreadIds.has(threadId)) s.delete(h)
    }
    return s
  }, [needByHandle, outboxByThread, outboxByCreator, outboxByEmail, perfHandleToOwner, hubMatchByHandle, handleByThread, handleByEmail, dueFollowupThreadIds])

  // Per-chip connected/unmatched breakdown (for the chip labels) so Alex can
  // see how many of e.g. Showcase are connected vs unmatched before bulk replying.
  // Skips "handled" performers so the chip numbers reflect what's actually
  // actionable right now (the rest are hidden until they reply).
  const perfChipCounts = useMemo(() => {
    const m = new Map<ChipStatus | 'all', { total: number; connected: number; unmatched: number }>()
    const seen = new Set<string>()
    const keys: Array<ChipStatus | 'all'> = [...CHIP_FILTERS.map((f) => f.key), 'not_started']
    for (const key of keys) {
      m.set(key, { total: 0, connected: 0, unmatched: 0 })
    }
    for (const r of perfRows) {
      const h = r.handle.toLowerCase().replace(/^@/, '')
      if (seen.has(h)) continue
      seen.add(h)
      if (perfHandledHandles.has(h)) continue
      const key = r.chip as ChipStatus
      if (!m.has(key)) m.set(key, { total: 0, connected: 0, unmatched: 0 })
      m.get(key)!.total++
      if (matchedPerfHandles.has(h)) m.get(key)!.connected++
      else m.get(key)!.unmatched++
      m.get('all')!.total++
      if (matchedPerfHandles.has(h)) m.get('all')!.connected++
      else m.get('all')!.unmatched++
    }
    return m
  }, [perfRows, perfHandledHandles, matchedPerfHandles])

  const visiblePerf = useMemo(() => {
    if (!EVENT_TRACK_ENABLED) return []
    let base = chipFilter === 'all' ? perfRows : perfRows.filter((r) => r.chip === chipFilter)
    base = base.filter((r) => !perfHandledHandles.has(r.handle.toLowerCase().replace(/^@/, '')))
    if (perfConnectFilter === 'connected') {
      base = base.filter((r) => matchedPerfHandles.has(r.handle))
    } else if (perfConnectFilter === 'unmatched') {
      base = base.filter((r) => !matchedPerfHandles.has(r.handle))
    }
    if (perfQuery.trim()) {
      const t = perfQuery.trim().toLowerCase().replace(/^@/, '')
      base = base.filter((r) => r.handle.includes(t))
    }
    return sortPerf(base, perfSort, needByHandle)
  }, [perfRows, chipFilter, perfConnectFilter, perfSort, perfQuery, needByHandle, matchedPerfHandles, perfHandledHandles])

  // Handles currently visible (post chip/connect/search filters). Drives the
  // bulk "Select all" so a user can e.g. filter to Showcase + Unmatched and
  // select every row at once instead of clicking one-by-one.
  const visiblePerfHandles = useMemo(() => visiblePerf.map((r) => r.handle), [visiblePerf])
  const allVisiblePerfSelected =
    perfBulkActive && visiblePerfHandles.length > 0 && visiblePerfHandles.every((h) => perfBulk.has(h))
  const toggleSelectAllVisiblePerf = () => {
    setPerfBulk((prev) => {
      const next = new Set(prev)
      for (const h of visiblePerfHandles) {
        if (allVisiblePerfSelected) next.delete(h)
        else next.add(h)
      }
      return next
    })
  }

  // Virtualization window (fixed row height ~68px + padding).
  const PERF_ROW_H = 68
  const perfListHeight = perfListRef.current?.clientHeight ?? 480
  const perfOverscan = 8
  const perfStart = Math.max(0, Math.floor(scrollTop / PERF_ROW_H) - perfOverscan)
  const perfEnd = Math.min(
    visiblePerf.length,
    Math.ceil((scrollTop + perfListHeight) / PERF_ROW_H) + perfOverscan,
  )
  const perfWindow = visiblePerf.slice(perfStart, perfEnd)

  const [selectedPerf, setSelectedPerf] = useState<string | null>(null)

  const selectPerf = (sig: PerfSignal, ownerId?: string) => {
    setSelectedPerf(sig.handle)
    setStateInfo(null)
    setTimelineLoading(false)
    const ownerThread = ownerId ? perfThreadByOwner.get(ownerId) : undefined
    const tid = ownerThread?.id

    // Bridged performers open their real Inbox conversation directly (the
    // middle ChatPane) — no intermediate modal.
    if (ownerId) {
      const record = mergedCreatorsById.get(ownerId) ?? null
      onSelect(ownerId, tid || undefined, record, categoryOfCreator(ownerId))
      return
    }

    // Not-yet-bridged / new contact: open the middle pane as an inbox-like
    // compose (subject + message) seeded by this perf chip. This replaces the
    // old "Send first email / queues an approved outbox draft" modal logic.
    // Send stays disabled unless we can resolve a real address — never invented.
    const dr = buildDraft('@' + sig.handle, chipDetailFrom(sig))
    // Prefer the outreach-creator email (the store the Inbox itself uses), then
    // the Phase-A bridge, then the USEE master contact. Never invented.
    const email =
      emailByHandleFromCreators.get(sig.handle) ||
      bridgeEmailByHandle.get(sig.handle) ||
      sig.contact ||
      ''
    const synth: CreatorRecord = { id: 'perf:' + sig.handle, normalizedTiktok: sig.handle } as CreatorRecord
    // Select the synthetic perf creator first (this clears any prior perfSeed in
    // `select`), THEN set the compose seed so the new-contact mode activates.
    onSelect(synth.id, undefined, synth, null)
    onPerfCompose?.({ handle: sig.handle, subject: dr.subject, body: dr.body, email: email || undefined })
  }

  // Resolve the best outreach email for a perf handle (hub → outreach creators →
  // bridge → USEE master contact). Never invented. The USEE `contact` is the
  // authoritative source the blast must respect — without it, creators with a
  // real USEE email (e.g. `__cammyyammy__` → creator.example.013@example.com) were
  // wrongly skipped as "no email".
  const perfEmailFor = useCallback(
    (handle: string, useeContact?: string): string =>
      hubMatchByHandle.get(handle.toLowerCase().replace(/^@/, ''))?.email ||
      emailByHandleFromCreators.get(handle) ||
      bridgeEmailByHandle.get(handle) ||
      useeContact?.trim() ||
      '',
    [hubMatchByHandle, emailByHandleFromCreators, bridgeEmailByHandle],
  )

  // Bulk blast: queue one approved outbox draft per selected (unmatched) creator.
  // Uses the same safe path as a single send — drafts land in the outbox for
  // review, nothing auto-sends from the browser.
  // All targets queue at a fixed 5-min stagger with no daily cap (warm or cold),
  // and never resend the same cold copy to a creator messaged in the last 30
  // days (held or re-attempted instead).
  const runPerfBlast = async () => {
    if (stagingReadOnly) return
    if (perfBulk.size === 0 || perfBulkBusy) return
    setPerfBulkBusy(true)
    setPerfBulkNotice(null)
    const targets = visiblePerf.filter((r) => perfBulk.has(r.handle)).slice(0, effectivePerfCount)

    // Dedup lookup: one pass over all messages → per-email contact history.
    const contactHistory = buildContactHistory(allMessages)

    // Pass 1 — decide routing + template for every target (no writes).
    const plan: Array<{
      email: string
      subject: string
      body: string
      thread?: Thread
      ownerId?: string
      replyToOutlookId?: string
      stream: SpamStream
    }> = []
    const skippedByReason = new Map<string, number>()
    const bumpSkip = (reason: string) =>
      skippedByReason.set(reason, (skippedByReason.get(reason) ?? 0) + 1)

    for (const sig of targets) {
      const email = perfEmailFor(sig.handle, sig.contact)
      if (!email) {
        bumpSkip('no email')
        continue
      }
      const handleKey = sig.handle.toLowerCase().replace(/^@/, '')
      const ownerId = perfHandleToOwner.get(handleKey)
      const thread = ownerId ? perfThreadByOwner.get(ownerId) : undefined
      const replyToOutlookId = thread
        ? lastInboundOutlookId(messagesByThread.get(thread.id) ?? [])
        : undefined

      // Warm: an existing conversation → reply through it with the cadence
      // template (3/7/10+ days) matching this creator's actual idle days.
      if (thread && ownerId) {
        // Load this thread's messages fresh (mirrors the bulk path) so the
        // inbound sender — and thus the personalized name — is reliably available
        // even when the shared messages cache hasn't populated for this target.
        let msgs: Message[] = []
        try {
          msgs = (await getOutreachService().listMessages({ threadId: thread.id })) ?? []
        } catch {
          msgs = []
        }
        const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound')
        const meta: LastMsgMeta | undefined = inbound
          ? {
              direction: 'inbound',
              receivedAt: inbound.receivedAt ?? inbound.sentAt ?? '',
              messageId: inbound.id,
              body: inbound.body,
              fromAddress: inbound.fromAddress,
              matchStatus: inbound.matchStatus,
              outlookEntryId: inbound.outlookEntryId,
              outlookMessageId: inbound.outlookMessageId,
            }
          : undefined
        const daysIdle = meta ? awaitingDays(meta.receivedAt) : 0
        // A warm thread that sits in the Paid category should move the paid
        // collab forward (rates / first video), not get the generic follow-up
        // $15K/week pitch. Prefer a DB template for `paid`, else the built-in
        // paid template. All other warm threads keep the cadence template.
        const cat = categoryOfCreator(ownerId)
        let tmpl: BulkTemplate
        if (cat === 'paid') {
          const paidDb = templates.find((t) => t.category === 'paid')
          tmpl = paidDb ?? PAID_TEMPLATE
        } else {
          const { key } = cadenceBucketForDays(daysIdle)
          const cadenceTpl = templates.find((t) => t.category === key)
          tmpl = cadenceTpl ?? FOLLOWUP_TEMPLATE
        }
        const draft = renderTemplateForCreator(tmpl, ownerId, thread, meta, email)
        if (!draft.subject.trim() || !draft.body.trim()) {
          bumpSkip('empty draft')
          continue
        }
        plan.push({
          email,
          subject: draft.subject.trim(),
          body: draft.body.trim(),
          thread,
          ownerId,
          replyToOutlookId,
          stream: 'warm',
        })
        continue
      }

      // Cold: no conversation → dedup against prior outreach so we never send the
      // same cold copy twice. Replied / recently-messaged creators are held;
      // older unanswered pitches become a re-attempt (different, softer message).
      const decision = classifyColdReach(contactHistory.get(email.trim().toLowerCase()))
      if (decision === 'replied') {
        bumpSkip('already replied')
        continue
      }
      if (decision === 'hold') {
        bumpSkip('messaged within 30 days')
        continue
      }
      const draft =
        decision === 're_attempt'
          ? buildReAttemptDraft(sig.handle)
          : buildDraft('@' + sig.handle, chipDetailFrom(sig))
      if (!draft.subject.trim() || !draft.body.trim()) {
        bumpSkip('empty draft')
        continue
      }
      plan.push({
        email,
        subject: draft.subject.trim(),
        body: draft.body.trim(),
        thread: undefined,
        ownerId: undefined,
        replyToOutlookId: undefined,
        stream: 'cold',
      })
    }

    if (plan.length === 0) {
      setPerfBulkNotice(
        formatBlastNotice({ queued: 0, viaThread: 0, skippedByReason, daysWarm: 1, daysCold: 1 }),
      )
      setPerfBulk(new Set())
      setPerfBulkBusy(false)
      return
    }

    // Auto-spread schedule. Both Inbox bulk reply and Performa bulk reply use a
    // fixed stagger (default 5 min) with NO daily cap for warm AND cold targets —
    // so every selected creator queues consecutively. Unifies the two surfaces.
    const stagger = Math.max(perfBulkStaggerMin || 0, MIN_STAGGER_MIN)
    const { times, daysWarm, daysCold } = buildSpreadSchedule(
      plan.map((p) => ({ stream: p.stream })),
      new Date(),
      {
        warmStaggerMin: stagger,
        coldStaggerMin: stagger,
        warmDailyCap: Number.MAX_SAFE_INTEGER,
        coldDailyCap: Number.MAX_SAFE_INTEGER,
      },
    )

    let queued = 0
    let viaThread = 0
    try {
      for (let idx = 0; idx < plan.length; idx++) {
        const p = plan[idx]
        const baseDraftInput = {
          toAddress: p.email,
          subject: p.subject,
          body: toEmailHtml(p.body),
          threadId: p.thread ? p.thread.id : undefined,
          creatorId: p.ownerId ?? undefined,
          replyToOutlookId: p.replyToOutlookId,
          status: 'approved' as const,
          scheduledAt: times[idx],
        }
        try {
          await getOutreachService().createOutboxDraft(baseDraftInput)
        } catch (e) {
          // Fallback: the outbox row's FK to creators_mirror fails when the
          // linked creator is stale/missing from the mirror (mirrors the single
          // composer and follow-up bulk). Retry once without the creator link.
          const msg = String((e as Error)?.message ?? e)
          if (msg.includes('is not present in table') || (msg.includes('foreign key') && msg.includes('creator_id'))) {
            await getOutreachService().createOutboxDraft({ ...baseDraftInput, creatorId: undefined })
          } else {
            throw e
          }
        }
        if (p.thread) {
          await getOutreachService().setThreadArchived(p.thread.id, true)
          viaThread++
        }
        queued++
      }
      setPerfBulkNotice(formatBlastNotice({ queued, viaThread, skippedByReason, daysWarm, daysCold }))
      setPerfBulk(new Set())
      // Refresh outbox so handled performers immediately leave the Showcase view.
      reloadActiveOutbox()
    } catch {
      setPerfBulkNotice('Bulk reply failed partway — the drafts already queued remain in the outbox.')
    } finally {
      setPerfBulkBusy(false)
    }
  }

  // Execute the state-aware primary action in the modal.
  const runOutreachAction = async () => {
    if (stagingReadOnly) return
    if (!newOutreach || outreachBusy) return
    const subject = outreachSubject.trim()
    const body = outreachBody.trim()
    if (!subject || !body) {
      setOutreachNotice('Write a subject and body before sending.')
      return
    }
    const { state, ownerId, threadId, handle } = newOutreach
    setOutreachBusy(true)
    setOutreachNotice(null)
    try {
      if (state === 'replied' && threadId && ownerId) {
        // We have a live conversation — open it and let Alex reply there.
        setNewOutreach(null)
        onSelect(ownerId, threadId, { id: ownerId, normalizedTiktok: handle } as CreatorRecord, categoryOfCreator(ownerId))
        return
      }

      if (state === 'archived' && threadId) {
        // M3/M4: reactivate an archived thread back into the active Inbox.
        await getOutreachService().setThreadArchived(threadId, false)
        const fresh = await getOutreachService().listThreads()
        setAllThreads(fresh)
        setOutreachNotice('Thread reopened → back in the active Inbox. Staging is read-only, nothing has changed.')
        return
      }

      // Otherwise we queue an outbox draft (approved → Power Automate on prod;
      // on staging the write is blocked by the read-only guard).
      let toAddress = ''
      let replyToOutlookId: string | undefined
      if (threadId) {
        const msgs = await getOutreachService().listMessages({ threadId }).catch(() => [] as Message[])
        replyToOutlookId = lastInboundOutlookId(msgs)
        const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound' && m.fromAddress)
        toAddress = inbound?.fromAddress ?? ''
      }
      if (!toAddress && ownerId) {
        toAddress = mergedCreatorsById.get(ownerId)?.email ?? ''
      }
      // Phase A bridge fallback: resolved performer email (no thread yet).
      if (!toAddress) {
        toAddress = bridgeEmailByHandle.get(handle) ?? ''
      }

      if (!toAddress) {
        setOutreachNotice(
          'No email address/thread to send to. Copy the draft and send it manually via Outlook.',
        )
        return
      }

      await getOutreachService().createOutboxDraft({
        toAddress,
        subject,
        body,
        threadId,
        creatorId: ownerId,
        replyToOutlookId,
        status: 'draft',
      })
      setOutreachNotice(
        'Draft queued for YOUR review (not auto-sent). Approve it in the outbox queue to send — it goes through Power Automate in production. Staging is read-only.',
      )
    } finally {
      setOutreachBusy(false)
    }
  }

  // M3/M4: archive / reactivate the matched thread (writes are blocked on staging).
  const runArchiveToggle = async () => {
    const cur = newOutreach
    if (!cur || !cur.threadId || outreachBusy) return
    const targetArchived = cur.state !== 'archived'
    setOutreachBusy(true)
    setOutreachNotice(null)
    try {
      await getOutreachService().setThreadArchived(cur.threadId, targetArchived)
      setOutreachNotice(
        targetArchived
          ? 'Thread archived → removed from active Inbox, still visible under Performance (Archived). Staging is read-only, nothing has changed.'
          : 'Thread reopened → shows again in the active Inbox as a conversation. Staging is read-only, nothing has changed.',
      )
      // Reflect the change locally (on staging the write no-ops, so this is a no-op refresh).
      const fresh = await getOutreachService().listThreads()
      setAllThreads(fresh)
    } finally {
      setOutreachBusy(false)
    }
  }

  // Load latest message for visible creators (preview text + category signal).
  useEffect(() => {
    if (loading) return
    const ids = ownerList.slice(0, 60).map((c) => c.id)
    if (ids.length === 0) return
    let active = true
    void Promise.all(
      ids.map(async (id) => {
        const thread = threadByCreator.get(id)!
        try {
          // Only the newest message is needed for the preview — fetch 1 row
          // (listMessages orders received_at desc), not the whole thread history.
          // This eliminates the per-thread N+1 (up to 60 × full history).
          const msgs = await getOutreachService().listMessages({ threadId: thread.id, limit: 1 })
          const m = latestMessageOf(msgs)
          if (active && m) {
            return [
              id,
              {
                body: m.body ?? '',
                direction: m.direction,
                receivedAt: m.receivedAt ?? m.sentAt ?? '',
                messageId: m.id,
                fromAddress: m.fromAddress,
                matchStatus: m.matchStatus,
                outlookEntryId: m.outlookEntryId,
                outlookMessageId: m.outlookMessageId,
              },
            ] as const
          }
        } catch {
          /* ignore */
        }
        return null
      }),
    ).then((rows) => {
      if (!active) return
      const prev: Record<string, string> = {}
      const meta: Record<string, LastMsgMeta> = {}
      for (const r of rows) {
        if (!r) continue
        const m = r[1]
        prev[r[0]] = m.body ?? ''
        meta[r[0]] = {
          direction: m.direction,
          receivedAt: m.receivedAt,
          messageId: m.messageId,
          body: m.body ?? '',
          fromAddress: m.fromAddress,
          matchStatus: m.matchStatus,
          outlookEntryId: m.outlookEntryId,
          outlookMessageId: m.outlookMessageId,
        }
      }
      setPreviews(prev)
      setLastMsgMeta(meta)
    })
    return () => {
      active = false
    }
  }, [ownerList, loading])

  const candByMessage = useMemo(() => {
    const m = new Map<string, ClassificationCandidate[]>()
    for (const c of candidates) {
      const list = m.get(c.messageId) ?? []
      list.push(c)
      m.set(c.messageId, list)
    }
    return m
  }, [candidates])

  const categoryOfCreator = useCallback(
    (id: string): InboxCategory | null => {
      const t = threadByCreator.get(id)
      if (!t) return null
      const m = lastMsgMeta[id]
      // AI intent classification for the thread's newest message, already mapped
      // to an Inbox category (when it resolves to something more specific than
      // the neutral "needs reply").
      let candidateCategory: InboxCategory | null = null
      if (m?.messageId) {
        const cs = candByMessage.get(m.messageId) ?? []
        if (cs.length) {
          const top = [...cs].sort((a, b) => b.confidence - a.confidence)[0]
          const cat = CATEGORY_FROM_STATUS[top.proposedStatus ?? ''] ?? 'needs_reply'
          if (cat !== 'needs_reply') candidateCategory = cat
        }
      }
      return decideCategory({
        dueFollowup: dueFollowupThreadIds.has(t.id),
        protected_: protectedThreadIds.has(t.id),
        manualCategory: t.manualCategory,
        candidateCategory,
        latestDirection: m?.direction,
        latestReceivedAt: m?.receivedAt,
      })
    },
    [threadByCreator, lastMsgMeta, candByMessage, protectedThreadIds, dueFollowupThreadIds],
  )

  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = { all: 0, needs_reply: 0, follow_up: 0, showcase: 0, samples: 0, paid: 0 }
    for (const cr of ownerList) {
      const cat = categoryOfCreator(cr.id)
      if (!cat) continue
      c.all++
      c[cat]++
    }
    return c
  }, [ownerList, categoryOfCreator])

  const filteredCreators = useMemo(() => {
    return dedupOwnerList.filter((c) => {
      if (filter !== 'all' && categoryOfCreator(c.id) !== filter) return false
      const thread = threadByCreator.get(c.id)
      const sender = lastMsgMeta[c.id]?.direction === 'inbound' ? lastMsgMeta[c.id].fromAddress : undefined
      const record = c.email || !sender ? c : { ...c, email: sender }
      return matchesInboxSearch(q, [
        displayName(record), record.email, c.normalizedEmail,
        c.normalizedTiktok, c.tiktokLink, sender, thread?.subject,
      ])
    })
  }, [dedupOwnerList, filter, categoryOfCreator, q, threadByCreator, lastMsgMeta])

  // Bulk "Select all" — operates on the VISIBLE (matching) inbox list. The
  // Performa tab has its own action flow, so select-all is scoped to inbox.
  const visibleBulkIds = useMemo(() => filteredCreators.map((c) => c.id), [filteredCreators])
  const allVisibleSelected =
    source === 'inbox' && visibleBulkIds.length > 0 && visibleBulkIds.every((id) => bulkSelected.has(id))

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) setBulkSelected(new Set())
    else setBulkSelected(new Set(visibleBulkIds))
  }

  const overdueCount = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of openTasks) {
      if (t.creatorId) map.set(t.creatorId, (map.get(t.creatorId) ?? 0) + 1)
    }
    return map
  }, [openTasks])

  const toggleBulk = (id: string) => {
    setBulkSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const bulkActive = bulkOpen || bulkSelected.size > 0

  // Effective bulk target count: capped by the user's limit (All / 25 / 50 / 100)
  // so they can run a small test send without deselecting the full selection.
  const effectiveBulkCount = bulkLimit === 'all' ? bulkSelected.size : Math.min(bulkSelected.size, Number(bulkLimit))
  const effectivePerfCount = perfBulkLimit === 'all' ? perfBulk.size : Math.min(perfBulk.size, Number(perfBulkLimit))

  // ---- Template library (bulk toolbar) —---
  const reloadLibTemplates = async () => {
    try {
      setLibTemplates(await getOutreachService().listSavedReplyTemplates())
    } catch {
      setLibTemplates([])
    }
  }
  const refreshBulkTemplateDropdown = () => {
    void getOutreachService()
      .getReplyTemplates()
      .then((m) => setTemplates(Object.values(m).flat()))
      .catch(() => undefined)
  }
  const openTemplateLib = () => {
    setLibMsg(null)
    setLibDraft(null)
    setTemplateLibOpen(true)
    void reloadLibTemplates()
    refreshBulkTemplateDropdown()
  }
  const closeTemplateLib = () => {
    setTemplateLibOpen(false)
    setLibDraft(null)
  }
  const libStartNew = () => setLibDraft({ name: '', subject: '', body: '' })
  const libStartEdit = (t: ReplyTemplate) => setLibDraft({ id: t.id, name: t.name, subject: t.subject, body: t.body })
  const libDelete = async (id: string) => {
    if (!id) return
    setLibBusy(true)
    setLibMsg(null)
    try {
      await getOutreachService().deleteReplyTemplate(id)
      await reloadLibTemplates()
      refreshBulkTemplateDropdown()
      setLibMsg('Template dihapus.')
    } catch {
      setLibMsg('Gagal menghapus template.')
    } finally {
      setLibBusy(false)
    }
  }
  const libSave = async () => {
    const d = libDraft
    if (!d || !d.name.trim() || !d.subject.trim() || !d.body.trim()) {
      setLibMsg('Isi nama, subject, dan body dulu.')
      return
    }
    setLibBusy(true)
    setLibMsg(null)
    try {
      if (d.id) {
        await getOutreachService().updateReplyTemplate(d.id, { name: d.name, subject: d.subject, body: d.body })
      } else {
        await getOutreachService().createReplyTemplate({ name: d.name, subject: d.subject, body: d.body })
      }
      await reloadLibTemplates()
      refreshBulkTemplateDropdown()
      setLibDraft(null)
      setLibMsg('Template disimpan.')
    } catch {
      setLibMsg('Gagal menyimpan template.')
    } finally {
      setLibBusy(false)
    }
  }

  const campaignName = (id: string | null | undefined): string | undefined =>
    id ? campaigns.find((c) => c.id === id)?.name : undefined

  const renderTemplateForCreator = (tmpl: BulkTemplate, cid: string, t: Thread, meta?: LastMsgMeta, contactEmail?: string) => {
    const inbound = meta && meta.direction === 'inbound' ? meta : null
    // Use the AUTHORITATIVE merged creator map (enriched with resolved emails),
    // not the raw search-limited `creators` list — otherwise a known creator
    // (e.g. a Performa warm target whose ownerId resolves) can still miss the
    // lookup and fall to the generic "there". This mirrors the classic Inbox's
    // proven behavior (creator email → inbound sender → "there").
    const cr = mergedCreatorsById.get(cid) ?? null
    // The recipient email is known at planning time even when the thread's
    // messages haven't loaded into cache yet — so a known creator is never
    // greeted as a generic "there" just because the inbound message isn't in
    // the in-memory cache when the draft is rendered.
    const fallbackEmail = inbound?.fromAddress || contactEmail
    const rawName =
      cr?.email || cr?.normalizedTiktok
        ? displayName(cr)
        : fallbackEmail
          ? displayName({ id: t.id, email: fallbackEmail } as CreatorRecord)
          : displayName({ id: t.id } as CreatorRecord)
    const firstName = rawName.split(/\s+/)[0] ?? ''
    const name = /^#\d+$/.test(firstName) || !firstName ? 'there' : firstName
    // Prefer the linked campaign name; fall back to the thread subject (classic
    // behavior) so {campaign} is never empty even when no campaignId is set.
    const campaign = campaignFromThread(campaignName(t.campaignId), t.subject)
    const hasBody = !!((inbound?.body ?? '').trim())
    // "Since we last spoke" = time since the thread's last activity of any
    // kind. Previously this only ever looked at the LATEST INBOUND message and
    // defaulted to 0 otherwise — so a thread where WE last wrote (or where the
    // last message is outgoing) showed a nonsensical "0 days". The thread's
    // lastMessageAt is the authoritative last-contact timestamp; fall back to
    // the inbound receivedAt only when the thread lacks one. followUpPhrase
    // renders real gaps as "3 days" and unknown/zero gaps as "a while".
    const lastContactAt = t.lastMessageAt ? t.lastMessageAt : inbound?.receivedAt ?? ''
    const ctx = {
      name,
      campaign,
      last_message: snippetOf(inbound?.body),
      last_msg_block: hasBody ? '1' : '',
      no_last_msg_block: hasBody ? '' : '1',
      days_phrase: followUpPhrase(lastContactAt),
      goal: t.goal ?? '',
      followers: cr?.followers ? cr.followers.toLocaleString() : '',
    }
    return { subject: renderTemplate(tmpl.subject, ctx), body: renderTemplate(tmpl.body, ctx) }
  }

  // Pick the approved template copy for a category to ground the AI bulk reply
  // (same idea as ChatPane's groundingForCategory, but here from the flat
  // `templates` list this component loads). Returns null when none exists.
  const groundingFor = (cat: InboxCategory): { subject: string; body: string } | null => {
    const tpl =
      templates.find((t) => t.category === cat) ??
      DEFAULT_TEMPLATE_FOLDERS[cat as ReplyTemplateCategory]?.[0]
    return tpl && tpl.body?.trim() ? { subject: tpl.subject ?? '', body: tpl.body } : null
  }

  // AI-personalized bulk reply: calls the reply-draft edge function (Inception
  // mercury-3) with this thread's last message, scenario, campaign context, and
  // creator memory — so each recipient gets a unique, human-sounding draft.
  // Returns null (caller falls back to the template) when AI is unavailable.
  const draftAiForCreator = async (t: Thread, cid: string): Promise<{ subject: string; body: string } | null> => {
    const client = getSupabaseClient()
    if (!import.meta.env.VITE_SUPABASE_URL || !client) return null
    try {
      const msgs = await getOutreachService().listMessages({ threadId: t.id })
      const last6 = msgs.slice(-6).map((m) => ({
        direction: m.direction,
        subject: m.subject ?? '',
        body: m.body ?? '',
      }))
      if (last6.length === 0) return null
      const cat = categoryOfCreator(cid) ?? 'needs_reply'
      const scenario = CATEGORY_TO_SCENARIO[cat] ?? 'general'
      const ctxText = `${t.subject ?? ''} ${last6.map((m) => `${m.subject} ${m.body}`).join(' ')}`.toLowerCase()
      const examples = await pickReplyExamples(ctxText, cat)
      // Campaign terms (authoritative) when the thread is linked to one.
      let campaign: {
        name?: string
        offer?: string
        commissionNote?: string
        ctaPhrase?: string
        products?: { name?: string }[]
      } | null = null
      if (t.campaignId) {
        const c = await getOutreachService().getCampaign(t.campaignId).catch(() => null)
        if (c) {
          campaign = {
            name: c.name ?? undefined,
            offer: c.offer ?? undefined,
            commissionNote: c.commissionNote ?? undefined,
            ctaPhrase: c.ctaPhrase ?? undefined,
            products: c.products,
          }
        }
      }
      const outboundCount = msgs.filter((m) => m.direction === 'outbound').length
      let memoryNotes: { kind?: string; note?: string }[] = []
      let digest = ''
      if (t.creatorId) {
        memoryNotes = (await getOutreachService().listCreatorMemory(t.creatorId).catch(() => [])).slice(0, 12)
        const { data: digestRow } = await client
          .from('creator_digest')
          .select('summary')
          .eq('creator_id', Number(t.creatorId))
          .maybeSingle()
        digest = (digestRow as { summary?: string } | null)?.summary ?? ''
      }
      const msgSet = new Set(msgs.map((m) => m.id))
      const topStatus = [...candidates]
        .filter((c) => msgSet.has(c.messageId) && c.proposedStatus)
        .sort((a, b) => b.confidence - a.confidence)[0]
      const { data, error } = await client.functions.invoke('reply-draft', {
        body: {
          messages: last6,
          examples,
          campaign,
          scenario,
          intent: topStatus?.proposedStatus ?? undefined,
          goal: t.goal ?? null,
          memoryNotes,
          digest,
          outboundCount,
          templateGrounding: groundingFor(cat),
        },
      })
      if (error) return null
      const res = data as { ok?: boolean; subject?: string | null; body?: string } | null
      if (!res?.ok || !res.body) return null
      // Render the AI draft through the same template context as the non-AI
      // path. The approved template grounded into the prompt can carry literal
      // placeholders (e.g. "{campaign}") that the model sometimes echoes back
      // verbatim — rendering here prevents them from leaking into real emails.
      const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound') ?? null
      const cr = mergedCreatorsById.get(cid) ?? null
      const rawName =
        cr?.email || cr?.normalizedTiktok
          ? displayName(cr)
          : inbound?.fromAddress
            ? displayName({ id: t.id, email: inbound.fromAddress } as CreatorRecord)
            : displayName({ id: t.id } as CreatorRecord)
      const firstName = rawName.split(/\s+/)[0] ?? ''
      const name = /^#\d+$/.test(firstName) || !firstName ? 'there' : firstName
      const campaignLabel = campaignFromThread(campaignName(t.campaignId), t.subject)
      const ctx = {
        name,
        campaign: campaignLabel,
        last_message: snippetOf(inbound?.body),
        days_phrase: followUpPhrase(t.lastMessageAt ?? inbound?.receivedAt ?? ''),
        goal: t.goal ?? '',
        followers: cr?.followers ? cr.followers.toLocaleString() : '',
      }
      return {
        subject: renderTemplate(res.subject ?? 'Re: ' + (t.subject ?? ''), ctx),
        body: renderTemplate(res.body, ctx),
      }
    } catch {
      return null
    }
  }

  const sendBulkReplies = async () => {
    if (stagingReadOnly) return
    if (bulkSelected.size === 0) return
    const aiMode = bulkTpl === '__ai__'
    const builtin = !aiMode && bulkTpl ? BUILTIN_BULK_TEMPLATES[bulkTpl] : undefined
    const chosen = builtin ?? (bulkTpl && !aiMode ? templates.find((t) => t.name === bulkTpl) : DEFAULT_BULK_TEMPLATE)
    if (bulkTpl && !aiMode && !chosen) return
    setBulkBusy(true)
    // Guard the WHOLE routine (planning + send) with try/finally so `bulkBusy`
    // always resets and any error surfaces as a notice. Previously only the send
    // loop was guarded: if planning threw, busy stayed true and the Send button
    // went permanently disabled ("button does nothing", no notice).
    try {
      const readOnly = isReadOnlyService(getOutreachService())

      // Pass 1 — resolve each selected thread's target + draft (no writes).
      const plan: Array<{
        cid: string
        t: Thread
        email: string
        subject: string
        body: string
        replyToOutlookId?: string
      }> = []
      let skipped = 0
      let aiFallback = 0
      const capIds = [...bulkSelected].slice(0, effectiveBulkCount)
      for (const cid of capIds) {
        const t = threadByCreator.get(cid)
        if (!t) continue
        const meta = lastMsgMeta[cid]
        // Load this thread's messages once and derive the inbound contact + reply
        // id from real data (mirrors the classic Inbox) rather than trusting the
        // in-memory cache alone — more reliable for conversations that just loaded.
        let msgs: Message[] = []
        try {
          msgs = (await getOutreachService().listMessages({ threadId: t.id })) ?? []
        } catch {
          msgs = []
        }
        const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound') ?? null
        // Use the authoritative merged map for the creator's email (not the raw
        // search-limited `creators` list, which can miss Performa warm targets).
        const email = resolveBulkEmail(inbound, mergedCreatorsById.get(cid)?.email ?? '')
        let draft: { subject: string; body: string } | null = null
        if (aiMode) {
          draft = await draftAiForCreator(t, cid)
          if (!draft) aiFallback++
        }
        if (!draft) {
          draft = renderTemplateForCreator(chosen!, cid, t, meta, email)
        }
        if (shouldSkipBulkTarget(email, draft)) {
          skipped++
          continue
        }
        plan.push({
          cid,
          t,
          email,
          subject: draft.subject.trim(),
          body: draft.body.trim(),
          replyToOutlookId:
            lastInboundOutlookId(msgs) ?? (inbound?.outlookEntryId ?? inbound?.outlookMessageId ?? undefined),
        })
      }

      // Auto-spread schedule (all follow-up bulk replies are warm). The bulk
      // reply uses a fixed stagger (default 5 min) and NO daily cap, so every
      // selected follow-up queues consecutively — one message every N minutes.
      // Same behavior as the Performa bulk reply (warm and cold uncapped).
      const stagger = Math.max(bulkStaggerMin || 0, MIN_STAGGER_MIN)
      const { times, daysWarm } = buildSpreadSchedule(
        plan.map(() => ({ stream: 'warm' as const })),
        new Date(),
        { warmStaggerMin: stagger, warmDailyCap: Number.MAX_SAFE_INTEGER },
      )

      let sent = 0
      const preview: string[] = []
      const spreadNote =
        daysWarm > 1
          ? ` Auto-spread over ~${daysWarm} days — no need to re-click.`
          : ` Queued with ~${stagger} min between sends.`

      for (let idx = 0; idx < plan.length; idx++) {
        const p = plan[idx]
        if (readOnly) {
          // Staging dry-run: record what WOULD queue without writing anything
          // (staging shares the real prod outbox, so a "draft"/"approved" row
          // would trigger a real Power Automate send).
          preview.push(`• ${p.email} — ${p.subject}`)
          sent++
          continue
        }
        const baseDraftInput = {
          toAddress: p.email,
          subject: p.subject,
          body: toEmailHtml(p.body),
          threadId: p.t.id,
          creatorId: p.cid,
          replyToOutlookId: p.replyToOutlookId,
          status: 'approved' as const,
          scheduledAt: times[idx],
        }
        try {
          await getOutreachService().createOutboxDraft(baseDraftInput)
        } catch (e) {
          // Fallback: the outbox row's FK to creators_mirror fails when the
          // linked creator is stale/missing from the mirror (mirrors the single
          // composer). Retry once without the creator link — the reply still
          // goes to the right address, and the thread keeps its creator ref.
          const msg = String((e as Error)?.message ?? e)
          if (msg.includes('is not present in table') || (msg.includes('foreign key') && msg.includes('creator_id'))) {
            await getOutreachService().createOutboxDraft({ ...baseDraftInput, creatorId: undefined })
          } else {
            throw e
          }
        }
        await getOutreachService().setThreadArchived(p.t.id, true)
        sent++
      }

      const fresh = await getOutreachService().listThreads()
      setAllThreads(fresh)
      setBulkSelected(new Set())
      setBulkTpl('')
      setBulkOpen(false)
      // Refresh outbox so handled follow-ups immediately leave the active Inbox
      // (already archived — this keeps the Performa/Showcase view in sync too).
      reloadActiveOutbox()

      const summary = skipped > 0 ? ` (${skipped} skipped — unmatched/no contact)` : ''
      if (readOnly) {
        setBulkNote(
          `[STAGING PREVIEW] ${sent} reply${sent === 1 ? '' : 's'} would queue — nothing sent (read-only).\n` +
            `${preview.slice(0, 8).join('\n')}` +
            `${preview.length > 8 ? `\n…and ${preview.length - 8} more` : ''}` +
            `${skipped > 0 ? `\n${skipped} skipped — unmatched / no contact.` : ''}` +
            spreadNote,
        )
      } else {
        setBulkNote(`Bulk reply queued for ${sent} conversation${sent === 1 ? '' : 's'}${summary}${spreadNote}`)
        if (aiFallback > 0) {
          setBulkNote((prev) => `${prev} AI unavailable for ${aiFallback} creators — fell back to template.`)
        }
      }
    } catch (e) {
      setBulkNote(e instanceof Error ? e.message : 'Bulk send failed.')
    } finally {
      setBulkBusy(false)
    }
  }

  return (
    <>
      <aside className="relative flex w-[300px] shrink-0 flex-col border-r border-gray-200 bg-white">
      {EVENT_TRACK_ENABLED && (
        <div className="flex gap-1 border-b border-gray-100 p-2">
          <button
            type="button"
            aria-pressed={source === 'inbox'}
            onClick={() => setSource('inbox')}
            className={`flex-1 rounded-lg px-2 py-1.5 text-center text-[11px] font-bold transition ${
              source === 'inbox' ? 'bg-[#1352BF] text-white shadow-sm' : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            Inbox
          </button>
          <button
            type="button"
            aria-pressed={source === 'performa'}
            onClick={() => setSource('performa')}
            className={`flex-1 rounded-lg px-2 py-1.5 text-center text-[11px] font-bold transition ${
              source === 'performa' ? 'bg-[#1352BF] text-white shadow-sm' : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            Performance
          </button>
        </div>
      )}
      {source === 'inbox' && (
        <div className="border-b border-gray-100 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search creator"
              className="w-full rounded-full border border-gray-200 bg-gray-50 py-2 pl-10 pr-4 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-[#1352BF] focus:bg-white focus:ring-2 focus:ring-[#1352BF]/15"
            />
          </div>
        </div>
      )}

      {source === 'inbox' && (
        <>
      {/* Category filter — segmented control, high-contrast active */}
      <div className="border-b border-gray-100 px-3 py-2">
        <div className="rounded-xl bg-gray-50 p-1">
          <div className="flex items-center gap-0.5 overflow-x-auto">
            {FILTERS.map((f) => {
              const n = counts[f.key]
              const on = filter === f.key
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    on ? 'bg-white text-[#0A2A6B] shadow-sm ring-1 ring-gray-200' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {f.key !== 'all' && (
                    <span className={`h-1.5 w-1.5 rounded-full ${CAT_DOT[f.key as InboxCategory]}`} />
                  )}
                  {f.label}
                  <span className={`${on ? 'text-[#1352BF]' : 'text-gray-400'}`}>{n}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="mt-1.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
            <ListFilter className="h-3 w-3" /> Inbox view
          </span>
          {!bulkActive && (
            <button
              onClick={() => {
                // When bulk-opening from the Paid filter, default the template to
                // the paid-collab template instead of the generic "Personalized"
                // sales pitch — a warm paid thread should move the paid collab
                // forward, not get a cold $15K/week blitz.
                setBulkTpl(filter === 'paid' ? 'paid' : '')
                setBulkOpen(true)
              }}
              className="inline-flex items-center gap-1 rounded-md bg-[#1352BF] px-2 py-1 text-[11px] font-semibold text-white shadow-sm transition hover:bg-[#0F4299]"
              title="Select multiple creators and reply at once"
            >
              <CheckSquare className="h-3.5 w-3.5" /> Bulk reply
            </button>
          )}
        </div>
      </div>

      {/* Bulk bar (stacked so controls never overflow the 300px column) */}
      {bulkActive && (
        <div className="space-y-2 border-b border-gray-100 bg-gray-50 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex min-w-0 items-center gap-1 text-[11px] font-medium text-gray-600">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                disabled={source !== 'inbox' || visibleBulkIds.length === 0}
                className="h-3.5 w-3.5 shrink-0 accent-[#1352BF]"
              />
              <span className="truncate">Select all ({visibleBulkIds.length})</span>
            </label>
            <span className="shrink-0 text-[11px] font-bold text-gray-700">
              {bulkLimit === 'all' ? `${bulkSelected.size} selected` : `Send ${effectiveBulkCount} of ${bulkSelected.size} selected`}
            </span>
            <button
              onClick={() => {
                setBulkSelected(new Set())
                setBulkTpl('')
                setBulkOpen(false)
              }}
              className="shrink-0 rounded-md p-1 text-gray-400 transition hover:bg-white hover:text-gray-700"
              aria-label="Cancel bulk"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <select
              value={bulkTpl}
              onChange={(e) => {
                setBulkTpl(e.target.value)
                setBulkNote('')
              }}
              className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-1.5 py-1.5 text-[11px] font-medium text-gray-700 outline-none"
            >
              <option value="">Personalized (template)</option>
              <option value="__ai__">AI (Mercury)</option>
              <option value="paid">Paid — Rates Received</option>
              {templates.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={openTemplateLib}
              title="Kelola template simpanan (tambah/ubah/hapus)"
              className="shrink-0 rounded-md border border-gray-200 bg-white px-1.5 py-1.5 text-[11px] font-medium text-gray-600 transition hover:bg-gray-50"
            >
              <Layers className="h-3.5 w-3.5" />
            </button>
            <input
              type="number"
              min={0}
              value={bulkStaggerMin}
              onChange={(e) => setBulkStaggerMin(Math.max(0, Number(e.target.value)))}
              title="Stagger sends by N minutes"
              className="w-14 shrink-0 rounded-md border border-gray-200 bg-white px-1 py-1.5 text-center text-[11px] text-gray-700 outline-none"
            />
            <BulkLimitChips value={bulkLimit} onChange={setBulkLimit} />
            <button
              onClick={() => void sendBulkReplies()}
              disabled={bulkBusy || effectiveBulkCount === 0 || stagingReadOnly}
              title={stagingReadOnly ? 'Staging is read-only — sending is disabled.' : undefined}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#1352BF] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#0F4299] disabled:opacity-40"
            >
              {bulkBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
              Send {bulkLimit === 'all' ? '' : effectiveBulkCount}
            </button>
          </div>
          {stagingReadOnly && (
            <div className="text-[10px] font-medium text-amber-600">Staging is read-only — bulk sends are disabled.</div>
          )}
          {bulkNote && <div className="text-[10px] text-amber-600">{bulkNote}</div>}
        </div>
      )}
        </>
      )}

      <div
        className="flex-1 overflow-y-auto"
        ref={perfListRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {source === 'performa' ? (
          <>
            <div className="border-b border-gray-100 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  value={perfQuery}
                  onChange={(e) => setPerfQuery(e.target.value)}
                  placeholder="Search creator"
                  className="w-full rounded-full border border-gray-200 bg-gray-50 py-2 pl-10 pr-4 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-[#1352BF] focus:bg-white focus:ring-2 focus:ring-[#1352BF]/15"
                />
              </div>
            </div>
            <div className="border-b border-gray-100 px-3 py-2">
              <div className="rounded-xl bg-gray-50 p-1">
                <div className="flex items-center gap-0.5 overflow-x-auto">
                  {CHIP_FILTERS.map((f) => {
                    const c = perfChipCounts.get(f.key) ?? { total: 0, connected: 0, unmatched: 0 }
                    const on = chipFilter === f.key
                    return (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => {
                          setChipFilter(f.key)
                          setPerfSort(PERF_DEFAULT_SORT[f.key])
                        }}
                        className={`inline-flex shrink-0 flex-col items-start gap-0.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          on ? 'bg-white text-[#0A2A6B] shadow-sm ring-1 ring-gray-200' : 'text-gray-500 hover:text-gray-700'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          {f.key !== 'all' && (
                            <span className={`h-1.5 w-1.5 rounded-full ${CHIP_DOT[f.key as ChipStatus]}`} />
                          )}
                          {f.label}
                          <span className={`${on ? 'text-[#1352BF]' : 'text-gray-400'}`}>{c.total}</span>
                        </span>
                        <span className="text-[9px] font-medium text-gray-400">
                          <span className="text-emerald-600">{c.connected} linked</span> ·{' '}
                          <span className="text-amber-600">{c.unmatched} unlinked</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
                <div className="mt-1.5 flex items-center gap-1 border-t border-gray-100 pt-1.5">
                  {(
                    [
                      { key: 'all', label: 'All', title: 'Semua baris (baik yang dikenal maupun belum)' },
                      { key: 'connected', label: 'Linked', title: 'Linked = baris ini cocok dengan data creator yang kita kenal (punya id/thread). Ini hanya soal identitas, bukan apakah sudah dihubungi.' },
                      { key: 'unmatched', label: 'Unlinked', title: 'Unlinked = baris ini belum bisa dicocokkan ke creator yang dikenal (belum ada id/thread).' },
                    ] as const
                  ).map((o) => {
                    const on = perfConnectFilter === o.key
                    return (
                      <button
                        key={o.key}
                        type="button"
                        title={o.title}
                        onClick={() => setPerfConnectFilter(o.key)}
                        className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                          on ? 'bg-[#0A2A6B] text-white' : 'text-gray-500 hover:text-gray-700'
                        }`}
                      >
                        {o.label}
                      </button>
                    )
                  })}
                  {!perfBulkActive && (
                    <span className="ml-auto flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPerfBulkActive(true)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#1352BF] px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm transition hover:bg-[#0F4299]"
                        title="Select creators and bulk-reply (drafts queue for your review)"
                      >
                        <CheckSquare className="h-3.5 w-3.5" /> Bulk reply
                      </button>
                    </span>
                  )}
                </div>
              </div>
              {perfBulkActive && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#1352BF]/20 bg-[#EEF3FC] px-2 py-1.5">
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[10px] font-semibold text-[#0A2A6B]">
                    <input
                      type="checkbox"
                      checked={allVisiblePerfSelected}
                      onChange={toggleSelectAllVisiblePerf}
                      disabled={visiblePerfHandles.length === 0}
                      className="h-3.5 w-3.5 accent-[#1352BF]"
                    />
                    Select all ({visiblePerfHandles.length})
                  </label>
                  {perfBulk.size > 0 && (
                    <>
                      <span className="shrink-0 text-[10px] font-bold text-gray-700">
                        {perfBulkLimit === 'all' ? `${perfBulk.size} selected` : `Send ${effectivePerfCount} of ${perfBulk.size} selected`}
                      </span>
                      <label className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-gray-500">
                        stagger
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={perfBulkStaggerMin}
                          onChange={(e) => setPerfBulkStaggerMin(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                          className="w-10 rounded-md border border-gray-200 bg-white px-1 py-0.5 text-center text-[10px] text-gray-700 outline-none focus:border-[#1352BF]"
                          title="Minutes between sends (avoid blasting everyone at once)"
                        />
                        min
                      </label>
                      <BulkLimitChips value={perfBulkLimit} onChange={setPerfBulkLimit} />
                      <button
                        type="button"
                        disabled={perfBulkBusy || stagingReadOnly || effectivePerfCount === 0}
                        title={stagingReadOnly ? 'Staging is read-only — sending is disabled.' : undefined}
                        onClick={() => void runPerfBlast()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0A2A6B] px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-[#1352BF] disabled:opacity-40"
                      >
                        {perfBulkBusy ? 'Queuing…' : `Bulk reply ${perfBulkLimit === 'all' ? perfBulk.size : effectivePerfCount}`}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPerfBulkActive(false)
                      setPerfBulk(new Set())
                    }}
                    className="inline-flex shrink-0 items-center rounded-full px-2 py-1 text-[10px] font-semibold text-gray-500 hover:text-gray-700"
                  >
                    Done
                  </button>
                </div>
              )}
              {perfBulkNotice && (
                <div className="mx-3 mt-1.5 rounded-lg border border-gray-100 bg-gray-50 px-2.5 py-1.5 text-[11px] text-gray-600">
                  {perfBulkNotice}
                </div>
              )}
              <div className="mt-1.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                  <Target className="h-3 w-3" /> Performance
                </span>
                <span className="flex items-center gap-1">
                  <select
                    value={perfSort}
                    onChange={(e) => setPerfSort(e.target.value as PerfSortKey)}
                    className="rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-gray-600 outline-none"
                  >
                    {PERF_SORTS[chipFilter].map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </span>
              </div>
            </div>

            {visiblePerf.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-gray-400">Belum ada data performa.</div>
            ) : (
              <>
                <div style={{ height: perfStart * PERF_ROW_H }} />
                {perfWindow.map((s) => {
                  const ownerId = perfHandleToOwner.get(s.handle)
                  const ownerThread = ownerId ? perfThreadByOwner.get(ownerId) : undefined
                  const title = '@' + s.handle
                  const active = selectedPerf === s.handle
                  const bulkOn = perfBulk.has(s.handle)
                  // M1 + M3/M4: contact state (from last-message evidence when a
                  // thread exists), then archive/reactivation applied on top.
                  const meta = ownerId ? lastMsgMeta[ownerId] : undefined
                  const rawState: PerfContactState = !ownerThread
                    ? 'not_contacted'
                    : meta?.direction === 'inbound'
                      ? 'replied'
                      : meta?.direction === 'outbound'
                        ? 'awaits_reply'
                        : 'sent'
                  const display = derivePerfDisplayState({ ...{ state: rawState }, lastInboundAt: meta?.receivedAt } as PerfStateInfo, ownerThread)
                  const state: PerfContactState = display.state
                  const statusColor =
                    state === 'replied'
                      ? '#10B981'
                      : state === 'sent' || state === 'awaits_reply'
                        ? '#1352BF'
                        : '#9CA3AF'
                  return (
                    <div
                      key={s.handle}
                      style={{ height: PERF_ROW_H }}
                      className={`flex items-center gap-3 px-3 py-2 transition ${active ? 'bg-[#EAF1FF]' : 'hover:bg-gray-50'}`}
                    >
                      {perfBulkActive && (
                        <span className="shrink-0">
                          <input
                            type="checkbox"
                            aria-label={`Select ${title}`}
                            checked={bulkOn}
                            onChange={() => {
                              setPerfBulk((prev) => {
                                const next = new Set(prev)
                                if (next.has(s.handle)) next.delete(s.handle)
                                else next.add(s.handle)
                                return next
                              })
                            }}
                            className="h-4 w-4 accent-[#1352BF]"
                          />
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => selectPerf(s, ownerId)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="relative flex h-9 w-9 shrink-0 overflow-hidden rounded-full ring-1 ring-gray-200">
                          <TapbackAvatar {...avatarFor({ normalizedTiktok: s.handle } as CreatorRecord, title)} />
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${CHIP_DOT[s.chip]}`}
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-gray-900">{title}</span>
                            {state === 'not_contacted' && (
                              <span
                                title="Belum pernah dikontak — eligible untuk bulk reply pertama."
                                className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500"
                              >
                                New
                              </span>
                            )}
                            {state === 'awaits_reply' && (
                              <span
                                title="Sudah kamu follow-up, belum dibalas (3/7/10/14 hari)."
                                className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700"
                              >
                                Follow-up
                              </span>
                            )}
                            {state === 'replied' && (
                              <span
                                title="Mereka sudah membalas — giliran kamu."
                                className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700"
                              >
                                Needs reply
                              </span>
                            )}
                            {state === 'sent' && (
                              <span
                                title="Sudah dikirim, belum ada bukti balasan."
                                className="shrink-0 rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700"
                              >
                                Sent
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-[11px] text-gray-500">{perfMetricLine(s)}</span>
                        </span>
                        <span title={PERF_STATE_LABEL[state]} className="shrink-0 h-1.5 w-1.5 rounded-full" style={{ background: statusColor }} />
                      </button>
                    </div>
                  )
                })}
                <div style={{ height: (visiblePerf.length - perfEnd) * PERF_ROW_H }} />
              </>
            )}
          </>
        ) : loading && ownerList.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#1352BF]" /> Loading creators…
          </div>
        ) : filteredCreators.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-gray-400">No creators in this view.</div>
        ) : (
          filteredCreators.map((c) => {
            const active = c.id === selectedId
            const overdue = overdueCount.get(c.id) ?? 0
            const thread = threadByCreator.get(c.id)
            // For conversations not yet matched to a creator, fall back to the
            // newest inbound sender's email (when available) so the name and
            // avatar derive from a real address instead of an opaque "#thread:…" id.
            const senderEmail =
              lastMsgMeta[c.id]?.direction === 'inbound' ? lastMsgMeta[c.id].fromAddress : undefined
            const rec: CreatorRecord = c.email || senderEmail ? { ...c, id: c.id, email: c.email || senderEmail } : c
            const name = rec.email
              ? displayName(rec)
              : thread?.subject?.trim() || `Conversation #${c.id.replace('thread:', '')}`
            const preview = previews[c.id]
            const cat = categoryOfCreator(c.id)
            return (
              <div
                key={c.id}
                className={`group relative flex items-start gap-2 px-3 py-2.5 transition ${active ? 'bg-[#EAF1FF]' : 'hover:bg-gray-50'}`}
              >
                {bulkActive && (
                  <span className="mt-3 shrink-0">
                    <input
                      type="checkbox"
                      aria-label={`Select ${name}`}
                      checked={bulkSelected.has(c.id)}
                      onChange={() => toggleBulk(c.id)}
                      className="h-4 w-4 accent-[#1352BF]"
                    />
                  </span>
                )}
                <button
                  onClick={() => onSelect(rec.id, thread?.id, rec, cat)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  <span className="relative mt-0.5 flex h-10 w-10 shrink-0 overflow-hidden rounded-full ring-1 ring-gray-200">
                    <TapbackAvatar {...avatarFor(rec, name)} />
                    <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${cat ? CAT_DOT[cat] : 'bg-gray-300'}`} />
                    {overdue > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">
                        {overdue}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-gray-900">
                      {c.normalizedTiktok ? `@${c.normalizedTiktok}` : name}
                    </span>
                    <span className="block truncate text-[12px] font-medium text-gray-600">
                      {thread?.subject || '(no subject)'}
                    </span>
                    <span className="mt-0.5 block min-w-0 flex-1 truncate text-[11px] text-gray-400">{preview || 'No messages yet.'}</span>
                    {EVENT_TRACK_ENABLED && c.normalizedTiktok && (
                      <PerfBadges perf={perfByHandle.get(c.normalizedTiktok.toLowerCase())} />
                    )}
                  </span>
                </button>
              </div>
            )
          })
        )}
      </div>

      {newOutreach && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">@ {newOutreach.handle}</h3>
              <button
                type="button"
                onClick={() => setNewOutreach(null)}
                className="rounded-md p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${PERF_STATE_PILL[newOutreach.state]}`}>
                {PERF_STATE_LABEL[newOutreach.state]}
              </span>
              <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${CHIP_PILL[newOutreach.sig.chip]}`}>
                {CHIP_LABEL[newOutreach.sig.chip]}
              </span>
              <span className="truncate text-[11px] text-gray-400">{chipDetailFrom(newOutreach.sig).evidenceLine}</span>
            </div>

            {/* M2: timeline / history */}
            <div className="mt-3 rounded-xl bg-gray-50 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Contact history</div>
              {timelineLoading ? (
                <div className="mt-1 flex items-center gap-2 text-[11px] text-gray-400">
                  <Loader2 className="h-3 w-3 animate-spin text-[#1352BF]" /> Loading history…
                </div>
              ) : !stateInfo || stateInfo.totalMessages === 0 ? (
                <div className="mt-1 text-[11px] text-gray-500">
                  No recorded conversation yet. This is a new contact for this creator.
                </div>
              ) : (
                <div className="mt-1 space-y-1 text-[11px] text-gray-600">
                  <div className="flex justify-between">
                    <span>Total pesan</span>
                    <span className="font-bold text-gray-800">{stateInfo.totalMessages}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Balasan masuk</span>
                    <span className="font-bold text-gray-800">{stateInfo.inboundCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Kiriman keluar</span>
                    <span className="font-bold text-gray-800">{stateInfo.outboundCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Terakhir kita kirim</span>
                    <span className="font-bold text-gray-800">
                      {stateInfo.lastOutboundAt ? new Date(stateInfo.lastOutboundAt).toLocaleDateString() : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Terakhir dia balas</span>
                    <span className="font-bold text-gray-800">
                      {stateInfo.lastInboundAt ? new Date(stateInfo.lastInboundAt).toLocaleDateString() : '—'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Message bar — editable composer (draft-first, chip-aware) */}
            <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#1352BF]">Message</div>
                <button
                  type="button"
                  onClick={() => {
                    const dr = buildDraft('@' + newOutreach.handle, chipDetailFrom(newOutreach.sig))
                    setOutreachSubject(dr.subject)
                    setOutreachBody(dr.body)
                  }}
                  className="text-[10px] font-semibold text-[#1352BF] transition hover:underline"
                >
                  Reset to AI draft
                </button>
              </div>
              <input
                value={outreachSubject}
                onChange={(e) => setOutreachSubject(e.target.value)}
                placeholder="Subject"
                className="mt-2 w-full rounded-md border border-gray-200 px-2.5 py-1.5 text-[13px] font-medium text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
              />
              <textarea
                value={outreachBody}
                onChange={(e) => setOutreachBody(e.target.value)}
                rows={6}
                placeholder="Write your message…"
                className="mt-2 w-full resize-y rounded-md border border-gray-200 px-2.5 py-2 text-[12px] leading-relaxed text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
              />
            </div>

            {outreachNotice && (
              <div className="mt-3 rounded-lg bg-[#EAF1FF] p-2.5 text-[11px] leading-relaxed text-[#0A2A6B]">
                {outreachNotice}
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(`${outreachSubject.trim()}\n\n${outreachBody.trim()}`)}
                  className="rounded-lg bg-gray-100 px-3 py-1.5 text-[11px] font-bold text-gray-700 transition hover:bg-gray-200"
                >
                  Copy draft
                </button>
                {newOutreach.threadId && (
                  <button
                    type="button"
                    disabled={outreachBusy}
                    onClick={() => void runArchiveToggle()}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-[11px] font-bold text-gray-500 transition hover:bg-gray-50 disabled:opacity-50"
                  >
                    {newOutreach.state === 'archived' ? 'Reopen' : 'Archive'}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNewOutreach(null)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-[11px] font-bold text-gray-500 transition hover:bg-gray-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={outreachBusy || stagingReadOnly}
                  title={stagingReadOnly ? 'Staging is read-only — sending is disabled.' : undefined}
                  onClick={() => void runOutreachAction()}
                  className={`rounded-lg px-3 py-1.5 text-[11px] font-bold text-white transition disabled:opacity-50 ${
                    newOutreach.state === 'replied' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#1352BF] hover:bg-[#0F4299]'
                  }`}
                >
                  {outreachBusy ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3 w-3 animate-spin" /> Working…
                    </span>
                  ) : newOutreach.state === 'replied' ? (
                    'Open thread & reply'
                  ) : newOutreach.state === 'awaits_reply' || newOutreach.state === 'sent' ? (
                    'Send follow-up'
                  ) : newOutreach.state === 'archived' ? (
                    'Reopen thread'
                  ) : (
                    'Send first email'
                  )}
                </button>
              </div>
            </div>
            <div className="mt-2 text-[10px] leading-relaxed text-gray-400">
              Primary action queues an approved outbox draft → Power Automate sends on production. On staging (read-only) nothing is sent.
            </div>
          </div>
        </div>
      )}
      </aside>

      {/* Template library modal (bulk toolbar) */}
      {templateLibOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
              <h3 className="text-sm font-bold text-gray-900">
                Template Library — {libDraft ? 'Tulis template' : 'Semua template tersimpan'}
              </h3>
              <button
                type="button"
                onClick={closeTemplateLib}
                className="rounded-md p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {libMsg && (
              <div className="mx-5 mt-3 rounded-lg border border-[#B8CCF0] bg-[#EAF1FF] px-3 py-2 text-xs font-medium text-[#0A2A6B]">
                {libMsg}
              </div>
            )}

            {libDraft ? (
              <div className="flex flex-col gap-3 overflow-y-auto px-5 py-4">
                <label className="flex flex-col gap-1 text-xs font-semibold text-gray-600">
                  Nama template
                  <input
                    value={libDraft.name}
                    onChange={(e) => setLibDraft({ ...libDraft, name: e.target.value })}
                    placeholder="cth: Showcase Strategi A"
                    className="rounded-md border border-gray-200 px-2.5 py-1.5 text-[13px] text-gray-800 outline-none focus:border-[#1352BF]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-gray-600">
                  Subject
                  <input
                    value={libDraft.subject}
                    onChange={(e) => setLibDraft({ ...libDraft, subject: e.target.value })}
                    placeholder="Gunakan {name} untuk nama & {campaign} untuk kampanye"
                    className="rounded-md border border-gray-200 px-2.5 py-1.5 text-[13px] text-gray-800 outline-none focus:border-[#1352BF]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-gray-600">
                  Body
                  <textarea
                    value={libDraft.body}
                    onChange={(e) => setLibDraft({ ...libDraft, body: e.target.value })}
                    rows={10}
                    placeholder="Isi pesan — gunakan {name}/{campaign}. Baris baru menjadi paragraf terpisah."
                    className="resize-y rounded-md border border-gray-200 px-2.5 py-1.5 text-[13px] text-gray-800 outline-none focus:border-[#1352BF]"
                  />
                </label>
                <div className="mt-1 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setLibDraft(null)}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => void libSave()}
                    disabled={libBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1352BF] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0F4299] disabled:opacity-40"
                  >
                    {libBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Simpan
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 px-5 py-3">
                  <span className="text-xs text-gray-500">{libTemplates.length} template tersimpan</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setLibDraft({ name: DEMO_TEMPLATE.name, subject: DEMO_TEMPLATE.subject, body: DEMO_TEMPLATE.body })
                      }
                      title="Muat contoh template (bisa kamu ubah lalu simpan)"
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#1352BF]" /> Contoh
                    </button>
                    <button
                      type="button"
                      onClick={libStartNew}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1352BF] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0F4299]"
                    >
                      <FileText className="h-3.5 w-3.5" /> Template baru
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto px-5 pb-4">
                  {libTemplates.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 p-5 text-center">
                      <p className="text-xs font-medium text-gray-600">Belum ada template tersimpan.</p>
                      <p className="mt-1 text-[11px] text-gray-400">
                        Klik “Contoh” untuk memuat template demo yang bisa kamu ubah, lalu “Simpan”.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {libTemplates.map((t) => (
                        <div key={t.id ?? t.name} className="rounded-xl border border-gray-200 p-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-semibold text-gray-800">{t.name}</div>
                              <div className="truncate text-[11px] text-gray-500">{t.subject}</div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => libStartEdit(t)}
                                className="rounded-md p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
                                title="Edit"
                              >
                                <FileText className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void libDelete(t.id ?? '')}
                                disabled={libBusy || !t.id}
                                className="rounded-md p-1.5 text-gray-500 transition hover:bg-red-50 hover:text-red-600"
                                title="Hapus"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="mt-2 max-h-20 overflow-hidden text-[12px] leading-relaxed text-gray-600">{t.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ */
/* MIDDLE — Full chat (goal & memory + thread + composer)              */
/* ------------------------------------------------------------------ */

function ChatPane({
  creatorId,
  creator,
  preferredThreadId,
  onThreadChange,
  onDeleted,
  onSent,
  perfByHandle,
  perfSeed,
  categoryOverride,
  onBlock,
  blocked,
}: {
  creatorId: string
  creator: CreatorRecord | null
  preferredThreadId?: string | null
  onThreadChange: (t: Thread | null) => void
  onDeleted: () => void
  onSent: () => void
  perfByHandle?: Map<string, PerfSignal>
  perfSeed?: { handle: string; subject: string; body: string; email?: string } | null
  categoryOverride?: InboxCategory | null
  onBlock?: () => void
  blocked?: boolean
}) {
  const stagingReadOnly = IS_STAGING_READONLY
  const [threads, setThreads] = useState<Thread[]>([])
  const [threadId, setThreadId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)

  // Composer
  const [draftSubject, setDraftSubject] = useState('')
  const [draftBody, setDraftBody] = useState('')
  const [sending, setSending] = useState(false)
  const [composerNotice, setComposerNotice] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [draftAttachment, setDraftAttachment] = useState<{ name: string; mime: string; dataUrl?: string; url?: string | null } | null>(null)
  // Attachments pulled from a template (persisted public URLs), shown as images.
  const [draftAttachments, setDraftAttachments] = useState<OutboxAttachmentRef[]>([])
  const attachInputRef = useRef<HTMLInputElement | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)
  const msgListRef = useRef<HTMLDivElement | null>(null)

  // Creator stats strip (followers/sold/revenue/TikTok/campaign/source) — mirrors
  // the detail panel so the data is visible on the split screen without opening
  // the right-hand details.
  // Templates (grouped by category, like Inbox)
  const [templateMap, setTemplateMap] = useState<ReplyTemplateMap>({})
  const [tplOpen, setTplOpen] = useState(false)

  // Goal (thread context) — shown above composer
  const [goalOpen, setGoalOpen] = useState(false)
  const [goalDraft, setGoalDraft] = useState('')
  const [goalBusy, setGoalBusy] = useState(false)

  const thread = threads.find((t) => t.id === threadId) ?? threads[0] ?? null

  // New-contact mode: an opened Performance creator that has no matched thread
  // yet. The middle pane becomes an inbox-like compose (subject + message)
  // seeded by the perf chip. Send is draft-first and only enabled when we can
  // resolve a real address (never invented).
  const isNewContact = !loading && !thread && !!perfSeed

  useEffect(() => {
    if (isNewContact && perfSeed) {
      setDraftSubject(perfSeed.subject)
      setDraftBody(perfSeed.body)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNewContact])

  // Show which inbox filter category this conversation currently sits in
  // (needs reply / follow-up / etc.), mirroring the left list rule.
  const chatCategory = useMemo<InboxCategory | null>(() => {
    // Prefer the category the selection came from (the list's filter logic) so
    // the chat pane — and the AI reply scenario — always matches the filter the
    // conversation sits in. Fall back to the shared decideCategory rule.
    if (categoryOverride) return categoryOverride
    if (!thread) return null
    const inbound = [...messages].filter((m) => m.direction === 'inbound')
    const protected_ = inbound.some((m) =>
      PROTECTED_FOLLOWUP_SENDERS.includes((m.fromAddress || '').toLowerCase()),
    )
    const latest = [...messages].sort(sortMessagesOldestFirst).pop()
    return decideCategory({
      dueFollowup: false,
      protected_,
      manualCategory: thread.manualCategory,
      candidateCategory: null,
      latestDirection: latest?.direction,
      latestReceivedAt: latest?.receivedAt,
      latestSentAt: latest?.sentAt,
    })
  }, [categoryOverride, thread, messages])

  useEffect(() => {
    void getOutreachService().getReplyTemplates().then(setTemplateMap).catch(() => setTemplateMap(DEFAULT_TEMPLATE_FOLDERS))
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setThreads([])
    setThreadId(null)
    setMessages([])
    setDraftBody('')
    setDraftSubject('')
    setDraftAttachment(null)
    setDraftAttachments([])
    const svc = getOutreachService()
    // Always load the creator's threads so multi-conversation creators keep the
    // thread switcher. Additionally, when the selected conversation is not yet
    // linked to this creator (synthetic/id-mismatch creator id), the creatorId
    // lookup returns nothing — so also load that single thread by its real id
    // and merge it in. This fixes "profile shows but message history is empty".
    void (async () => {
      try {
        // A synthetic owner key ("thread:<id>") is not a real creator_id —
        // querying it against the bigint column throws and aborts the fallback
        // below. Skip the creator-id listing in that case and rely on the
        // explicit thread id instead.
        const ts = creatorId?.startsWith('thread:')
          ? []
          : await svc.listThreads({ creatorId }).catch(() => [] as Thread[])
        const extra = preferredThreadId
          ? await svc.getThread(preferredThreadId).catch(() => null)
          : null
        if (!active) return
        const merged = extra && !ts.some((t) => t.id === extra.id) ? [...ts, extra] : ts
        setThreads(merged)
        const target =
          (preferredThreadId ? merged.find((t) => t.id === preferredThreadId) : undefined) ??
          merged[0] ??
          null
        setThreadId(target?.id ?? null)
        onThreadChange(target)
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [creatorId, preferredThreadId])

  useEffect(() => {
    if (!threadId) {
      setMessages([])
      return
    }
    let active = true
    void getOutreachService()
      .listMessages({ threadId })
      .then((msgs) => {
        if (active) setMessages([...msgs].sort(sortMessagesOldestFirst))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [threadId])

  // Sync goal draft when the active thread changes.
  useEffect(() => {
    setGoalDraft(thread?.goal ?? '')
  }, [thread?.id])

  // Grow the reply box up to a cap (176px), then scroll inside it — mirrors
  // Inbox so the composer stays compact while typing long replies.
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const next = Math.min(el.scrollHeight, 176)
    if (Math.abs(parseFloat(el.style.height || '0') - next) > 2) {
      el.style.height = 'auto'
      el.style.height = `${next}px`
    }
  }, [draftBody, threadId, messages])

  // Auto-scroll to the newest bubble whenever the thread or its messages change.
  useEffect(() => {
    const el = msgListRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [threadId, messages])

  const deleteThread = async () => {
    if (!thread) return
    setDeleting(true)
    try {
      await getOutreachService().deleteThread(thread.id)
      onDeleted()
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  const saveGoal = async () => {
    if (!thread) return
    const next = goalDraft.trim() || null
    if ((thread.goal ?? null) === next) return
    setGoalBusy(true)
    try {
      await getOutreachService().setThreadGoal(thread.id, next)
      setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, goal: next } : t)))
    } finally {
      setGoalBusy(false)
    }
  }

  const attachImage = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) return
    let dataUrl = ''
    try {
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error ?? new Error('Could not read the image.'))
        reader.readAsDataURL(file)
      })

      let url: string | null = null
      if (import.meta.env.VITE_SUPABASE_URL) {
        const client = getSupabaseClient()
        const { data: userData } = await client.auth.getUser()
        const uid = userData.user?.id
        if (uid) {
          const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
          const path = `${uid}/outbox/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
          const { error } = await client.storage
            .from('outreach-attachments')
            .upload(path, file, { contentType: file.type, upsert: false })
          if (!error) url = client.storage.from('outreach-attachments').getPublicUrl(path).data.publicUrl
        }
      }

      // Persist the public URL (so the draft keeps the attachment); keep the
      // dataUrl for the local preview.
      setDraftAttachment({ name: file.name, mime: file.type || 'image/png', url, dataUrl })
    } catch {
      // Upload failed (e.g. anonymous) — keep a local-only preview. The draft
      // won't persist it (no public URL) but the user still sees it.
      setDraftAttachment({ name: file.name, mime: file.type || 'image/png', dataUrl })
    }
  }

  const applyTemplate = (t: ReplyTemplate) => {
    const inbound = [...messages].reverse().find((m) => m.direction === 'inbound')
    // Prefer the creator's real identity — email-derived name, or the TikTok
    // handle when no email exists — then the inbound sender, then the id. Only
    // falls back to the generic "there" when no usable name exists anywhere.
    const rawName =
      creator?.email || creator?.normalizedTiktok
        ? displayName(creator)
        : inbound?.fromAddress
          ? displayName({ id: thread?.id ?? '', email: inbound.fromAddress } as CreatorRecord)
          : displayName({ id: thread?.id ?? '' } as CreatorRecord)
    const name = /^#\d+$/.test(rawName) || !rawName ? 'there' : rawName
    const lastContactAt = thread?.lastMessageAt ? thread.lastMessageAt : inbound?.receivedAt ?? ''
    const ctx = {
      name,
      campaign: campaignFromThread(undefined, thread?.subject),
      last_message: snippetOf(inbound?.body),
      last_msg_block: (inbound?.body ?? '').trim() ? '1' : '',
      no_last_msg_block: (inbound?.body ?? '').trim() ? '' : '1',
      // Same fix as renderTemplateForCreator: use the thread's authoritative last
      // activity (any direction) — NOT only the latest inbound message, which
      // silently reported "0 days" whenever the last message was outgoing.
      // followUpPhrase renders real gaps as "3 days", unknown/zero as "a while".
      days_phrase: followUpPhrase(lastContactAt),
      goal: thread?.goal ?? '',
      followers: creator?.followers ? creator.followers.toLocaleString() : '',
    }
    setDraftBody(renderTemplate(t.body, ctx))
    if (t.subject) setDraftSubject(renderTemplate(t.subject, ctx))
    // Carry any template attachments through as image previews (like the classic
    // Inbox does), so e.g. the "Step by Step" sample image shows in the composer.
    setDraftAttachments((t.attachments ?? []).map((a) => ({ name: a.name, mime: a.mime, url: a.url })))
    setTplOpen(false)
  }

  const send = async () => {
    if (stagingReadOnly) return
    // New-contact mode: no thread/creator yet — queue an outbox DRAFT to the
    // resolved address (never auto-sent). Disabled unless we have a real email.
    if (isNewContact) {
      if (!perfSeed?.email || !draftBody.trim()) return
      setSending(true)
      try {
        await getOutreachService().createOutboxDraft({
          toAddress: perfSeed.email,
          subject: draftSubject.trim() || perfSeed.subject,
          body: toEmailHtml(draftBody.trim()),
          status: 'draft',
        })
        setDraftBody('')
        setDraftSubject('')
        onSent()
      } finally {
        setSending(false)
      }
      return
    }
    if (!thread || !draftBody.trim()) return
    // Avoid a silent no-op / duplicate when an identical manual reply is already
    // queued for this thread (dedup). Give clear feedback instead.
    let pendingDuplicate: OutboxItem | null = null
    try {
      pendingDuplicate = await getOutreachService().findPendingReply({
        threadId: String(thread.id),
        toAddress: creator?.email ?? '',
        subject: draftSubject.trim() || thread.subject,
        body: toEmailHtml(draftBody.trim()),
      })
    } catch {
      // If the dedup lookup itself fails, fall through and attempt the send —
      // any real error will surface in the composer notice below.
      pendingDuplicate = null
    }
    if (pendingDuplicate) {
      setComposerNotice('Balasan untuk percakapan ini sudah masuk antrian (pending) — tidak dibuat duplikat.')
      return
    }
    setSending(true)
    try {
      const baseInput = {
        toAddress: creator?.email ?? '',
        subject: draftSubject.trim() || thread.subject,
        body: toEmailHtml(draftBody.trim()),
        threadId: thread.id,
        campaignId: thread.campaignId ?? undefined,
        replyToOutlookId: lastInboundOutlookId(messages),
        status: 'approved' as const,
        priority: 1,
        attachment: draftAttachment ? { name: draftAttachment.name, mime: draftAttachment.mime, dataUrl: draftAttachment.dataUrl, url: draftAttachment.url ?? null } : undefined,
        attachments: draftAttachments,
      }
      const attemptSend = (withCreator: boolean) =>
        getOutreachService().createOutboxDraft(
          withCreator ? { ...baseInput, creatorId } : { ...baseInput, creatorId: undefined },
        )
      try {
        await attemptSend(true)
      } catch (e) {
        // Fallback: the outbox row's FK to creators_mirror fails when the linked
        // creator is stale/missing from the mirror. Retry once without the creator
        // link — the reply still goes to the right address, and the thread keeps
        // its creator reference.
        const msg = String((e as Error)?.message ?? e)
        if (msg.includes('is not present in table') || (msg.includes('foreign key') && msg.includes('creator_id'))) {
          await attemptSend(false)
        } else {
          throw e
        }
      }
      setDraftBody('')
      setDraftAttachment(null)
      setDraftAttachments([])
      setComposerNotice(null)
      // Mirror the classic Inbox: after a reply is queued, archive the thread so
      // it leaves the active list.
      await getOutreachService().setThreadArchived(thread.id, true)
      onSent()
    } catch (e) {
      const msg = String((e as Error)?.message ?? e)
      setComposerNotice('Gagal mengantri balasan: ' + (msg || 'kesalahan tidak diketahui'))
    } finally {
      setSending(false)
    }
  }

  // Local "Suggest reply" — AI proposes, Alex reviews + sends.
  const localFallbackDraft = (): string => {
    const lastInbound = [...messages].reverse().find((m) => m.direction === 'inbound')
    const latest = (lastInbound?.body ?? '').toLowerCase()
    if (/sample|shipping address|full name|\baddress\b/.test(latest)) {
      return "Thanks for your interest in our samples! Could you confirm your full name and shipping address so we can arrange delivery? Once confirmed, I'll send the tracking details as soon as they ship."
    }
    if (/follow up|check in|still keen|status/.test(latest)) {
      return "Just checking in on my last message — still keen to move forward? Happy to share the details whenever you're ready."
    }
    if (/done|\badded\b|showcase link|screenshot/.test(latest)) {
      return (
        "Thanks so much for confirming — great to hear you've added the products to your TikTok Showcase.\n\n" +
        "Could you share your Showcase link or a quick screenshot so I can verify everything looks right? Once confirmed, I'll send over the next steps for the paid collaboration."
      )
    }
    return (
      "Thanks for getting back to me! I'm glad you're interested.\n\n" +
      'To get the paid collaboration started, could you add the products I mentioned to your TikTok Showcase? ' +
      "Once that's done, I'll send over the rates and the next steps for you.\n\n" +
      'Appreciate it — Alex'
    )
  }

  // Pick the approved template copy for a category to ground the AI reply: the
  // AI composes from this real, Alex-approved message instead of inventing its
  // own pitch. Falls back to the built-in default folder. Returns null when the
  // category has no template.
  function groundingForCategory(cat: ReplyTemplateCategory): { subject: string; body: string } | null {
    const list =
      templateMap[cat] && templateMap[cat].length > 0
        ? templateMap[cat]
        : DEFAULT_TEMPLATE_FOLDERS[cat]
    const tpl = list && list[0]
    return tpl && tpl.body?.trim() ? { subject: tpl.subject ?? '', body: tpl.body } : null
  }

  // Suggest reply (AI): drafts via the reply-draft edge function (Inception
  // mercury-3) with this thread's messages, category scenario, campaign terms,
  // and creator memory. Falls back to a local canned draft if AI is unavailable
  // so the button always produces something.
  const suggestReply = async () => {
    if (!thread || messages.length === 0 || aiBusy) return
    setAiBusy(true)
    try {
      const client = getSupabaseClient()
      const aiAvailable = !!import.meta.env.VITE_SUPABASE_URL && !!client
      let subject: string | null = null
      let body = ''
      if (aiAvailable) {
        const last6 = [...messages].sort(sortMessagesOldestFirst).slice(-6).map((m) => ({
          direction: m.direction,
          subject: m.subject ?? '',
          body: m.body ?? '',
        }))
        const cat = chatCategory ?? 'needs_reply'
        const scenario = CATEGORY_TO_SCENARIO[cat] ?? 'general'
        const ctxText = `${thread.subject ?? ''} ${last6.map((m) => `${m.subject} ${m.body}`).join(' ')}`.toLowerCase()
        const msgSet = new Set([...messages].map((m) => m.id))
        const allCands = await getOutreachService().listCandidates({}).catch(() => [])
        const topIntent = allCands
          .filter((c) => msgSet.has(c.messageId) && c.proposedStatus)
          .sort((a, b) => b.confidence - a.confidence)[0]
        const examples = await pickReplyExamples(ctxText, cat)
        let campaign: {
          name?: string
          offer?: string
          commissionNote?: string
          ctaPhrase?: string
          products?: { name?: string }[]
        } | null = null
        if (thread.campaignId) {
          const c = await getOutreachService().getCampaign(thread.campaignId).catch(() => null)
          if (c) {
            campaign = {
              name: c.name ?? undefined,
              offer: c.offer ?? undefined,
              commissionNote: c.commissionNote ?? undefined,
              ctaPhrase: c.ctaPhrase ?? undefined,
              products: c.products,
            }
          }
        }
        const outboundCount = messages.filter((m) => m.direction === 'outbound').length
        // Data-driven personalization: attach the creator's real performance stage
        // (showcase / posting / gmv) + evidence so the AI reply differs per filter.
        let perfChip = ''
        let perfEvidence = ''
        const handleKey = creator?.normalizedTiktok
        if (handleKey && perfByHandle) {
          const sig = perfByHandle.get(handleKey.toLowerCase())
          if (sig) {
            perfChip = sig.chip
            perfEvidence = chipDetailFrom(sig).evidenceLine
          }
        }
        let memoryNotes: { kind?: string; note?: string }[] = []
        let digest = ''
        if (thread.creatorId) {
          memoryNotes = (await getOutreachService().listCreatorMemory(thread.creatorId).catch(() => [])).slice(0, 12)
          const { data: digestRow } = await client
            .from('creator_digest')
            .select('summary')
            .eq('creator_id', Number(thread.creatorId))
            .maybeSingle()
          digest = (digestRow as { summary?: string } | null)?.summary ?? ''
        }
        const { data, error } = await client.functions.invoke('reply-draft', {
          body: {
            messages: last6,
            examples,
            campaign,
            scenario,
            intent: topIntent?.proposedStatus ?? undefined,
            goal: thread.goal ?? null,
            memoryNotes,
            digest,
            outboundCount,
            perfChip,
            perfEvidence,
            templateGrounding: groundingForCategory(cat as ReplyTemplateCategory),
          },
        })
        if (!error) {
          const res = data as { ok?: boolean; subject?: string | null; body?: string } | null
          if (res?.ok && res.body) {
            subject = res.subject ?? null
            body = res.body
          }
        }
      }
      if (!body) body = localFallbackDraft()
      setDraftSubject(subject && subject !== thread.subject ? subject : draftSubject)
      setDraftBody(body)
    } finally {
      setAiBusy(false)
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-[#F8FAFC]">
      {/* header */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-2.5">
        {threads.length > 1 && (
          <select
            value={thread?.id ?? ''}
            onChange={(e) => {
              setThreadId(e.target.value)
              const t = threads.find((x) => x.id === e.target.value) ?? null
              onThreadChange(t)
            }}
            className="max-w-[220px] rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700 outline-none focus:border-[#1352BF]"
          >
            {threads.map((t) => (
              <option key={t.id} value={t.id}>
                {t.subject || '(no subject)'}
              </option>
            ))}
          </select>
        )}
        <h2 className="truncate text-sm font-semibold text-gray-900">
          {isNewContact && perfSeed ? `@${perfSeed.handle}` : thread?.subject ?? 'Select a creator on the left'}
        </h2>
        {chatCategory && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600">
            <span className={`h-1.5 w-1.5 rounded-full ${CAT_DOT[chatCategory]}`} />
            {CAT_LABEL[chatCategory]}
          </span>
        )}
        {confirmDelete && thread && (
          <div className="flex shrink-0 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1">
            <span className="text-[11px] font-medium text-red-600">Delete conversation?</span>
            <button
              onClick={() => void deleteThread()}
              disabled={deleting}
              className="rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? '…' : 'Yes'}
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-500 transition hover:bg-gray-50"
            >
              No
            </button>
          </div>
        )}
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-gray-400">
          <Mail className="h-3 w-3" />{' '}
          {creator?.email ?? messages.find((m) => m.direction === 'inbound')?.fromAddress ?? '—'}
        </span>
        <button
          onClick={() => setConfirmDelete((v) => !v)}
          disabled={!thread}
          title="Delete this conversation (junk / promotion)"
          aria-label="Delete conversation"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-gray-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => onBlock?.()}
          disabled={!thread || !onBlock || blocked}
          title={blocked ? 'Blocked — permanent, cannot be restored' : 'Block this creator (hides them from every view)'}
          aria-label="Block creator"
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition disabled:cursor-not-allowed disabled:opacity-40 ${
            blocked ? 'bg-red-50 text-red-600 ring-1 ring-inset ring-red-100' : 'text-gray-400 hover:bg-red-50 hover:text-red-600'
          }`}
        >
          <Ban className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Creator stats strip is intentionally omitted — it duplicates the left
          creator/performance info. The central message area stays clean. */}

      {/* messages */}
      <div ref={msgListRef} className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
        {isNewContact && (
          <div className="rounded-lg border border-[#EAF1FF] bg-[#F5F9FF] p-3 text-[12px] leading-relaxed text-[#0A2A6B]">
            <span className="font-semibold">New contact</span> — send your first outreach below.
            {perfSeed?.email
              ? ' It will queue as a draft for your review (nothing is auto-sent).'
              : ' No matched email yet, so Send is disabled — copy the draft and send it manually.'}
          </div>
        )}
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#1352BF]" /> Loading chat…
          </div>
        ) : messages.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-400">No messages yet for this creator.</div>
        ) : (
          messages.map((m) => {
            const out = m.direction === 'outbound'
            return (
              <div key={m.id} className={`flex items-end gap-2 ${out ? 'justify-end' : 'justify-start'}`}>
                {!out && (
                  <span className="mb-0.5 flex h-7 w-7 shrink-0 overflow-hidden rounded-full ring-1 ring-gray-200">
                    <TapbackAvatar {...avatarFor(creator)} />
                  </span>
                )}
                <div
                  className={`min-w-0 max-w-[80%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    out ? 'bg-[#EAF1FF] text-gray-900 ring-1 ring-inset ring-[#DCE6FA]' : 'bg-white text-gray-800 ring-1 ring-inset ring-gray-200/80'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{htmlToText(m.body)}</p>
                  <div className={`mt-1 text-[10px] ${out ? 'text-[#0A2A6B]' : 'text-gray-400'}`}>{relTime(m.receivedAt)}</div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Goal (collapsible, thread context) */}
      <div className="border-t border-gray-100 px-3 py-2">
        <button
          type="button"
          onClick={() => setGoalOpen((o) => !o)}
          className="flex w-full items-center gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5 text-left transition hover:bg-gray-100"
        >
          <Target className="h-3.5 w-3.5 shrink-0 text-[#0A2A6B]" />
          <span className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-gray-500">Goal</span>
          <span className="min-w-0 flex-1 truncate text-[11px] text-gray-400">
            {goalDraft ? goalDraft : 'No goal set'}
          </span>
          <span className="shrink-0 text-[11px] text-gray-400">{goalOpen ? '▲' : '▼'}</span>
        </button>
        {goalOpen && (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-2.5">
            <input
              value={goalDraft}
              onChange={(e) => setGoalDraft(e.target.value)}
              onBlur={() => void saveGoal()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  ;(e.target as HTMLInputElement).blur()
                }
              }}
              placeholder="What is this thread moving toward? (e.g. collect shipping address)"
              className="min-w-0 flex-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[12px] text-gray-700 outline-none placeholder:text-gray-400 focus:border-gray-200 focus:bg-white"
            />
            {goalBusy && <span className="shrink-0 text-[11px] text-gray-400">saving…</span>}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-gray-100 p-3">
        <div className="rounded-xl border border-gray-200 bg-white p-2.5">
          {/* Reply (subject) */}
          <div className="flex items-center gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5">
            <span className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-gray-400">Reply</span>
            <input
              value={draftSubject}
              onChange={(e) => setDraftSubject(e.target.value)}
              placeholder="Subject"
              className="min-w-0 flex-1 rounded-md border-none bg-transparent text-[13px] font-medium text-gray-700 outline-none placeholder:text-gray-400"
            />
          </div>

          {/* Draft body — auto-grows with content, scrolls internally on long replies */}
          <textarea
            ref={bodyRef}
            rows={3}
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                void send()
              }
            }}
            placeholder="Write your reply… (Ctrl+Enter to send)"
            className="mt-1.5 min-h-24 w-full resize-none overflow-y-auto rounded-md border border-gray-200 bg-gray-50 p-2 text-sm leading-relaxed text-gray-800 outline-none placeholder:text-gray-400 focus:border-[#1352BF] focus:bg-white"
            style={{ maxHeight: 176 }}
          />

          {/* Templates popover (opens inline, below the body) — scoped to the
              active thread's category, mirrors the classic Inbox: Quick section
              plus the current category folder. */}
          {tplOpen && (
            <div className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-gray-200 bg-white p-1">
              {chatCategory ? (
                <>
                  <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-400">
                    Quick
                  </div>
                  {QUICK_TEMPLATES.map((t, i) => (
                    <button
                      key={`quick-${i}`}
                      onClick={() => applyTemplate({ category: 'needs_reply', ...t } as ReplyTemplate)}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-gray-700 transition hover:bg-gray-50"
                    >
                      <span className="truncate">{t.name}</span>
                      {(t.attachments?.length ?? 0) > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-gray-400">
                          <Paperclip className="h-3 w-3" /> {t.attachments!.length}
                        </span>
                      )}
                    </button>
                  ))}
                  <div className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-gray-400">
                    {TEMPLATE_META[chatCategory as ReplyTemplateCategory]?.label ?? chatCategory}
                  </div>
                  {(() => {
                    const list =
                      (templateMap[chatCategory as ReplyTemplateCategory] ?? []).length > 0
                        ? templateMap[chatCategory as ReplyTemplateCategory]
                        : DEFAULT_TEMPLATE_FOLDERS[chatCategory as ReplyTemplateCategory] ?? []
                    if (list.length === 0) {
                      return (
                        <div className="px-2.5 py-1.5 text-xs text-gray-400">
                          No templates for this category.
                        </div>
                      )
                    }
                    return list.map((t, i) => (
                      <button
                        key={`${t.name}-${i}`}
                        onClick={() => applyTemplate(t)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-gray-700 transition hover:bg-gray-50"
                      >
                        <span className="truncate">{t.name || 'Template'}</span>
                        {(t.attachments?.length ?? 0) > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-gray-400">
                            <Paperclip className="h-3 w-3" /> {t.attachments!.length}
                          </span>
                        )}
                      </button>
                    ))
                  })()}
                </>
              ) : (
                <div className="px-2.5 py-1.5 text-xs text-gray-400">Select a conversation first.</div>
              )}
            </div>
          )}

          {composerNotice && (
            <div className="mb-1 px-0.5 text-[12px] font-medium text-amber-600">{composerNotice}</div>
          )}
          {/* Bottom action bar — Attach + Templates beside Send reply */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              ref={attachInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void attachImage(file)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => attachInputRef.current?.click()}
              title="Attach one image (max 5 MB)"
              aria-label="Attach image"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 ring-1 ring-inset ring-gray-200 transition hover:text-gray-800"
            >
              <Paperclip className="h-3.5 w-3.5" /> Attach
            </button>
            {draftAttachment && (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className="relative shrink-0">
                  <img
                    src={draftAttachment.dataUrl ?? ''}
                    alt={draftAttachment.name}
                    className="h-9 w-9 rounded-md border border-gray-200 bg-white object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftAttachment(null)}
                    title="Remove image"
                    className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-700 text-white transition hover:bg-gray-900"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
                <span className="max-w-[140px] truncate text-[11px] font-medium text-gray-500">{draftAttachment.name}</span>
              </span>
            )}
            {draftAttachments.map((a) => (
              <span key={a.url} className="inline-flex min-w-0 items-center gap-1.5">
                <span className="relative shrink-0">
                  <img
                    src={a.url}
                    alt={a.name}
                    className="h-9 w-9 rounded-md border border-gray-200 bg-white object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftAttachments((prev) => prev.filter((x) => x.url !== a.url))}
                    title="Remove image"
                    className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-700 text-white transition hover:bg-gray-900"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
                <span className="max-w-[140px] truncate text-[11px] font-medium text-gray-500">{a.name}</span>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setTplOpen((o) => !o)}
              title="Templates"
              aria-label="Templates"
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                tplOpen ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 ring-1 ring-inset ring-gray-200 hover:text-gray-800'
              }`}
            >
              <FileText className="h-3.5 w-3.5" /> Templates
            </button>

            <span className="ml-auto hidden text-[11px] text-gray-400 lg:inline">Ctrl+Enter to send</span>
            <button
              type="button"
              onClick={() => void suggestReply()}
              disabled={!thread || messages.length === 0 || aiBusy}
              title="Fill the draft with an AI-rephrased reply (you still click Send)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 ring-1 ring-inset ring-gray-200 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-500" /> : <Sparkles className="h-3.5 w-3.5 text-gray-500" />}
              {aiBusy ? 'Thinking…' : 'Suggest reply (AI)'}
            </button>
            <button
              onClick={() => void send()}
              disabled={sending || !draftBody.trim() || (isNewContact && !perfSeed?.email) || stagingReadOnly}
              title={stagingReadOnly ? 'Staging is read-only — sending is disabled.' : undefined}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1352BF] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#0F4299] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? 'Queuing…' : 'Send reply'}
            </button>
          </div>
        </div>
      </div>
    </main>
  )
}

/* ------------------------------------------------------------------ */
/* RIGHT — Details: profile + track + timeline + memory                */
/* ------------------------------------------------------------------ */

type CreatorStats = {
  found?: boolean
  tiktokLink?: string | null
  followers?: number | null
  revenue?: number | null
  itemSold?: number | null
  sourceRevenue?: string | null
  campaign?: string | null
}

function DetailPanel({
  creatorId,
  thread,
  initialCreator,
}: {
  creatorId: string
  thread: Thread | null
  initialCreator?: CreatorRecord | null
}) {
  // Prefer the enriched record from the list so email/avatar match the inbox
  // immediately; fall back to the fetched master record.
  const [creator, setCreator] = useState<CreatorRecord | null>(initialCreator ?? null)
  const [creatorStats, setCreatorStats] = useState<CreatorStats | null>(null)
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [events, setEvents] = useState<StatusEvent[]>([])
  const [campaigns, setCampaigns] = useState<CampaignContext[]>([])
  const [loading, setLoading] = useState(true)

  // Memory (used to personalize drafts)
  const [memoryList, setMemoryList] = useState<CreatorMemory[]>([])
  const [memoryKind, setMemoryKind] = useState<CreatorMemoryKind>('insight')
  const [memoryText, setMemoryText] = useState('')
  const [memoryBusy, setMemoryBusy] = useState(false)

  // Status label (manual dropdown update)
  const [statusBusy, setStatusBusy] = useState<string | null>(null)

  // AI review (right panel)
  const [pendingCands, setPendingCands] = useState<ClassificationCandidate[]>([])
  const [proposalBusy, setProposalBusy] = useState<string | null>(null)
  const [msgIds, setMsgIds] = useState<Set<string>>(new Set())
  // Fallback identity when the creator master-record is missing: derive from the
  // newest inbound message in this thread so the profile is never empty.
  const [inboundMeta, setInboundMeta] = useState<{ email?: string }>({})
  // Event Track performance (read-only, staging-only)
  const [perf, setPerf] = useState<PerfSignal | undefined>(undefined)

  // Hide creator (Delete vs Block) — actions surface in the detail panel.
  const { suppressions, suppress, restore } = useCreatorSuppressions()
  const [hideBusy, setHideBusy] = useState(false)
  const [hideNote, setHideNote] = useState('')

  const creatorIdentity = useMemo(() => {
    const email = creator?.email ? normalizeEmail(creator.email) : undefined
    const tiktok = creator?.normalizedTiktok
      ? creator.normalizedTiktok.toLowerCase().replace(/^@/, '')
      : undefined
    return { email, tiktok }
  }, [creator])

  const currentSuppression = useMemo(() => {
    return (suppressions ?? []).find((s) => {
      if (s.restoredAt) return false
      if (creatorIdentity.email && s.normalizedEmail && s.normalizedEmail.toLowerCase() === creatorIdentity.email) return true
      if (creatorIdentity.tiktok && s.normalizedTiktok && s.normalizedTiktok.toLowerCase().replace(/^@/, '') === creatorIdentity.tiktok) return true
      return false
    }) ?? null
  }, [suppressions, creatorIdentity])

  const doSuppress = async (mode: 'deleted' | 'blocked') => {
    if (hideBusy || (!creatorIdentity.email && !creatorIdentity.tiktok)) return
    setHideBusy(true)
    setHideNote('')
    try {
      await suppress({
        mode,
        normalizedEmail: creatorIdentity.email,
        normalizedTiktok: creatorIdentity.tiktok ? `@${creatorIdentity.tiktok}` : undefined,
        reason: mode === 'blocked' ? 'Blocked from profile' : 'Deleted from profile',
      })
      setHideNote(mode === 'blocked' ? 'Blocked — permanent, cannot be restored.' : 'Hidden (soft delete).')
    } catch (e) {
      setHideNote(e instanceof Error ? e.message : 'Failed to hide creator.')
    } finally {
      setHideBusy(false)
    }
  }

  const doRestore = async () => {
    if (hideBusy || !currentSuppression) return
    setHideBusy(true)
    setHideNote('')
    try {
      await restore(currentSuppression.id)
      setHideNote('Restored — will show again in Inbox.')
    } catch (e) {
      setHideNote(e instanceof Error ? e.message : 'Failed to restore.')
    } finally {
      setHideBusy(false)
    }
  }

  // Reset to the newly selected creator whenever the selection changes, so the
  // panel never carries over the previous creator's identity/stats.
  useEffect(() => {
    setCreator(initialCreator ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creatorId])

  useEffect(() => {
    let active = true
    setLoading(true)
    const svc = getOutreachService()
    void Promise.all([
      svc.getCreator(creatorId),
      svc.listWorkflows(creatorId),
      svc.listStatusEvents({ creatorId }),
      svc.listCampaigns(),
    ])
      .then(([rec, wfs, evts, camps]) => {
        if (!active) return
        setCreator(rec)
        setWorkflows(wfs)
        setEvents(evts)
        setCampaigns(camps)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [creatorId])

  // Load external Creator Data Finder stats (followers/sold/TikTok/campaign/source) by email.
  // Falls back to the newest inbound sender when the creator record lacks an email.
  useEffect(() => {
    let cancelled = false
    setCreatorStats(null)
    const email = creator?.email ?? inboundMeta.email ?? perf?.contact ?? ''
    if (!email || !import.meta.env.VITE_SUPABASE_URL) return
    void (async () => {
      try {
        const client = getSupabaseClient()
        const { data } = await client.functions.invoke('creator-info', { body: { email } })
        if (!cancelled && data && (data as any).ok) {
          if ((data as any).found) {
            setCreatorStats({ ...((data as any).creator as CreatorStats), found: true })
          } else {
            setCreatorStats({ found: false })
          }
        } else if (!cancelled) {
          setCreatorStats({ found: false })
        }
      } catch {
        if (!cancelled) setCreatorStats({ found: false })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [creatorId, creator?.email, inboundMeta.email, perf?.contact])

  // Load creator memory when thread/creator changes.
  useEffect(() => {
    let active = true
    setMemoryText('')
    void getOutreachService()
      .listCreatorMemory(creatorId)
      .then((m) => {
        if (active) setMemoryList(m)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [creatorId, thread?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load thread message ids (to map AI candidates to this thread).
  useEffect(() => {
    if (!thread) {
      setMsgIds(new Set())
      setInboundMeta({})
      return
    }
    let active = true
    void getOutreachService()
      .listMessages({ threadId: thread.id })
      .then((msgs) => {
        if (!active) return
        setMsgIds(new Set(msgs.map((m) => m.id)))
        const inbound = msgs.filter((m) => m.direction === 'inbound').sort(sortMessagesOldestFirst).pop()
        setInboundMeta({ email: inbound?.fromAddress ?? undefined })
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [thread?.id])

  useEffect(() => {
    let active = true
    setPendingCands([])
    void getOutreachService()
      .listCandidates({ decision: 'pending' })
      .then((cs) => {
        if (active) setPendingCands(cs)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [thread?.id])

  // Event Track performance (read-only, staging-only)
  useEffect(() => {
    if (!EVENT_TRACK_ENABLED || !creator?.normalizedTiktok) {
      setPerf(undefined)
      return
    }
    let active = true
    void fetchPerfByHandle().then((m) => {
      if (active) setPerf(m.get((creator!.normalizedTiktok!).toLowerCase()))
    })
    return () => {
      active = false
    }
  }, [creatorId, creator?.normalizedTiktok])

  const addMemoryNote = async () => {
    if (!thread?.creatorId || !memoryText.trim()) return
    setMemoryBusy(true)
    try {
      const added = await getOutreachService().addCreatorMemory({
        creatorId: thread.creatorId,
        threadId: thread.id,
        kind: memoryKind,
        note: memoryText.trim(),
        source: 'manual',
      })
      setMemoryList((prev) => [added, ...prev])
      setMemoryText('')
    } finally {
      setMemoryBusy(false)
    }
  }

  const latestOf = (type: WorkflowType): WorkflowStage | undefined =>
    [...events].filter((e) => e.workflow === type).sort((a, b) => (a.confirmedAt > b.confirmedAt ? -1 : 1))[0]?.status

  const campaignName = (campaignId: string | null | undefined): string | undefined =>
    campaignId ? campaigns.find((c) => c.id === campaignId)?.name : undefined

  const timeline = [...events].sort((a, b) => (a.confirmedAt > b.confirmedAt ? -1 : 1))

  const primaryWorkflow = workflows.find((w) => latestOf(w.type)) ?? workflows[0]
  const primaryType: WorkflowType = primaryWorkflow?.type ?? 'sample'
  const currentStatus = latestOf(primaryType) ?? 'not_started'
  // The previous distinct status (newest first) — used to undo an accidental change.
  const prevStatus = timeline[1]?.status

  const applyStatus = async (next: string) => {
    if (!thread || next === currentStatus) return
    // Status must belong to a real creator. Unmatched threads (no creatorId)
    // must never write into a shared/null workflow — that previously caused
    // statuses to leak across different conversations. So we bail out here and
    // the control is disabled in the UI until the thread is matched.
    const cid = thread.creatorId
    if (!cid) return
    setStatusBusy(next)
    try {
      const svc = getOutreachService()
      // If the creator has no workflow yet, provision one on the fly so the
      // status can always be set (otherwise the control is disabled).
      let wf = primaryWorkflow
      if (!wf) {
        const wfType: WorkflowType = STAGE_WORKFLOW[next] ?? 'sample'
        wf = await svc.ensureWorkflow(cid, thread.campaignId ?? null, wfType)
      }
      await svc.recordStatusEvent({
        creatorId: cid,
        threadId: thread.id,
        workflowId: wf.id,
        workflow: wf.type,
        status: next,
        actor: 'user',
        source: 'manual',
        manualReason: 'Manual status update',
      })
      // Refresh both events and workflows so the new status and its track are
      // reflected immediately (including a just-provisioned workflow).
      const [evts, wfs] = await Promise.all([
        svc.listStatusEvents({ creatorId: cid }),
        svc.listWorkflows(cid),
      ])
      setEvents(evts)
      setWorkflows(wfs)
    } finally {
      setStatusBusy(null)
    }
  }

  const threadCands = useMemo(() => pendingCands.filter((c) => msgIds.has(c.messageId)), [pendingCands, msgIds])
  const statusProp = [...threadCands].filter((c) => c.proposedStatus).sort((a, b) => b.confidence - a.confidence)[0]
  const reviewItems = threadCands.filter((c) => !c.proposedStatus || c.needsReview)

  const decideProposal = async (id: string, decision: 'confirmed' | 'rejected') => {
    setProposalBusy(id)
    try {
      await getOutreachService().decideCandidate(id, decision)
      const cs = await getOutreachService().listCandidates({ decision: 'pending' })
      setPendingCands(cs)
    } finally {
      setProposalBusy(null)
    }
  }

  if (loading && !creator) {
    return (
      <aside className="flex w-[320px] shrink-0 flex-col items-center justify-center gap-2 border-l border-gray-200 bg-white text-sm text-gray-400">
        <Loader2 className="h-5 w-5 animate-spin text-[#1352BF]" /> Loading…
      </aside>
    )
  }

  // Identity fallback: when the creator master-record is missing or lacks an
  // email, enrich with the thread's newest inbound sender, then the USEE master
  // contact (perf.contact), so the profile shows a real name + email (avatar
  // initial is never "#"). Never invented — all three are authoritative sources.
  const resolvedEmail = creator?.email || inboundMeta.email || perf?.contact || ''
  const identity: CreatorRecord | null =
    creator?.email
      ? creator
      : resolvedEmail
        ? ({ id: creatorId, email: resolvedEmail, normalizedTiktok: creator?.normalizedTiktok, followers: creator?.followers } as CreatorRecord)
        : creator
  const nameText = displayName(identity)
  const emailText = resolvedEmail || 'no email'

  return (
    <aside className="flex w-[320px] shrink-0 flex-col overflow-y-auto border-l border-gray-200 bg-white">
      {/* Profile (Cekat gradient + Tapback avatar + status label) */}
      <div className="border-b border-gray-200 bg-gradient-to-r from-[#E4EBF9] from-[5%] via-[#F5F5F5] to-[#F5F5F5] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 overflow-hidden rounded-full ring-1 ring-white/60">
              <TapbackAvatar {...avatarFor(identity)} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-gray-900">{nameText}</p>
              <p className="truncate text-xs text-gray-500">{emailText}</p>
              {identity?.normalizedTiktok && (
                <p className="truncate text-[11px] font-semibold text-[#0A2A6B]">@{identity.normalizedTiktok}</p>
              )}
            </div>
          </div>
          {/* Delete/Block — clickable, next to the contact identity (full-width) */}
          <div className="flex shrink-0 items-center gap-1">
            {currentSuppression ? (
              currentSuppression.mode === 'blocked' ? (
                <span
                  className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-red-600 ring-1 ring-inset ring-red-100"
                  title="Blocked — permanent, cannot be restored"
                >
                  <Ban className="h-3 w-3" /> Blocked
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void doRestore()}
                  disabled={hideBusy}
                  title="Restore (soft delete)"
                  className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-700 ring-1 ring-inset ring-amber-200 transition hover:bg-amber-100 disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" /> {hideBusy ? '…' : 'Restore'}
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void doSuppress('deleted')}
                  disabled={hideBusy || (!creatorIdentity.email && !creatorIdentity.tiktok)}
                  title="Delete (soft, bisa di-restore)"
                  className="rounded-md p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void doSuppress('blocked')}
                  disabled={hideBusy || (!creatorIdentity.email && !creatorIdentity.tiktok)}
                  title="Block (permanen)"
                  className="rounded-md p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                >
                  <Ban className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-gray-400">Status</span>
          <span className="relative inline-flex min-w-0 max-w-[180px] items-center gap-1 rounded-lg bg-white py-1 pl-2 pr-1.5 ring-1 ring-inset ring-gray-200">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${WF_DOT[primaryType]}`} />
            <select
              value={currentStatus}
              onChange={(e) => void applyStatus(e.target.value)}
              disabled={statusBusy != null || !thread || !thread.creatorId}
              title={thread?.creatorId ? 'Update status label' : 'Match the creator first — status is only available for identified creators'}
              aria-label="Creator status"
              className="min-w-0 flex-1 cursor-pointer appearance-none bg-transparent pr-4 text-[11px] font-semibold text-[#0A2A6B] outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              {Object.keys(STAGE_LABELS).map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABELS[s]}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 shrink-0 text-gray-400" />
            {prevStatus && prevStatus !== currentStatus && (
              <button
                type="button"
                onClick={() => void applyStatus(prevStatus)}
                disabled={statusBusy != null}
                title={`Revert to ${stageLabel(prevStatus)}`}
                aria-label="Revert status"
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-gray-400 transition hover:bg-white hover:text-[#1352BF] disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
            {statusBusy && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#1352BF]" />}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(creatorStats?.followers ?? creator?.followers) != null && (
            <span className={chip}>
              <Users className="h-3 w-3 text-gray-400" /> {fmtNum(creatorStats?.followers ?? creator?.followers)} followers
            </span>
          )}
          {creatorStats?.itemSold != null && (
            <span className={chip}>
              <Package className="h-3 w-3 text-gray-400" /> {fmtNum(creatorStats.itemSold)} sold
            </span>
          )}
          {creatorStats?.revenue != null && (
            <span className={chip}>
              <DollarSign className="h-3 w-3 text-gray-400" /> {fmtNum(creatorStats.revenue)} revenue
            </span>
          )}
          {(creatorStats?.tiktokLink ?? creator?.tiktokLink) && (
            <a
              href={creatorStats?.tiktokLink ?? creator?.tiktokLink ?? '#'}
              target="_blank"
              rel="noreferrer"
              className={`${chip} transition hover:bg-gray-100`}
            >
              TikTok <ExternalLink className="h-3 w-3 text-gray-400" />
            </a>
          )}
          {creatorStats?.campaign && (
            <span className={chip}>Campaign: {creatorStats.campaign}</span>
          )}
          {creatorStats?.sourceRevenue && (
            <span className={chip}>Source: {creatorStats.sourceRevenue}</span>
          )}
        </div>
        {hideNote && <div className="mt-2 text-[11px] font-medium text-gray-500">{hideNote}</div>}
      </div>

      {EVENT_TRACK_ENABLED && perf && <PerfCard perf={perf} />}

      {/* Memory */}
      <div className="border-b border-gray-200 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-gray-400" />
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-400">Memory</h3>
          </div>
          <span className="text-[10px] font-medium text-gray-400">personalize drafts</span>
        </div>
        {thread?.goal && (
          <p className="mt-1.5 text-[11px] italic text-[#0A2A6B]">Aligned with goal: “{thread.goal}”</p>
        )}
        <div className="mt-2 flex items-center gap-1.5">
          <select
            value={memoryKind}
            onChange={(e) => setMemoryKind(e.target.value as CreatorMemoryKind)}
            className="shrink-0 rounded-md border border-gray-200 bg-white px-1.5 py-1 text-[11px] font-medium text-gray-600 outline-none"
          >
            <option value="insight">insight</option>
            <option value="preference">preference</option>
            <option value="objection">objection</option>
            <option value="tone">tone</option>
            <option value="goal">goal</option>
            <option value="other">other</option>
          </select>
          <input
            value={memoryText}
            onChange={(e) => setMemoryText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void addMemoryNote()
              }
            }}
            placeholder="Add a note… e.g. prefers short messages"
            className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[12px] text-gray-700 outline-none placeholder:text-gray-400 focus:border-[#1352BF]"
          />
          <button
            type="button"
            onClick={() => void addMemoryNote()}
            disabled={memoryBusy || !memoryText.trim() || !thread?.creatorId}
            className="shrink-0 rounded-md bg-[#0A2A6B] px-2 py-1 text-[11px] font-semibold text-white transition disabled:opacity-40"
          >
            {memoryBusy ? 'Saving…' : 'Add'}
          </button>
        </div>
        {memoryList.length > 0 ? (
          <ul className="mt-2 space-y-1.5">
            {memoryList.slice(0, 8).map((m) => (
              <li key={m.id} className="flex items-start gap-1.5 text-[12px] text-gray-600">
                <span className="mt-0.5 shrink-0 rounded bg-gray-100 px-1 text-[10px] font-semibold uppercase text-gray-400">{m.kind}</span>
                <span className="min-w-0">{m.note}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-2 rounded-lg border border-dashed border-gray-200 bg-gray-50 px-3 py-3 text-center text-[11px] text-gray-400">
            No notes yet — notes here help personalize your replies to this creator.
          </div>
        )}
      </div>

      {/* Campaign (sample & paid) */}
      {(campaignName(workflows.find((w) => w.type === 'sample')?.campaignId) ||
        campaignName(workflows.find((w) => w.type === 'paid')?.campaignId)) && (
        <div className="border-b border-gray-200 p-4">
          <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-gray-400">
            <Package className="h-3 w-3" /> Campaign
          </div>
          <div className="mt-1.5 space-y-2">
            {(['sample', 'paid'] as WorkflowType[]).map((type) => {
              const wf = workflows.find((w) => w.type === type)
              const name = campaignName(wf?.campaignId)
              if (!name) return null
              const camp = wf?.campaignId ? campaigns.find((c) => c.id === wf.campaignId) : undefined
              return (
                <div key={type}>
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-gray-700">
                    <DollarSign className="h-3.5 w-3.5 text-gray-400" /> {WF_LABEL[type]} · {name}
                  </div>
                  {camp?.products.length ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {camp.products.map((p) => (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1 rounded-md bg-[#EAF1FF] px-1.5 py-0.5 text-[10px] font-medium text-[#0A2A6B]"
                        >
                          {p.name}
                          {p.price != null && <span className="text-gray-400">· ${p.price}</span>}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* AI review (contextual to this thread) */}
      {threadCands.length > 0 && (
        <div className="border-b border-gray-200 p-3">
          <div className="rounded-xl border border-[#EDE9FE] bg-[#F5F3FF] p-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#6D28D9]">
              <Sparkles className="h-3.5 w-3.5" /> AI review
            </div>
            {statusProp && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#6D28D9]">
                  Usul status: {stageLabel(statusProp.proposedStatus)}
                </span>
                <span className="text-[11px] text-gray-500">{Math.round(statusProp.confidence * 100)}%</span>
                <button
                  onClick={() => void decideProposal(statusProp.id, 'confirmed')}
                  disabled={proposalBusy != null}
                  className="inline-flex items-center gap-1 rounded-md bg-[#1352BF] px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-[#0F4299] disabled:opacity-50"
                >
                  {proposalBusy === statusProp.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                  Approve
                </button>
                <button
                  onClick={() => void decideProposal(statusProp.id, 'rejected')}
                  disabled={proposalBusy != null}
                  className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                >
                  <X className="h-3 w-3" /> Reject
                </button>
              </div>
            )}
            {reviewItems.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {reviewItems.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-[#6D28D9] ring-1 ring-inset ring-[#EDE9FE]"
                  >
                    Needs Review{c.intent ? ` — ${c.intent}` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Timeline (append-only) */}
      <div className="p-4">
        <div className="flex items-center gap-1.5">
          <History className="h-3.5 w-3.5 text-gray-400" />
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-400">Timeline</h3>
          <span className="ml-auto text-[10px] font-medium text-gray-400">append-only</span>
        </div>
        {timeline.length === 0 ? (
          <div className="mt-2 text-xs text-gray-400">Belum ada event status.</div>
        ) : (
          <ul className="mt-2.5 space-y-2.5">
            {timeline.slice(0, 8).map((e) => (
              <li key={e.id} className="relative pl-5">
                <span className={`absolute left-0 top-1.5 h-2 w-2 rounded-full ${WF_DOT[e.workflow] ?? 'bg-gray-300'}`} />
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-semibold text-gray-800">
                    {WF_LABEL[e.workflow]} → {stageLabel(e.status)}
                  </span>
                  <span className="ml-auto shrink-0 text-[10px] font-medium text-gray-400">{fmtDate(e.confirmedAt)}</span>
                </div>
                {e.evidenceQuote && (
                  <p className="mt-0.5 text-[11px] italic leading-relaxed text-gray-500">“{e.evidenceQuote}”</p>
                )}
                {e.manualReason && <p className="mt-0.5 text-[11px] text-gray-500">{e.manualReason}</p>}
                <div className="mt-0.5 flex items-center gap-1 text-[10px] text-gray-400">
                  <Check className="h-3 w-3 text-[#15803D]" />
                  <span>{e.source === 'manual' ? 'manual' : 'email evidence'} · {e.actor}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}

/* ------------------------------------------------------------------ */
/* Shell — 3 kolom                                                    */
/* ------------------------------------------------------------------ */

export function InboxThreeCol() {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<InboxCategory | null>(null)
  const [creator, setCreator] = useState<CreatorRecord | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [activeThread, setActiveThread] = useState<Thread | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  // Lifted perf map: shared by the creator list (badges) and ChatPane (AI-reply
  // personalization). Read-only overlay, data-driven.
  const [perfByHandle, setPerfByHandle] = useState<Map<string, PerfSignal>>(new Map())
  const [perfSeed, setPerfSeed] = useState<{ handle: string; subject: string; body: string; email?: string } | null>(null)
  useEffect(() => {
    if (!EVENT_TRACK_ENABLED) return
    let active = true
    void fetchPerfByHandle().then((m) => {
      if (active) setPerfByHandle(m)
    })
    return () => {
      active = false
    }
  }, [])

  const select = useCallback((id: string, threadId?: string, record?: CreatorRecord | null, category?: InboxCategory | null) => {
    setSelectedId(id)
    setPerfSeed(null)
    // Remember the filter category the selection came from so ChatPane (and its
    // AI reply) shows the same category as the list.
    setSelectedCategory(category ?? null)
    // When the selected conversation is not yet matched to a creator, the owner
    // id is synthetic ("thread:<id>"); carry the real thread id so ChatPane can
    // load that single thread directly instead of filtering by creatorId.
    setSelectedThreadId(threadId ?? null)
    setDetailsOpen(false)
    setActiveThread(null)
    if (record) {
      // Use the enriched record from the list so email/avatar are consistent
      // across the inbox, chat, and detail panes.
      setCreator(record)
    } else {
      void getOutreachService().getCreator(id).then(setCreator).catch(() => setCreator(null))
    }
  }, [])

  // Block action surfaced in the conversation header (G2). Uses the same
  // suppression store as the detail panel, so blocking here hides the creator
  // from every view consistently.
  const { suppressions: supRows, suppress: doSuppress } = useCreatorSuppressions()
  const blocked = useMemo(() => {
    if (!creator) return false
    const email = creator.email ? normalizeEmail(creator.email) : undefined
    const tik = creator.normalizedTiktok ? creator.normalizedTiktok.toLowerCase().replace(/^@/, '') : undefined
    return (supRows ?? []).some((s) => {
      if (s.restoredAt) return false
      if (email && s.normalizedEmail && s.normalizedEmail.toLowerCase() === email) return true
      if (tik && s.normalizedTiktok && s.normalizedTiktok.toLowerCase().replace(/^@/, '') === tik) return true
      return false
    })
  }, [supRows, creator])
  const handleBlock = async () => {
    if (!creator || blocked) return
    await doSuppress({
      mode: 'blocked',
      normalizedEmail: creator.email ? normalizeEmail(creator.email) : undefined,
      normalizedTiktok: creator.normalizedTiktok ? creator.normalizedTiktok.toLowerCase().replace(/^@/, '') : undefined,
    }).catch(() => {})
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1">
        {/* LEFT */}
        <div className={selectedId ? 'hidden lg:flex' : 'flex'}>
          <CreatorDataList selectedId={selectedId} onSelect={select} onPerfCompose={setPerfSeed} reloadKey={reloadKey} perfByHandle={perfByHandle} />
        </div>

        {/* MIDDLE */}
        <div className="flex min-w-0 flex-1 flex-col">
          {selectedId ? (
            <>
              <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-2 lg:hidden">
                <button
                  onClick={() => setSelectedId(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Creators
                </button>
                <button
                  onClick={() => setDetailsOpen((o) => !o)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-50"
                >
                  <Users className="h-3.5 w-3.5" /> Details
                </button>
              </div>
              <div className="flex min-h-0 flex-1">
                <ChatPane
                  creatorId={selectedId}
                  creator={creator}
                  preferredThreadId={selectedThreadId}
                  perfByHandle={perfByHandle}
                  perfSeed={perfSeed}
                  categoryOverride={selectedCategory}
                  onBlock={() => void handleBlock()}
                  blocked={blocked}
                  onThreadChange={setActiveThread}
                  onDeleted={() => {
                    setSelectedId(null)
                    setSelectedThreadId(null)
                    setActiveThread(null)
                    setReloadKey((k) => k + 1)
                  }}
                  onSent={() => {
                    setSelectedId(null)
                    setSelectedThreadId(null)
                    setActiveThread(null)
                    setReloadKey((k) => k + 1)
                  }}
                />
                {/* RIGHT (desktop) */}
                <div className="hidden lg:block">
                  <DetailPanel creatorId={selectedId} thread={activeThread} initialCreator={creator} />
                </div>
              </div>
            </>
          ) : (
            <main className="flex flex-1 items-center justify-center bg-[#F8FAFC] text-sm text-gray-400">
              Select a creator on the left to open chat &amp; details.
            </main>
          )}
        </div>
      </div>

      {/* RIGHT as mobile drawer */}
      {selectedId && detailsOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-gray-900/40" onClick={() => setDetailsOpen(false)} />
          <div className="absolute inset-y-0 right-0 w-[320px] max-w-[85vw] overflow-hidden bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-3 py-2">
              <span className="text-sm font-semibold text-gray-900">Details</span>
              <button
                onClick={() => setDetailsOpen(false)}
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
                aria-label="Close details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="h-full overflow-y-auto">
              <DetailPanel creatorId={selectedId} thread={activeThread} initialCreator={creator} />
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
