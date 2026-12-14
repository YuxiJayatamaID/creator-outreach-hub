import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowLeft, Check, FileText, Mail, Paperclip, Search, Send, Sparkles, Trash2, Users, X } from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import { resolveBulkEmail, shouldSkipBulkTarget } from '../lib/bulkTarget'
import type { CampaignContext, ClassificationCandidate, CreatorMemory, CreatorMemoryKind, CreatorRecord, Message, OutboxItem, StatusEvent, Thread, Workflow, WorkflowStage } from '../types/outreach'
import { cadenceBucketForDays } from '../lib/templateEcosystem'
import { followUpPhrase } from '../lib/outreachHelpers'
import { DEFAULT_TEMPLATE_FOLDERS, QUICK_TEMPLATES, STATUS_META, TEMPLATE_META, type EmailTemplate, type InboxCategory, type ReplyTemplateCategory } from './data'
import { TemplateEditor } from './TemplateEditor'
import { PipelineTracker } from '../components/PipelineTracker'
import { ReportModal } from './ReportModal'
import { getSupabaseClient } from '../lib/supabase'
import { toEmailHtml } from '../lib/email-html'
import type { ReplyTemplateMap, ReplyTemplate, OutboxAttachmentRef } from '../types/outreach'

type FilterKey = 'all' | InboxCategory

const CATEGORY_FROM_STATUS: Record<string, InboxCategory> = {
  interested: 'samples',
  showcase_updated: 'showcase',
  product_list_sent: 'showcase',
  product_selected: 'samples',
  sample_requested: 'samples',
  sample_approved: 'paid',
  negotiating: 'paid',
  offer_sent: 'paid',
  accepted: 'paid',
  completed: 'paid',
  declined: 'needs_reply',
}

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'needs_reply', label: 'Needs reply' },
  { key: 'follow_up', label: 'Follow-up' },
  { key: 'showcase', label: 'Showcase' },
  { key: 'samples', label: 'Samples' },
  { key: 'paid', label: 'Paid' },
]

/** Solid dot colour per category — WhatsApp-style presence dot on the avatar. */
const CAT_DOT: Record<InboxCategory, string> = {
  needs_reply: 'bg-rose-400',
  follow_up: 'bg-amber-400',
  showcase: 'bg-sky-400',
  samples: 'bg-[#1352BF]',
  deal: 'bg-emerald-400',
  paid: 'bg-teal-500',
}

/** Days without a reply before an outbound thread counts as a follow-up. */
const FOLLOWUP_AFTER_DAYS = 3

/**
 * Categories that get the universal "Quick" templates (3 Free Products +
 * Product List) in the reply composer.
 */
const QUICK_TEMPLATE_CATEGORIES: ReadonlySet<InboxCategory> = new Set([
  'needs_reply',
  'follow_up',
  'showcase',
  'samples',
])

type CreatorStats = {
  found?: boolean
  email?: string | null
  tiktokLink?: string | null
  followers?: number | null
  revenue?: number | null
  itemSold?: number | null
  sourceRevenue?: string | null
  campaign?: string | null
  recordDate?: string | null
}

function displayName(email: string | undefined, id: string): string {
  if (email) {
    const local = email.split('@')[0].replace(/[._\d]+/g, ' ').trim()
    if (local) return local.replace(/\b\w/g, (c) => c.toUpperCase())
  }
  return `#${id}`
}

/**
 * Render a template string against a context dict.
 * - `{key}` → literal substitution (empty when the value is missing).
 * - `{{key}}...{{/key}}` → optional block; if the value is missing the whole
 *   block (including its sentences) is dropped, so no broken half-sentences
 *   ever appear. Blocks are processed before scalar placeholders.
 */
function renderTemplate(tpl: string, ctx: Record<string, string>): string {
  let out = tpl.replace(/\{\{(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_m, key, inner) =>
    ctx[key] ? inner : '',
  )
  for (const k of Object.keys(ctx)) {
    out = out.split(`{${k}}`).join(ctx[k])
  }
  // Collapse runs of blank lines left behind by empty optional blocks so we
  // never render awkward double/triple gaps between paragraphs.
  out = out.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '')
  return out
}

/**
 * Default "Personalized" bulk-reply template. A value proposition focused on
 * helping creators grow content, increase GMV, and build a personalized TikTok
 * strategy. Words/sentences may be rephrased; the intent is what matters.
 */
const DEFAULT_BULK_TEMPLATE = {
  name: 'Personalized',
  subject: 'Re: {campaign}',
  attachments: [] as OutboxAttachmentRef[],
  body: [
    '{{last_msg_block}}Hey {name}, it\'s been {days_phrase} since you said "{last_message}". Just wanted to make sure everything\'s okay on your end.{{/last_msg_block}}',
    '{{no_last_msg_block}}Hey {name}, it\'s been {days_phrase} since we last spoke. Just wanted to make sure everything\'s okay on your end.{{/no_last_msg_block}}',
    '',
    '{{goal}}I remember we set a goal here: {goal}. I\'d love to help you hit it.{{/goal}}',
    '{{followers}}And with {followers} followers, I think you could absolutely crush this campaign.{{/followers}}',
    '',
    'btw {name}, I have had several creators hit $15K/week working with me on {campaign},',
    'and I would love to help you do the same, {name}, to grow your content, increase',
    'your GMV, and build a personalized TikTok strategy.',
    '',
    "Here's what I offer if you're interested in joining our campaign",
    '(live/videos too):',
    '- Higher commission up to 34%',
    '- Free PR packages from top brands',
    '- Flash sale vouchers',
    '- Ad boosts',
    '- Paid collabs for top performers',
    '',
    'Just let me know when you are interested!',
    '',
    'Best,',
    'Alex',
  ].join('\n'),
}

/** Resolve {campaign} to a thread's real subject (strip reply prefixes). */
function threadCampaign(subject: string | null | undefined): string {
  const s = (subject || '').replace(/^(re|fw|fwd)\s*:\s*/i, '').trim()
  return s || 'Creator Outreach'
}

function snippetOf(body: string | undefined): string {
  const text = (body || '').replace(/\s+/g, ' ').trim()
  // No quotable latest message → fall back to a natural bridging phrase instead
  // of exposing a machine-readable placeholder like "(no body)".
  return text.length > 80 ? `${text.slice(0, 80)}…` : text || 'since we last spoke'
}

function relTime(iso: string | undefined): string {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const diff = Math.max(0, Date.now() - then)
  const mins = Math.round(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days}d`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

function awaitingDays(m?: Message): number {
  if (!m) return 0
  const t = new Date(m.receivedAt || m.sentAt).getTime()
  if (Number.isNaN(t)) return 0
  return Math.max(0, Math.round((Date.now() - t) / 86_400_000))
}

export function InboxPage() {
  const [threads, setThreads] = useState<Thread[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [candidates, setCandidates] = useState<ClassificationCandidate[]>([])
  const [creators, setCreators] = useState<CreatorRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [campaigns, setCampaigns] = useState<CampaignContext[]>([])
  const [campaignFilter, setCampaignFilter] = useState<string>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const [draftBody, setDraftBody] = useState('')
  const [draftSubject, setDraftSubject] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [tplOpen, setTplOpen] = useState(false)
  const [templates, setTemplates] = useState<ReplyTemplateMap>({})
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [statusEvents, setStatusEvents] = useState<StatusEvent[]>([])
  const [outbox, setOutbox] = useState<OutboxItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [creatorStats, setCreatorStats] = useState<CreatorStats | null>(null)
  const [draftAttachment, setDraftAttachment] = useState<{ name: string; mime: string; url?: string | null; dataUrl?: string | null } | null>(null)
  const [draftAttachments, setDraftAttachments] = useState<OutboxAttachmentRef[]>([])
  const [attachmentBusy, setAttachmentBusy] = useState(false)
  const [dragThreadId, setDragThreadId] = useState<string | null>(null)
  const [dropCat, setDropCat] = useState<InboxCategory | null>(null)
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set())
  const [bulkTpl, setBulkTpl] = useState('')
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkStaggerMin, setBulkStaggerMin] = useState(5)
  const toggleBulk = (id: string) => {
    setBulkSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const attachInputRef = useRef<HTMLInputElement | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)

  // Personalization: explicit thread goal + confirmed creator-memory notes.
  const [goalDraft, setGoalDraft] = useState('')
  const [memoryList, setMemoryList] = useState<CreatorMemory[]>([])
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [memoryText, setMemoryText] = useState('')
  const [memoryKind, setMemoryKind] = useState<CreatorMemoryKind>('insight')
  const [goalBusy, setGoalBusy] = useState(false)
  const [memoryBusy, setMemoryBusy] = useState(false)
  // Collapsed by default so the conversation stays visible. The composer and
  // template picker keep their own space; this panel opens on demand.
  const [contextOpen, setContextOpen] = useState(false)

  const reload = async (silent = false) => {
    const service = getOutreachService()
    if (!silent) setLoading(true)
    setLoadError(null)
    try {
      const [ts, ms, cs, cr, tpl, wf, se, cg, ob] = await Promise.all([
        service.listThreads({}),
        service.listMessages({}),
        service.listCandidates({ decision: 'pending' }),
        service.resolveCreators({ limit: 1000 }),
        service.getReplyTemplates(),
        service.listWorkflows(),
        service.listStatusEvents({}),
        service.listCampaigns(),
        service.listOutbox(),
      ])
      setThreads(ts)
      setMessages(ms)
      setCandidates(cs)
      setCreators(cr)
      setTemplates(tpl)
      setWorkflows(wf)
      setStatusEvents(se)
      setCampaigns(cg)
      setOutbox(ob)
    } catch (e) {
      // Surface the failure instead of showing a misleading empty inbox.
      setLoadError(e instanceof Error ? e.message : 'Could not load conversations.')
    } finally {
      if (!silent) setLoading(false)
    }
  }

  /** Drag-and-drop: move a thread into another Inbox category (corrects AI misclassification). */
  const moveThreadToCategory = async (threadId: string, cat: InboxCategory) => {
    setBusy('move')
    setNote(null)
    try {
      await getOutreachService().setThreadManualCategory(threadId, cat)
      // Durable paid marker: when a conversation enters the Paid category, record
      // a paid status event (append-only) so every future report auto-excludes it
      // even if the manual category is later reset / the thread is archived.
      if (cat === 'paid' || cat === 'deal') {
        const svc = getOutreachService()
        const th = threads.find((t) => t.id === threadId)
        await svc.recordStatusEvent({
          creatorId: th?.creatorId ?? undefined,
          threadId,
          workflowId: '',
          workflow: 'paid',
          status: 'negotiating',
          actor: 'user',
          source: 'manual',
          manualReason: 'Moved to Paid category',
        })
      }
      await reload(true)
      setNote(`Moved to ${STATUS_META[cat].label}.`)
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not move the conversation.')
    } finally {
      setBusy(null)
      setDragThreadId(null)
      setDropCat(null)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const creatorById = useMemo(() => {
    const m = new Map<string, CreatorRecord>()
    for (const c of creators) m.set(c.id, c)
    return m
  }, [creators])

  const messagesByThread = useMemo(() => {
    const m = new Map<string, Message[]>()
    for (const msg of messages) {
      const arr = m.get(msg.threadId) ?? []
      arr.push(msg)
      m.set(msg.threadId, arr)
    }
    for (const arr of m.values()) arr.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
    return m
  }, [messages])

  const candidatesByMessage = useMemo(() => {
    const m = new Map<string, ClassificationCandidate[]>()
    for (const c of candidates) {
      const list = m.get(c.messageId) ?? []
      list.push(c)
      m.set(c.messageId, list)
    }
    return m
  }, [candidates])

  const categoryOf = (tid: string): InboxCategory => {
    // A manual drag-and-drop override wins over the AI-derived category.
    const thread = threads.find((t) => t.id === tid)
    const mc = thread?.manualCategory
    if (mc) {
      if (mc === 'deal') return 'paid'
      if (mc === 'needs_reply' || mc === 'follow_up' || mc === 'showcase' || mc === 'samples' || mc === 'paid') {
        return mc
      }
    }
    const msgs = messagesByThread.get(tid) ?? []
    for (const msg of msgs) {
      const c = candidatesByMessage.get(msg.id)
      if (c && c.length) {
        const top = [...c].sort((a, b) => b.confidence - a.confidence)[0]
        const cat = CATEGORY_FROM_STATUS[top.proposedStatus ?? ''] ?? 'needs_reply'
        if (cat !== 'needs_reply') return cat
      }
    }
    const lastMsg = msgs[msgs.length - 1]
    // Last message is on our side → we're waiting on them. If it's been a few
    // days with no reply, surface it as a follow-up.
    if (!lastMsg || lastMsg.direction === 'inbound') return 'needs_reply'
    const sentAt = new Date(lastMsg.receivedAt || lastMsg.sentAt).getTime()
    const idleDays = (Date.now() - (Number.isNaN(sentAt) ? Date.now() : sentAt)) / 86_400_000
    return idleDays >= FOLLOWUP_AFTER_DAYS ? 'follow_up' : 'needs_reply'
  }

  const activeThreads = useMemo(() => threads.filter((t) => !t.archivedAt), [threads])

  /**
   * Thread ids already re-engaged by a follow-up blast: an active outbox draft
   * (draft/approved/sending) OR a recent `sent` item (within the blast window).
   * Old sent items don't count, so deliberately-excluded threads with past mail
   * still appear in Follow-ups.
   */
  /**
   * Thread ids that have ever been engaged through the outbox (draft, approved,
   * sending or sent) — i.e. already handled / re-engaged.
   */
  const engagedThreads = useMemo(() => {
    const set = new Set<string>()
    for (const it of outbox) {
      if (!it.threadId) continue
      if (it.status === 'draft' || it.status === 'approved' || it.status === 'sending' || it.status === 'sent') {
        set.add(it.threadId)
      }
    }
    return set
  }, [outbox])

  /**
   * Thread ids whose inbound mail carries a reply-to outlook id (AAMkAD…). A
   * follow-up can only be sent through the outbound flow when this id exists, so
   * threads without it are not actionable follow-ups and are dropped from the
   * Follow-ups category/count.
   */
  const sendableThreads = useMemo(() => {
    const set = new Set<string>()
    for (const m of messages) {
      if (m.direction !== 'inbound' || !m.threadId) continue
      if (m.outlookEntryId || m.outlookMessageId) set.add(m.threadId)
    }
    return set
  }, [messages])

  /**
   * Thread ids deliberately held back from blasts — they always stay visible as
   * follow-ups.
   */
  const protectedThreads = useMemo(() => {
    const set = new Set<string>()
    for (const m of messages) {
      if (m.direction !== 'inbound' || !m.threadId) continue
      const from = (m.fromAddress || '').toLowerCase()
      if (from === 'creator.example.011@example.com' || from === 'creator.example.012@example.com') set.add(m.threadId) 
    }
    return set
  }, [messages])

  const filteredThreads = useMemo(() => {
    const ql = q.trim().toLowerCase()
    // The Follow-ups category includes archived threads (they still need
    // re-engagement). Other categories only show active threads.
    let out = filter === 'follow_up' ? threads : activeThreads
    if (ql) {
      out = out.filter((t) => {
        if (t.subject.toLowerCase().includes(ql)) return true
        return (messagesByThread.get(t.id) ?? []).some((m) =>
          m.body.toLowerCase().includes(ql) || (m.fromAddress ?? '').toLowerCase().includes(ql),
        )
      })
    }
    if (filter !== 'all') out = out.filter((t) => categoryOf(t.id) === filter)
    // Follow-ups that were already engaged (outbox) or can't be followed up (no
    // reply-to outlook id) are dropped — unless deliberately held back.
    if (filter === 'follow_up') out = out.filter((t) => protectedThreads.has(t.id) || (!engagedThreads.has(t.id) && sendableThreads.has(t.id)))
    if (campaignFilter !== 'all') out = out.filter((t) => t.campaignId === campaignFilter)
    out = [...out].sort((a, b) => {
      const la = messagesByThread.get(a.id)?.[messagesByThread.get(a.id)!.length - 1]?.receivedAt ?? a.updatedAt ?? ''
      const lb = messagesByThread.get(b.id)?.[messagesByThread.get(b.id)!.length - 1]?.receivedAt ?? b.updatedAt ?? ''
      return lb.localeCompare(la)
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threads, q, filter, campaignFilter, messagesByThread, candidates, activeThreads, engagedThreads, sendableThreads, protectedThreads])

  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = {
      all: activeThreads.length,
      needs_reply: 0,
      follow_up: 0,
      showcase: 0,
      samples: 0,
      deal: 0,
      paid: 0,
    }
    for (const t of activeThreads) c[categoryOf(t.id)]++
    // Count archived follow-ups too, so the Follow-ups pill matches what the
    // list actually shows (archived + active threads needing re-engagement).
    for (const t of threads) {
      if (t.archivedAt && categoryOf(t.id) === 'follow_up') c.follow_up++
    }
    // Threads already engaged (outbox) or that can't be followed up (no
    // reply-to outlook id) are not open follow-ups — subtract them so blasting
    // actually drops the count. Deliberately-held-back threads are kept.
    for (const t of threads) {
      if (categoryOf(t.id) !== 'follow_up') continue
      if (protectedThreads.has(t.id)) continue
      if (engagedThreads.has(t.id) || !sendableThreads.has(t.id)) c.follow_up--
    }
    return c
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threads, activeThreads, candidates, engagedThreads, sendableThreads, protectedThreads])

  const CAT_ORDER: InboxCategory[] = ['needs_reply', 'follow_up', 'showcase', 'samples', 'paid']
  const groups = useMemo(() => {
    const g = new Map<InboxCategory, Thread[]>()
    for (const cat of CAT_ORDER) g.set(cat, [])
    for (const t of filteredThreads) {
      const cat = categoryOf(t.id)
      g.get(cat)?.push(t)
    }
    return g
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredThreads, candidates])

  const selectedThread = threads.find((t) => t.id === selectedId) ?? null
  const selectedMessages = selectedThread ? messagesByThread.get(selectedThread.id) ?? [] : []
  const selectedCategory = selectedThread ? categoryOf(selectedThread.id) : 'needs_reply'
  const selectedCreator = selectedThread?.creatorId ? creatorById.get(selectedThread.creatorId) : undefined
  const contactEmail = selectedCreator?.email ?? selectedMessages.find((m) => m.direction === 'inbound')?.fromAddress ?? ''
  const replyToOutlookId = useMemo(() => {
    for (const m of [...selectedMessages].reverse()) {
      if (m.direction !== 'inbound') continue
      const id = m.outlookEntryId ?? m.outlookMessageId
      if (id) return id
    }
    return undefined
  }, [selectedMessages])

  // Per-creator tracker data. Many imported threads have no matched creator yet
  // (creator_id is null), so the tracker also reads thread-scoped events —
  // otherwise the Sample dropdown silently stays "Not started" forever.
  const creatorId = selectedThread?.creatorId ?? undefined
  const creatorWorkflows = useMemo(() => (creatorId ? workflows.filter((w) => w.creatorId === creatorId) : []), [workflows, creatorId])
  const creatorStatusEvents = useMemo(() => {
    const list = statusEvents.filter(
      (e) =>
        (creatorId != null && e.creatorId === creatorId) ||
        (selectedId != null && e.threadId === selectedId),
    )
    return [...list].sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))
  }, [statusEvents, creatorId, selectedId])
  const creatorSuggestions = useMemo(() => {
    if (!creatorId) return []
    const creatorMessageIds = new Set(messages.filter((m) => m.creatorId === creatorId).map((m) => m.id))
    return candidates.filter((c) => c.decision === 'pending' && c.proposedStatus && creatorMessageIds.has(c.messageId))
  }, [candidates, messages, creatorId])

  const advanceTracker = async (args: { status: WorkflowStage; workflowId?: string; priorStatus?: WorkflowStage }) => {
    // Work even when the thread has no matched creator: the event is scoped to
    // the thread and the repository ensures a workflow row exists. Returning
    // early here was why the Sample dropdown did nothing on unmatched threads.
    if (!creatorId && !selectedId) return
    setBusy('track')
    setNote(null)
    try {
      const service = getOutreachService()
      const wf = args.workflowId ?? creatorWorkflows.find((w) => w.type === 'sample')?.id
      await service.recordStatusEvent({
        creatorId: creatorId ?? undefined,
        threadId: selectedId ?? '',
        workflowId: wf ?? '',
        workflow: 'sample',
        status: args.status,
        actor: 'user',
        source: 'manual',
        manualReason: `Moved to ${args.status}`,
        priorStatus: args.priorStatus,
      })
      await reload()
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not move stage.')
    } finally {
      setBusy(null)
    }
  }

  const confirmSuggestion = async (candidateId: string) => {
    setBusy(`c-${candidateId}`)
    setNote(null)
    try {
      await getOutreachService().decideCandidate(candidateId, 'confirmed')
      setNote('AI suggestion confirmed. Stage updated.')
      await reload()
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Action failed.')
    } finally {
      setBusy(null)
    }
  }

  // Load external Creator Data Finder stats (followers/revenue/TikTok) by email.
  useEffect(() => {
    let cancelled = false
    setCreatorStats(null)
    if (!selectedId || !contactEmail || !import.meta.env.VITE_SUPABASE_URL) return
    void (async () => {
      try {
        const client = getSupabaseClient()
        const { data } = await client.functions.invoke('creator-info', { body: { email: contactEmail } })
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
  }, [selectedId, contactEmail])
  const messagesRef = useRef<HTMLDivElement | null>(null)

  // Pin the thread to the newest message. Re-run after layout so a freshly
  // rendered bubble cannot leave the scroll position at the top.
  useLayoutEffect(() => {
    const el = messagesRef.current
    if (!el) return
    let raf2 = 0
    const toBottom = () => {
      el.scrollTop = el.scrollHeight
    }
    toBottom()
    const raf1 = requestAnimationFrame(() => {
      toBottom()
      raf2 = requestAnimationFrame(toBottom)
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [selectedId, selectedMessages.length])

  useEffect(() => {
    if (selectedId) bodyRef.current?.focus({ preventScroll: true })
  }, [selectedId])

  // Load the selected thread's goal + creator memory whenever the thread
  // changes. Both are personalization inputs the AI reads when drafting.
  useEffect(() => {
    const t = selectedThread
    setGoalDraft(t?.goal ?? '')
    setMemoryOpen(false)
    setMemoryText('')
    if (!t?.creatorId) {
      setMemoryList([])
      return
    }
    let stale = false
    getOutreachService()
      .listCreatorMemory(t.creatorId)
      .then((rows) => {
        if (!stale) setMemoryList(rows)
      })
      .catch(() => {
        if (!stale) setMemoryList([])
      })
    return () => {
      stale = true
    }
  }, [selectedId, selectedThread?.creatorId, selectedThread?.goal])

  // Grow the reply box up to a strict cap, then scroll inside it. Capping the
  // height keeps the composer from swallowing the conversation (which made the
  // message content get covered and long drafts appear invisible on small
  // screens — the text scrolled out of view inside an oversized box).
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const next = Math.min(el.scrollHeight, 176)
    if (Math.abs(parseFloat(el.style.height || '0') - next) > 2) {
      el.style.height = 'auto'
      el.style.height = `${next}px`
    }
  }, [draftBody, selectedId, selectedThread])

  const tmplOf = (cat: ReplyTemplateCategory): EmailTemplate => {
    // Follow-ups default to the personalized value-prop template (different
    // context than a cold reply — each business context has its own copy).
    if (cat === 'follow_up') {
      return { subject: DEFAULT_BULK_TEMPLATE.subject, body: DEFAULT_BULK_TEMPLATE.body }
    }
    const list = templates[cat] ?? DEFAULT_TEMPLATE_FOLDERS[cat]
    const t = list?.[0]
    return { subject: t?.subject ?? '', body: t?.body ?? '' }
  }

  const tplListFor = (cat: ReplyTemplateCategory): ReplyTemplate[] => templates[cat] ?? DEFAULT_TEMPLATE_FOLDERS[cat] ?? []

  /**
   * Quick templates resolved against live saved data so they carry whatever
   * attachments the user has uploaded (e.g. "Step by Step Request Sample.png").
   * Falls back to the static seed if nothing is saved yet.
   */
  const quickTemplates = useMemo(() => {
    const allLive = Object.values(templates).flat()
    return QUICK_TEMPLATES.map((qt) => {
      const live = allLive.find((t) => t.name === qt.name)
      return live ?? qt
    })
  }, [templates])

  const openThread = (tid: string) => {
    setSelectedId(tid)
    document.querySelector('main')?.scrollTo({ top: 0 })
    setDraftAttachment(null)
    const t = threads.find((x) => x.id === tid)
    if (t) {
      const msgs = messagesByThread.get(t.id) ?? []
      const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound')
      const cat = categoryOf(t.id)
      const tmpl = tmplOf(cat)
      const creator = t.creatorId ? creatorById.get(t.creatorId) : undefined
      // Prefer the creator record's real identity, then the inbound sender, then
      // the contact email — so a known creator is never greeted as "there".
      const rawName = displayName(creator?.email ?? inbound?.fromAddress ?? contactEmail, t.id)
      const name = /^#\d+$/.test(rawName) || !rawName ? 'there' : rawName
      const campaign = threadCampaign(t.subject)
      const ctx = {
        name,
        campaign,
        last_message: snippetOf(inbound?.body),
        // "Since we last spoke" = time since the thread's last activity of any
        // kind. AwaitingDays(inbound) only ever looked at the latest INBOUND
        // message, silently reporting "0 days" whenever the last message was
        // outgoing. The thread's lastMessageAt is the authoritative timestamp.
        // followUpPhrase renders real gaps as "3 days", unknown/zero as "a while".
        days_phrase: followUpPhrase(t.lastMessageAt ?? inbound?.receivedAt),
        goal: t.goal || '',
        followers: creator?.followers ? creator.followers.toLocaleString() : '',
      }
      setDraftSubject(`Re: ${t.subject}`)
      setDraftBody(renderTemplate(tmpl.body, ctx))
      setDraftAttachments([])
    }
  }

  async function decide(candidateId: string, decision: 'confirmed' | 'rejected') {
    setBusy(`c-${candidateId}`)
    setNote(null)
    try {
      await getOutreachService().decideCandidate(candidateId, decision)
      if (decision === 'confirmed') {
        const cand = candidates.find((c) => c.id === candidateId)
        const msgId = cand?.messageId
        const tid = msgId ? messages.find((m) => m.id === msgId)?.threadId : undefined
        if (tid) {
          await getOutreachService().setThreadArchived(tid, true)
          if (selectedId === tid) {
            setSelectedId(null)
            setDraftBody('')
            setDraftSubject('')
          }
        }
        setNote('Proposal approved. Conversation moved to Archive.')
      } else {
        setNote('Proposal rejected.')
      }
      await reload()
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Action failed.')
    } finally {
      setBusy(null)
    }
  }

  async function attachImage(file: File) {
    setNote(null)
    if (!file.type.startsWith('image/')) {
      setNote('Only image files can be attached.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setNote('Image is too large. Maximum 5 MB.')
      return
    }
    setAttachmentBusy(true)
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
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
        if (!uid) throw new Error('Sign in again to attach an image.')
        const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
        const path = `${uid}/outbox/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
        const { error } = await client.storage
          .from('outreach-attachments')
          .upload(path, file, { contentType: file.type, upsert: false })
        if (error) throw error
        url = client.storage.from('outreach-attachments').getPublicUrl(path).data.publicUrl
      }

      setDraftAttachment({ name: file.name, mime: file.type || 'image/png', url, dataUrl })
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not attach the image.')
    } finally {
      setAttachmentBusy(false)
    }
  }

  async function sendReply() {
    if (!selectedThread || !draftBody.trim() || !draftSubject.trim()) return
    setBusy('send')
    setNote(null)
    try {
      await getOutreachService().createOutboxDraft({
        toAddress: contactEmail,
        subject: draftSubject.trim(),
        body: toEmailHtml(draftBody),
        threadId: selectedThread.id,
        creatorId: selectedThread.creatorId ?? undefined,
        replyToOutlookId: replyToOutlookId ?? undefined,
        status: 'approved',
        attachment: draftAttachment ?? undefined,
        attachments: [
          ...draftAttachments,
          ...(draftAttachment ? [{ name: draftAttachment.name, mime: draftAttachment.mime, url: draftAttachment.url ?? '' }] : []),
        ],
      })
      await getOutreachService().setThreadArchived(selectedThread.id, true)
      await reload()
      setSelectedId(null)
      setDraftBody('')
      setDraftSubject('')
      setDraftAttachment(null)
      setDraftAttachments([])
      setNote('Reply queued. Sent in-thread automatically. Conversation moved to Archive.')
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Send failed.')
    } finally {
      setBusy(null)
    }
  }

  async function deleteThread() {
    if (!selectedThread) return
    setBusy('delete')
    setNote(null)
    try {
      await getOutreachService().deleteThread(selectedThread.id)
      setNote('Conversation deleted.')
      setConfirmDelete(false)
      setSelectedId(null)
      setDraftBody('')
      setDraftSubject('')
      await reload()
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Delete failed.')
    } finally {
      setBusy(null)
    }
  }

  const applyTemplateDef = (tmpl: Omit<ReplyTemplate, 'category'>) => {
    const t = selectedThread
    if (!t || !tmpl) return
    const inbound = [...selectedMessages].reverse().find((m) => m.direction === 'inbound')
    const rawName = displayName(inbound?.fromAddress ?? contactEmail, t.id)
    const name = /^#\d+$/.test(rawName) || !rawName ? 'there' : rawName
    // {campaign} resolves to the thread's real subject so template-filled
    // subjects reflect the actual campaign instead of the generic "Creator Outreach".
    const campaign = threadCampaign(t.subject)
    // {last_message} injects a short snippet of the creator's most recent
    // message so the reply reads as a genuine response, not a canned template.
    const lastMessage = snippetOf(inbound?.body)
    const hasBody = !!((inbound?.body || '').trim())
    const creator = t?.creatorId ? creatorById.get(t.creatorId) : undefined
    const goal = t?.goal || ''
    const followers = creator?.followers ? creator.followers.toLocaleString() : ''
    const ctx = {
      name,
      campaign,
      last_message: lastMessage,
      last_msg_block: hasBody ? '1' : '',
      no_last_msg_block: hasBody ? '' : '1',
      days_phrase: followUpPhrase(t?.lastMessageAt ?? inbound?.receivedAt),
      goal,
      followers,
    }
    setDraftSubject(renderTemplate(tmpl.subject, ctx))
    setDraftBody(renderTemplate(tmpl.body, ctx))
    setDraftAttachments((tmpl.attachments ?? []).map((a) => ({ name: a.name, mime: a.mime, url: a.url })))
    setTplOpen(false)
  }

  const applyTemplate = (cat: ReplyTemplateCategory, idx = 0) => {
    const t = selectedThread
    if (!t) return
    const list = tplListFor(cat)
    const tmpl = list[idx] ?? list[0]
    if (!tmpl) return
    applyTemplateDef(tmpl)
  }

  /** Fill a template for an arbitrary thread (used by bulk reply). */
  const fillTemplateForThread = (tmpl: Omit<ReplyTemplate, 'category'>, tid: string) => {
    const t = threads.find((x) => x.id === tid)
    const msgs = messagesByThread.get(tid) ?? []
    const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound')
    const creator = t?.creatorId ? creatorById.get(t.creatorId) : undefined
    // Prefer the creator record's real identity, then the inbound sender, then
    // the subject — so a known creator is never greeted as "there".
    const rawName = displayName(creator?.email ?? inbound?.fromAddress ?? t?.subject ?? '', tid)
    // Follow-up reply: use just the first name (e.g. "Emilys Full Cart" →
    // "Emilys"). Falls back to "there" when nothing usable is available.
    const firstName = rawName.split(/\s+/)[0] ?? ''
    const name = /^#\d+$/.test(firstName) || !firstName ? 'there' : firstName
    const campaign = t ? threadCampaign(t.subject) : ''
    const lastMessage = snippetOf(inbound?.body)
    const hasBody = !!((inbound?.body || '').trim())
    // Follow-up-aware context so each bulk reply reads personal, not canned.
    const goal = t?.goal || ''
    const followers = creator?.followers ? creator.followers.toLocaleString() : ''
    const ctx = {
      name,
      campaign,
      last_message: lastMessage,
      last_msg_block: hasBody ? '1' : '',
      no_last_msg_block: hasBody ? '' : '1',
      days_phrase: followUpPhrase(t?.lastMessageAt ?? inbound?.receivedAt),
      goal,
      followers,
    }
    return { subject: renderTemplate(tmpl.subject, ctx), body: renderTemplate(tmpl.body, ctx) }
  }

  /**
   * Resolve the template for a thread in "Personalized" bulk-reply mode.
   * Follow-up / needs-review threads auto-pick the cadence bucket (3/7/10+)
   * from the ecosystem that matches the thread's actual idle days, so the
   * message escalates the longer a creator has gone quiet. Other threads get
   * the value-prop default.
   */
  const bulkTemplateForThread = (
    t: Thread,
    inbound: Message | null | undefined,
    _msgs: Message[],
  ): Omit<ReplyTemplate, 'category'> => {
    const cat = categoryOf(t.id)
    const followUp = cat === 'follow_up' || cat === 'needs_reply'
    if (followUp) {
      const days = awaitingDays(inbound ?? undefined)
      const { key } = cadenceBucketForDays(days)
      const tmpl = templates[key]?.[0]
      if (tmpl) return tmpl
    }
    return DEFAULT_BULK_TEMPLATE
  }

  const sendBulkReplies = async () => {
    if (bulkSelected.size === 0) return
    // If no specific template is chosen, use "Personalized" mode: each thread
    // auto-gets the template for its own category, filled with that creator's
    // context (name, campaign, last message, idle days, goal, followers). For
    // follow-up threads, the ecosystem auto-picks the cadence bucket (3/7/10+)
    // that matches the thread's actual idle days.
    const chosen = quickTemplates.find((x) => x.name === bulkTpl) ?? QUICK_TEMPLATES.find((x) => x.name === bulkTpl)
    setBusy('bulk')
    setNote(null)
    let sent = 0
    let skipped = 0
    // Stagger sends by N minutes so we don't blast every recipient at once
    // (outbox autoheal respects scheduled_at and sends when it's due).
    const staggerMs = Math.max(0, (bulkStaggerMin || 0)) * 60_000
    const base = Date.now()
    let i = 0
    try {
      for (const tid of bulkSelected) {
        const t = threads.find((x) => x.id === tid)
        if (!t) continue
        const msgs = messagesByThread.get(tid) ?? []
        const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound')
        const email = resolveBulkEmail(inbound)
        // The outbound flow's Condition_1 gates on reply_to_outlook_id starting
        // with "AAMkAD". We must supply it (from the inbound message) or the
        // flow throws on startsWith(null) and the reply never sends.
        const replyToOutlookId = inbound?.outlookEntryId ?? inbound?.outlookMessageId ?? undefined
        // Personalized mode (no template picked) → auto-pick a follow-up cadence
        // bucket from the ecosystem when this thread is a follow-up; otherwise
        // fall back to the value-prop default template.
        const tmpl = chosen ?? bulkTemplateForThread(t, inbound, msgs)
        const { subject, body } = fillTemplateForThread(tmpl, tid)
        if (shouldSkipBulkTarget(email, { subject, body })) {
          skipped++
          continue
        }
        const scheduledAt = staggerMs > 0 ? new Date(base + i * staggerMs).toISOString() : undefined
        await getOutreachService().createOutboxDraft({
          toAddress: email,
          subject: subject.trim(),
          body: toEmailHtml(body),
          threadId: tid,
          creatorId: t.creatorId ?? undefined,
          replyToOutlookId,
          status: 'approved',
          scheduledAt,
        })
        await getOutreachService().setThreadArchived(tid, true)
        sent++
        i++
      }
      await reload(true)
      setBulkSelected(new Set())
      setBulkTpl('')
      setBulkOpen(false)
      const skippedNote = skipped > 0 ? ` (${skipped} skipped - unmatched/no contact)` : ''
      setNote(`Bulk reply queued for ${sent} conversation${sent === 1 ? '' : 's'}${skippedNote}.`)
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Bulk send failed.')
    } finally {
      setBusy(null)
    }
  }

  /**
   * Local-only fallback for the dummy/demo build (no Supabase configured).
   * Mirrors what the `reply-draft` edge function would produce so the flow can
   * be demoed offline. Never runs in production (Supabase is always configured).
   */
  // Maps a thread's category to the reply-draft scenario so the AI's system
  // prompt matches the situation (paid vs samples vs follow-up vs ...).
  const CATEGORY_TO_SCENARIO: Record<InboxCategory, string> = {
    needs_reply: 'general',
    follow_up: 'follow_up',
    showcase: 'showcase_collab',
    samples: 'sample_request',
    deal: 'deal_confirmation',
    paid: 'paid_showcase',
  }

  function localDraft(messages: { direction: string; body: string }[], scenario: string): { subject: string | null; body: string } {
    const lastInbound = [...messages].reverse().find((m) => m.direction === 'inbound')
    const latest = (lastInbound?.body ?? '').toLowerCase()
    if (scenario === 'sample_request') {
      return {
        subject: 'Re: Sample Request',
        body: 'Thanks for your interest in our samples! Could you confirm your full name and shipping address so we can arrange delivery? Once confirmed, I\'ll send the tracking details as soon as they ship.',
      }
    }
    if (scenario === 'follow_up') {
      return {
        subject: 'Following up',
        body: 'Just checking in on my last message — still keen to move forward? Happy to share the details whenever you\'re ready.',
      }
    }
    const doneSignal = /done|\badded\b|add it|added the products|showcase link|screenshot|i'?ve (added|got)|just added/.test(latest)
    if (doneSignal) {
      return {
        subject: 'Re: Showcase Confirmation',
        body:
          'Thanks so much for confirming — great to hear you\'ve added the products to your TikTok Showcase.\n\n' +
          'Could you share your Showcase link or a quick screenshot so I can verify everything looks right? Once confirmed, I\'ll send over the next steps for the paid collaboration.\n\n' +
          'Looking forward to working together!',
      }
    }
    return {
      subject: 'Re: Paid Collaboration Opportunity',
      body:
        'Thanks for getting back to me! I\'m glad you\'re interested.\n\n' +
        'To get the paid collaboration started, could you add the products I mentioned to your TikTok Showcase? ' +
        'Once that\'s done, I\'ll send over the rates and the next steps for you.\n\n' +
        'Appreciate it — Alex',
    }
  }

  /** Persist the thread's explicit goal (human-set; AI drafts toward it). */
  async function saveGoal() {
    if (!selectedThread) return
    const next = goalDraft.trim() || null
    if ((selectedThread.goal ?? null) === next) return
    setGoalBusy(true)
    try {
      await getOutreachService().setThreadGoal(selectedThread.id, next)
      setThreads((prev) => prev.map((t) => (t.id === selectedThread.id ? { ...t, goal: next } : t)))
      setNote(next ? 'Goal saved — AI drafts will aim for it.' : 'Goal cleared.')
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not save the goal.')
    } finally {
      setGoalBusy(false)
    }
  }

  /** Add a confirmed creator-memory note (observation, never campaign terms). */
  async function addMemoryNote() {
    const t = selectedThread
    const noteText = memoryText.trim()
    if (!t?.creatorId || !noteText) return
    setMemoryBusy(true)
    try {
      const added = await getOutreachService().addCreatorMemory({
        creatorId: t.creatorId,
        threadId: t.id,
        kind: memoryKind,
        note: noteText,
        source: 'manual',
      })
      setMemoryList((prev) => [added, ...prev])
      setMemoryText('')
      setNote('Note saved — the AI will use it on the next draft.')
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not save the note.')
    } finally {
      setMemoryBusy(false)
    }
  }

  async function suggestReply() {
    if (!selectedThread || selectedMessages.length === 0 || busy) return
    setBusy('ai')
    setNote(null)
    try {
      const msgs = selectedMessages.slice(-6).map((m) => ({
        direction: m.direction,
        subject: m.subject ?? '',
        body: m.body ?? '',
      }))
      if (import.meta.env.VITE_SUPABASE_URL) {
        const client = getSupabaseClient()
        // Pull a few of Alex's past replies in similar situations so the draft
        // sounds like him. Scoring: same category + keyword overlap with the
        // thread subject and current message.
        const history = await getOutreachService().listReplyHistory(300)
        const ctxText = `${selectedThread.subject ?? ''} ${msgs.map((m) => `${m.subject} ${m.body}`).join(' ')}`.toLowerCase()
        const ctxWords = new Set(ctxText.split(/[^a-z0-9]+/).filter((w) => w.length > 3))
        const scored = history
          .map((h) => {
            const hText = `${h.subject ?? ''} ${h.body} ${h.threadSubject ?? ''}`.toLowerCase()
            const hWords = hText.split(/[^a-z0-9]+/).filter((w) => w.length > 3)
            const overlap = new Set(hWords).size ? [...new Set(hWords)].filter((w) => ctxWords.has(w)).length : 0
            const catMatch = h.category && selectedCategory && h.category === selectedCategory ? 2 : 0
            return { h, score: overlap + catMatch }
          })
          .filter((s) => s.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3)
          .map((s) => ({ subject: s.h.subject ?? undefined, body: s.h.body }))
        // If this thread is linked to a campaign, pass its stored terms (name,
        // offer, commission, CTA, products) as authoritative draft context so the
        // AI can reference real campaign terms — never invented ones.
        let campaign: { name?: string; offer?: string; commissionNote?: string; ctaPhrase?: string; products?: { name?: string }[] } | null = null
        if (selectedThread.campaignId) {
          const c = await getOutreachService().getCampaign(selectedThread.campaignId).catch(() => null)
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
        // Personalization: thread goal + confirmed creator-memory notes. Both
        // are observations set by Alex, never campaign terms.
        const outboundCount = selectedMessages.filter((m) => m.direction === 'outbound').length
        let memoryNotes: { kind?: string; note?: string }[] = []
        if (selectedThread.creatorId) {
          const memory = await getOutreachService()
            .listCreatorMemory(selectedThread.creatorId)
            .catch(() => [])
          memoryNotes = memory.slice(0, 12).map((m) => ({ kind: m.kind, note: m.note }))
        }
        // Nightly-learned compact summary from the instabox batch worker.
        let digest = ''
        if (selectedThread.creatorId) {
          const { data: digestRow } = await client
            .from('creator_digest')
            .select('summary')
            .eq('creator_id', Number(selectedThread.creatorId))
            .maybeSingle()
          digest = (digestRow as { summary?: string } | null)?.summary ?? ''
        }
        const topIntent = selectedMessages
          .flatMap((m) => candidatesByMessage.get(m.id) ?? [])
          .filter((c) => c.proposedStatus)
          .sort((a, b) => b.confidence - a.confidence)[0]
        const { data, error } = await client.functions.invoke('reply-draft', {
          body: {
            messages: msgs,
            examples: scored,
            campaign,
            scenario: CATEGORY_TO_SCENARIO[selectedCategory],
            intent: topIntent?.proposedStatus ?? undefined,
            goal: selectedThread.goal ?? null,
            memoryNotes,
            digest,
            outboundCount,
          },
        })
        if (error) {
          // supabase-js throws a generic "non-2xx status code" — dig deeper:
          // FunctionsInvokeError.context is a Response; read its JSON body so
          // Alex sees the real cause (e.g. OpenRouter daily quota exhausted).
          let detail = error.message
          try {
            const resp = (error as { context?: unknown }).context as
              | { clone?: () => Response; json?: () => Promise<unknown>; data?: { error?: string } }
              | undefined
            if (resp?.clone) {
              const txt = await resp.clone().text()
              try {
                const parsed = JSON.parse(txt) as { error?: string }
                if (parsed?.error) detail = String(parsed.error)
              } catch {
                if (txt.trim()) detail = txt.slice(0, 200)
              }
            } else if (resp?.data?.error) {
              detail = resp.data.error
            }
          } catch {
            /* keep the generic message */
          }
          throw new Error(detail)
        }
        const res = data as { ok?: boolean; subject?: string | null; body?: string; error?: string } | null
        if (!res?.ok || !res.body) throw new Error(res?.error ?? 'No draft returned.')
        // Keep the composer's subject (Re: <thread subject>) — don't let the
        // model replace it with an arbitrary/random subject.
        setDraftBody(res.body)
        if ((res as { fallback?: boolean }).fallback) {
          setNote('AI quota habis — draft dasar dipakai. Tetap review sebelum kirim.')
          return
        }
      } else {
        const res = localDraft(msgs, CATEGORY_TO_SCENARIO[selectedCategory])
        setDraftBody(res.body)
      }
      setNote('AI draft ready. Review it, then click Send.')
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not generate a draft.')
    } finally {
      setBusy(null)
    }
  }

  const allVisibleSelected = filteredThreads.length > 0 && filteredThreads.every((x) => bulkSelected.has(x.id))
  // Checkboxes only appear once bulk mode is toggled on (cleaner default list).
  const bulkActive = bulkOpen || bulkSelected.size > 0

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <h1 className="sr-only">Inbox</h1>
      {note && (
        <div className="rounded-lg border border-[#B8CCF0] bg-[#EAF1FF] px-4 py-2.5 text-sm font-medium text-[#0A2A6B]">{note}</div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-12">
        {/* List */}
        <div
          className={`${
            selectedId ? 'hidden lg:flex' : 'flex'
          } min-h-0 flex-col rounded-xl border border-gray-200 bg-white lg:col-span-5`}
        >
          <div className="border-b border-gray-100 p-4">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search subject, body, sender…"
                  className="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                />
              </div>
              <button
                onClick={() => setReportOpen(true)}
                title="Export creator list (username + email, exclude paid)"
                aria-label="Export creator list"
                className="rounded-lg p-2.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
              >
                <Users className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    filter === f.key
                      ? 'bg-gray-900 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-800'
                  }`}
                >
                  {f.label} <span className="tabular opacity-70">{counts[f.key]}</span>
                </button>
              ))}
            </div>
            {campaigns.length > 0 && (
              <div className="mt-2.5 flex items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Campaign</span>
                <select
                  value={campaignFilter}
                  onChange={(e) => setCampaignFilter(e.target.value)}
                  className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                >
                  <option value="all">All campaigns</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Bulk reply bar — select multiple conversations, one template, send all */}
          {bulkOpen || bulkSelected.size > 0 ? (
            <div className="border-b border-gray-200 bg-[#EAF1FF]/60 p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#0A2A6B]">
                  {bulkSelected.size} selected
                </span>
                <select
                  value={bulkTpl}
                  onChange={(e) => setBulkTpl(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs font-medium text-gray-700 outline-none focus:border-[#1352BF]"
                >
                  <option value="">Personalized (auto — per thread)</option>
                  {QUICK_TEMPLATES.map((tmpl) => (
                    <option key={tmpl.name} value={tmpl.name}>{tmpl.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => void sendBulkReplies()}
                  disabled={busy === 'bulk' || bulkSelected.size === 0}
                  className="rounded-lg bg-[#0A2A6B] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0A2A6B]/90 disabled:opacity-40"
                >
                  {busy === 'bulk' ? 'Sending…' : 'Send bulk'}
                </button>
                <button
                  onClick={() => {
                    setBulkSelected(new Set())
                    setBulkTpl('')
                    setBulkOpen(false)
                  }}
                  className="rounded-lg px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:bg-white hover:text-gray-700"
                >
                  Clear
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#0A2A6B]">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={() => {
                      const ids = filteredThreads.map((x) => x.id)
                      setBulkSelected((prev) => {
                        const next = new Set(prev)
                        if (allVisibleSelected) ids.forEach((id) => next.delete(id))
                        else ids.forEach((id) => next.add(id))
                        return next
                      })
                    }}
                    className="h-4 w-4 accent-[#1352BF]"
                  />
                  Select all visible
                </label>
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#0A2A6B]">
                  <span>Jeda</span>
                  <input
                    type="number"
                    min={0}
                    value={bulkStaggerMin}
                    onChange={(e) => setBulkStaggerMin(Math.max(0, Number(e.target.value)))}
                    className="w-16 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700 outline-none focus:border-[#1352BF]"
                  />
                  <span>menit antar kirim</span>
                </label>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setBulkOpen(true)}
              className="flex w-full items-center gap-1.5 border-b border-gray-100 px-3 py-1.5 text-[11px] font-medium text-gray-400 transition hover:bg-gray-50 hover:text-gray-600"
            >
              <Mail className="h-3.5 w-3.5" /> Bulk reply
            </button>
          )}

          <div className="flex-1 overflow-y-auto">
            {loading && (
              <div className="flex flex-col items-center gap-3 py-16 text-center">
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-gray-200 border-t-[#1352BF]" />
                <p className="text-sm font-medium text-gray-500">Loading conversations…</p>
              </div>
            )}
            {!loading && loadError && (
              <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
                <Mail className="h-8 w-8 text-rose-300" />
                <p className="text-sm font-medium text-gray-700">Could not load conversations.</p>
                <p className="max-w-[260px] break-words text-xs text-gray-400">{loadError}</p>
                <button
                  onClick={() => void reload()}
                  className="mt-1 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-gray-700"
                >
                  Retry
                </button>
              </div>
            )}
            {!loading && !loadError && filteredThreads.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-16 text-center">
                <Mail className="h-8 w-8 text-gray-300" />
                <p className="text-sm font-medium text-gray-500">No conversations match.</p>
              </div>
            )}
            {(filter !== 'all' ? [filter] : CAT_ORDER).map((cat) => {
              const list = groups.get(cat) ?? []
              const meta = STATUS_META[cat]
              return (
                <div
                  key={cat}
                  className={`transition ${
                    dropCat === cat ? 'bg-[#EAF1FF] ring-2 ring-inset ring-[#1352BF]' : ''
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    if (dropCat !== cat) setDropCat(cat)
                  }}
                  onDragLeave={() => setDropCat((c) => (c === cat ? null : c))}
                  onDrop={(e) => {
                    e.preventDefault()
                    const id = e.dataTransfer.getData('text/plain')
                    if (id) void moveThreadToCategory(id, cat)
                  }}
                >
                  <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-gray-100 bg-white/95 px-3 py-1.5 backdrop-blur">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      {meta.label}
                    </span>
                    <span className="tabular text-[10px] font-semibold text-gray-300">{list.length}</span>
                    {dropCat === cat && (
                      <span className="ml-auto text-[10px] font-semibold text-[#0A2A6B]">Drop here</span>
                    )}
                  </div>
                  {list.length === 0 ? (
                    <div className="flex items-center justify-center border-b border-dashed border-gray-100 px-3 py-3 text-[11px] font-medium text-gray-300">
                      No {meta.label.toLowerCase()} — drag a conversation here
                    </div>
                  ) : (
                    list.map((t) => {
                      const msgs = messagesByThread.get(t.id) ?? []
                    const last = msgs[msgs.length - 1]
                    const isActive = t.id === selectedId
                    const creator = t.creatorId ? creatorById.get(t.creatorId) : undefined
                    const name = displayName(creator?.email ?? last?.fromAddress ?? contactEmail, t.id)
                    return (
                      <div key={t.id} className="relative">
                        {bulkActive && (
                          <input
                            type="checkbox"
                            checked={bulkSelected.has(t.id)}
                            onChange={() => toggleBulk(t.id)}
                            onClick={(e) => e.stopPropagation()}
                            title="Select for bulk reply"
                            aria-label={`Select ${name} for bulk reply`}
                            className="absolute left-2.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 accent-[#1352BF]"
                          />
                        )}
                      <button
                        onClick={() => openThread(t.id)}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', t.id)
                          e.dataTransfer.effectAllowed = 'move'
                          setDragThreadId(t.id)
                        }}
                        onDragEnd={() => {
                          setDragThreadId(null)
                          setDropCat(null)
                        }}
                        title="Drag to another category to correct the AI"
                        className={`flex w-full cursor-grab items-start gap-3 border-b border-gray-100 py-2.5 pr-3 text-left transition active:cursor-grabbing ${bulkActive ? 'pl-9' : 'pl-3'} ${
                          isActive ? 'bg-[#EAF1FF]' : 'hover:bg-gray-50'
                        } ${dragThreadId === t.id ? 'opacity-40' : ''}`}
                      >
                        <div className="relative shrink-0">
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#2E6BD8] to-[#0A2A6B] text-sm font-semibold text-white">
                            {name[0]?.toUpperCase() ?? '?'}
                          </div>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${CAT_DOT[cat]}`}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-[14px] font-semibold leading-tight text-gray-900">{name}</p>
                            <span className="shrink-0 text-[11px] font-medium text-gray-400">
                              {last && relTime(last.receivedAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[13px] leading-snug text-gray-500">
                            {last ? snippetOf(last.body) || '(no text)' : '(no messages)'}
                          </p>
                          <div className="mt-1 flex items-center gap-2">
                            <span className="truncate text-[11px] font-medium text-gray-400">
                              {t.subject || '(no subject)'}
                            </span>
                            <span className="ml-auto flex shrink-0 items-center gap-1">
                              {cat === 'follow_up' && last && (
                                (() => {
                                  const d = awaitingDays(last)
                                  const overdue = d >= FOLLOWUP_AFTER_DAYS
                                  return (
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                        overdue
                                          ? 'bg-red-50 text-red-500 ring-1 ring-inset ring-red-200'
                                          : 'bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-200'
                                      }`}
                                    >
                                      <AlertCircle className="h-2.5 w-2.5" />
                                      {d}d{overdue ? ' overdue' : ''}
                                    </span>
                                  )
                                })()
                              )}
                              <span className="tabular rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500">
                                {msgs.length}
                              </span>
                            </span>
                          </div>
                        </div>
                      </button>
                      </div>
                    )
                  })
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Conversation */}
        <div
          className={`${
            selectedThread ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col rounded-xl border border-gray-200 bg-white lg:col-span-7`}
        >
          {!selectedThread ? (
            <div className="chat-wallpaper hidden flex-1 items-center justify-center p-8 lg:flex">
              <div className="text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white ring-1 ring-gray-200">
                  <Mail className="h-5 w-5 text-gray-400" />
                </div>
                <p className="text-sm font-medium text-gray-600">Select a conversation to view the thread.</p>
                <p className="mt-1 text-xs text-gray-500">Pick one from the list on the left.</p>
              </div>
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="flex flex-col gap-2.5 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 sm:py-3.5">
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <button
                    onClick={() => setSelectedId(null)}
                    aria-label="Back to conversations"
                    className="-ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 lg:hidden"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#DCE6FA] text-sm font-semibold text-[#0A2A6B]">
                    {displayName(contactEmail, selectedThread.id)[0]?.toUpperCase() ?? '?'}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-900">{displayName(contactEmail, selectedThread.id)}</p>
                    <p className="truncate text-xs text-gray-500">{contactEmail || (selectedThread.creatorId ? `Creator #${selectedThread.creatorId}` : 'unmatched')}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 pl-10 sm:pl-0">
                  <span className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_META[selectedCategory].badge}`}>
                    {STATUS_META[selectedCategory].label}
                  </span>
                  <span className="hidden max-w-[220px] truncate rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500 sm:block">
                    {selectedThread.subject || '(no subject)'}
                  </span>
                  {confirmDelete ? (
                    <div className="flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1">
                      <span className="text-[11px] font-medium text-red-600">Delete?</span>
                      <button
                        onClick={() => void deleteThread()}
                        disabled={busy === 'delete'}
                        className="rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
                      >
                        Yes
                      </button>
                      <button
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-500 transition hover:bg-gray-50"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDelete(true)}
                      title="Delete conversation"
                      className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <PipelineTracker
                workflows={creatorWorkflows}
                statusEvents={creatorStatusEvents}
                suggestions={creatorSuggestions}
                stats={{
                  revenue: creatorStats?.revenue,
                  itemSold: creatorStats?.itemSold,
                  tiktokLink: creatorStats?.tiktokLink,
                  campaign: creatorStats?.campaign,
                  source: creatorStats?.sourceRevenue,
                }}
                onAdvance={advanceTracker}
                onConfirmSuggestion={confirmSuggestion}
              />

              {/* Messages */}
              <div ref={messagesRef} className="chat-wallpaper min-h-[96px] flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {selectedMessages.map((m) => {
                  const isIn = m.direction === 'inbound'
                  const cands = candidatesByMessage.get(m.id) ?? []
                  return (
                    <div key={m.id} className="space-y-1.5">
                      <div className={`flex ${isIn ? 'justify-start' : 'justify-end'}`}>
                        <div className={`max-w-[80%] rounded-xl px-4 py-3 ${
                          isIn ? 'bg-white text-gray-800 ring-1 ring-inset ring-gray-200/80' : 'bg-[#EAF1FF] text-gray-900 ring-1 ring-inset ring-[#DCE6FA]'
                        }`}>
                          <div className="mb-1 flex items-center gap-2">
                            <span className={`text-xs font-medium ${isIn ? 'text-gray-600' : 'text-[#0A2A6B]'}`}>
                              {isIn ? (m.fromAddress ?? 'inbound') : 'Alex'}
                            </span>
                            <span className="text-[11px] text-gray-400">
                              {relTime(m.receivedAt)}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.body}</p>
                        </div>
                      </div>

                      {cands.length > 0 && (
                        <div className={`${isIn ? 'ml-2' : 'mr-2 text-right'}`}>
                          {cands.map((c) => (
                            <div key={c.id} className="ai-proposal inline-block w-full max-w-[80%] rounded-xl border border-[#EDE9FE] bg-[#F5F3FF] p-3.5 text-left">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D28D9]">
                                  <Sparkles className="h-3.5 w-3.5 text-[#7C3AED]" />
                                  AI proposal: {c.proposedStatus ?? c.intent ?? c.workflow ?? 'status'}
                                </span>
                                <span className="tabular text-[11px] font-semibold text-gray-500">{Math.round(c.confidence * 100)}%</span>
                              </div>
                              {c.evidenceText && (
                                <p className="mt-1.5 text-xs italic leading-relaxed text-gray-600">“{c.evidenceText}”</p>
                              )}
                              <div className="mt-2.5 flex items-center gap-1.5">
                                <button
                                  onClick={() => void decide(c.id, 'confirmed')}
                                  disabled={busy === `c-${c.id}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#1352BF] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0F4299] disabled:opacity-50"
                                >
                                  <Check className="h-3.5 w-3.5" /> Approve
                                </button>
                                <button
                                  onClick={() => void decide(c.id, 'rejected')}
                                  disabled={busy === `c-${c.id}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                                >
                                  <X className="h-3.5 w-3.5" /> Reject
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Personalization — one compact row, expandable on demand.
                  Kept collapsed so the message content is never hidden
                  behind the goal card or the reply-template picker. */}
              <div className="border-t border-gray-100 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setContextOpen((o) => !o)}
                  className="flex w-full items-center gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5 text-left transition hover:bg-gray-100"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0A2A6B]" />
                  <span className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-gray-500">Goal &amp; Memory</span>
                  <span className="min-w-0 flex-1 truncate text-[11px] text-gray-400">
                    {goalDraft ? goalDraft : 'No goal set'} · {memoryList.length} note{memoryList.length === 1 ? '' : 's'}
                  </span>
                  <span className="shrink-0 text-[11px] text-gray-400">{contextOpen ? '▲' : '▼'}</span>
                </button>

                {contextOpen && (
                  <div className="mt-2 rounded-xl border border-gray-200 bg-white p-2.5">
                    <div className="flex items-center gap-2">
                    <span className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-gray-400">Goal</span>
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
                      className="min-w-0 flex-1 rounded-md border border-transparent bg-gray-50 px-2 py-1 text-[12px] text-gray-700 outline-none placeholder:text-gray-400 focus:border-gray-200 focus:bg-white"
                    />
                    {goalBusy && <span className="shrink-0 text-[11px] text-gray-400">saving…</span>}
                  </div>

                  <div className="mt-1.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMemoryOpen((o) => !o)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                        memoryOpen ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      <Users className="h-3 w-3" /> Memory {memoryList.length > 0 ? `(${memoryList.length})` : ''}
                    </button>
                    <span className="truncate text-[11px] text-gray-400">
                      What we know about this creator — used to personalize drafts.
                    </span>
                  </div>

                  {memoryOpen && (
                    <div className="mt-2 rounded-lg border border-gray-100 bg-gray-50 p-2">
                      <div className="flex items-center gap-1.5">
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
                          placeholder="e.g. prefers short messages; asked about payment timing"
                          className="min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[12px] text-gray-700 outline-none placeholder:text-gray-400"
                        />
                        <button
                          type="button"
                          onClick={() => void addMemoryNote()}
                          disabled={memoryBusy || !memoryText.trim() || !selectedThread?.creatorId}
                          className="shrink-0 rounded-md bg-[#0A2A6B] px-2 py-1 text-[11px] font-semibold text-white transition disabled:opacity-40"
                        >
                          {memoryBusy ? 'Saving…' : 'Add'}
                        </button>
                      </div>
                      {memoryList.length > 0 ? (
                        <ul className="mt-2 space-y-1">
                          {memoryList.slice(0, 6).map((m) => (
                            <li key={m.id} className="flex items-start gap-1.5 text-[12px] text-gray-600">
                              <span className="mt-0.5 shrink-0 rounded bg-white px-1 text-[10px] font-semibold uppercase text-gray-400">{m.kind}</span>
                              <span className="min-w-0">{m.note}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="mt-1.5 text-[11px] text-gray-400">No notes yet for this creator.</div>
                      )}
                    </div>
                  )}
                </div>
                )}
              </div>

              {/* Composer */}
              <div className="border-t border-gray-100 p-3">
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                  <div className="flex items-center gap-2 px-1 pb-2">
                    <span className="text-xs font-medium text-gray-500">Reply</span>
                    <input
                      value={draftSubject}
                      onChange={(e) => setDraftSubject(e.target.value)}
                      className="min-w-0 flex-1 rounded-md border-none bg-transparent text-[13px] font-medium text-gray-700 outline-none"
                    />
                    <button
                      onClick={() => setTplOpen((o) => !o)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        tplOpen ? 'bg-gray-900 text-white' : 'bg-gray-200/70 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" /> Templates
                    </button>
                  </div>
                  {tplOpen && (
                    <div className="mb-2 rounded-lg border border-gray-200 bg-white p-1">
                      {QUICK_TEMPLATE_CATEGORIES.has(selectedCategory) && quickTemplates.length > 0 && (
                        <>
                          <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-400">
                            Quick
                          </div>
                          {quickTemplates.map((tmpl, idx) => (
                            <button
                              key={`quick-${idx}`}
                              onClick={() => applyTemplateDef(tmpl)}
                              className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-gray-700 transition hover:bg-gray-50"
                            >
                              <span className="truncate">{tmpl.name || 'Template'}</span>
                              {(tmpl.attachments?.length ?? 0) > 0 && (
                                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-gray-400">
                                  <Paperclip className="h-3 w-3" /> {tmpl.attachments.length}
                                </span>
                              )}
                            </button>
                          ))}
                          <div className="my-1 h-px bg-gray-100" />
                        </>
                      )}
                      <div className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-gray-500">
                        {TEMPLATE_META[selectedCategory].label}
                      </div>
                      {tplListFor(selectedCategory).map((tmpl, idx) => (
                        <button
                          key={idx}
                          onClick={() => applyTemplate(selectedCategory, idx)}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-gray-700 transition hover:bg-gray-50"
                        >
                          <span className="truncate">{tmpl.name || 'Template'}</span>
                          {(tmpl.attachments?.length ?? 0) > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-gray-400">
                              <Paperclip className="h-3 w-3" /> {tmpl.attachments.length}
                            </span>
                          )}
                        </button>
                      ))}
                      {tplListFor(selectedCategory).length === 0 && (
                        <div className="px-2.5 py-1.5 text-xs text-gray-400">No templates in this folder.</div>
                      )}
                      <div className="my-1 h-px bg-gray-100" />
                      <button
                        onClick={() => {
                          setTplOpen(false)
                          setEditorOpen(true)
                        }}
                        className="block w-full rounded-md px-2.5 py-2 text-left text-[13px] font-semibold text-[#0A2A6B] transition hover:bg-gray-50"
                      >
                        Edit templates…
                      </button>
                    </div>
                  )}
                  <textarea
                    ref={bodyRef}
                    value={draftBody}
                    onChange={(e) => setDraftBody(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        e.preventDefault()
                        void sendReply()
                      }
                    }}
                    placeholder="Write your reply… (Ctrl+Enter to send)"
                    className="w-full resize-none overflow-y-auto rounded-md border-none bg-transparent p-1 text-sm leading-relaxed text-gray-800 outline-none placeholder:text-gray-400"
                    style={{ minHeight: 88, maxHeight: 176 }}
                  />
                  <div className="flex items-center gap-2 px-1 pb-1">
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
                      disabled={attachmentBusy}
                      title="Attach one image (max 5 MB)"
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-gray-500 transition hover:bg-white hover:text-gray-700 disabled:opacity-50"
                    >
                      <Paperclip className="h-3.5 w-3.5" /> {attachmentBusy ? 'Uploading…' : 'Attach image'}
                    </button>
                    {draftAttachment && (
                      <>
                        <div className="relative">
                          <img
                            src={draftAttachment.dataUrl ?? draftAttachment.url ?? ''}
                            alt={draftAttachment.name}
                            className="h-14 w-14 rounded-md border border-gray-200 bg-white object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setDraftAttachment(null)}
                            title="Remove image"
                            className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-gray-700 text-white transition hover:bg-gray-900"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                        <span className="max-w-[160px] truncate text-[11px] font-medium text-gray-500">{draftAttachment.name}</span>
                      </>
                    )}
                    {draftAttachments.map((a, i) => (
                      <span
                        key={i}
                        className="inline-flex max-w-[160px] items-center gap-1 truncate rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-gray-500"
                      >
                        <Paperclip className="h-3 w-3 text-[#1352BF]" />
                        <span className="truncate">{a.name}</span>
                        <button
                          type="button"
                          onClick={() => setDraftAttachments((list) => list.filter((_, j) => j !== i))}
                          title="Remove file"
                          className="text-gray-400 hover:text-red-600"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="hidden text-[11px] text-gray-400 sm:inline">Ctrl+Enter to send</span>
                      <button
                        type="button"
                        onClick={() => void suggestReply()}
                        disabled={!!busy || !selectedThread || selectedMessages.length === 0}
                        title="Fill the draft with an AI-rephrased reply (you still click Send)"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 ring-1 ring-inset ring-gray-200 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-gray-500" />
                        {busy === 'ai' ? 'Thinking…' : 'Suggest reply (AI)'}
                      </button>
                    </div>
                    <button
                      onClick={() => void sendReply()}
                      disabled={busy === 'send' || !draftBody.trim()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1352BF] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#0F4299] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {busy === 'send' ? 'Queuing…' : 'Send reply'}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      {editorOpen && (
        <TemplateEditor
          initial={templates}
          onClose={() => setEditorOpen(false)}
          onSave={(t) => {
            void (async () => {
              try {
                await getOutreachService().saveReplyTemplates(t as ReplyTemplateMap)
                setTemplates(t as ReplyTemplateMap)
                setNote('Templates saved.')
              } catch (e) {
                setNote(e instanceof Error ? e.message : 'Could not save templates.')
              }
            })()
          }}
        />
      )}
      {reportOpen && <ReportModal open={reportOpen} onClose={() => setReportOpen(false)} />}
    </div>
  )
}