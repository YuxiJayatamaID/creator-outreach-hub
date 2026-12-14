import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Copy, Loader2, RotateCcw, Search, Trash2, X } from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import { getSupabaseClient } from '../lib/supabase'
import type {
  ClassificationCandidate,
  CreatorRecord,
  Message,
  StatusEvent,
  Thread,
  Workflow,
} from '../types/outreach'

/**
 * Creator Report modal.
 *
 * Builds a copy-paste-ready list of unique creators (username + email) from the
 * inbox data, excluding PAID collaboration threads. Meant for Alex's office
 * master data.
 *
 * Data comes from the active `OutreachService` (Supabase in production), so this
 * works identically with the mock repository during development.
 */

type Row = { username: string; email: string; inEs: boolean; verified: boolean }

/** Addresses that belong to Alex / the hub, never a creator. */
const SELF_DOMAINS = ['company-example.com']

/** Office ES-data dashboard (read-only) — namespace 'master' holds the office master creator list. */
const ES_API_BASE = import.meta.env.VITE_ES_DASHBOARD_URL ?? ''
const ES_MASTER_NAMESPACE = 'master'

/**
 * Known scam / bulk-send addresses that must never appear in creator data.
 * These are msend (ccSend) bulk-mailer addresses masquerading as creators.
 */
const SCAM_ADDRESSES = new Set([
  'binhlykw23510-gmail.com@shared1.ccsend.com',
  'minchmanagement-gmail.com@shared1.ccsend.com',
])

/**
 * Paid creators Alex explicitly flagged. Kept small (retroactive cases only):
 * going forward, entering Paid records a durable paid event automatically, so
 * this list should stay near-empty.
 */
// Placeholder skip list (fake addresses). Real deployments populate this with
// the actual paid-creator keepout list — kept empty/fake here for the demo.
const PAID_SKIPLIST = new Set([
  'paid.example.01@example.com',
  'paid.example.02@example.com',
  'paid.example.03@example.com',
  'paid.example.04@example.com',
  'paid.example.05@example.com',
])

/**
 * Local cache helpers (best-effort). These avoid re-fetching data that rarely
 * changes on every report open: ES office identifiers (~10 min TTL) and CDF
 * handle lookups (~15 min TTL). Cache misses simply fall through to the network.
 */
const LS_ES_IDENTS = 'report_es_idents_v1'
const LS_CDF_HANDLES = 'report_cdf_handles_v1'
const CACHE_TTL_ES = 10 * 60 * 1000
const CACHE_TTL_CDF = 15 * 60 * 1000

interface CacheEntry<T> {
  ts: number
  data: T
}

function readCache<T>(key: string, ttl: number): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const entry = JSON.parse(raw) as CacheEntry<T>
    if (!entry || typeof entry.ts !== 'number' || Date.now() - entry.ts > ttl) return null
    return entry.data
  } catch {
    return null
  }
}

function writeCache<T>(key: string, data: T): void {
  try {
    const entry: CacheEntry<T> = { ts: Date.now(), data }
    localStorage.setItem(key, JSON.stringify(entry))
  } catch {
    // storage full / disabled — ignore; cache is best-effort
  }
}

/**
 * Junk (excluded) creators, persisted locally: email -> username. These are
 * creators Alex manually flagged as not wanted in the report (e.g. AI
 * misclassified as paid, or simply not needed). They're filtered out of the
 * report list, counts, and copy output, and can be restored anytime.
 */
const LS_JUNK = 'report_junk_v1'
function loadJunk(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LS_JUNK)
    return raw ? (JSON.parse(raw) as Record<string, string>) : {}
  } catch {
    return {}
  }
}
function saveJunk(junk: Record<string, string>): void {
  try {
    localStorage.setItem(LS_JUNK, JSON.stringify(junk))
  } catch {
    // ignore
  }
}

/**
 * Domain patterns that indicate bulk/automated senders (ccSend etc.), not a
 * real creator. Addresses in these domains are excluded from the report.
 */
const SCAM_DOMAIN_RE = /(^|\.)ccsend\.com$/i

function isScamAddress(email: string): boolean {
  const low = email.toLowerCase()
  if (SCAM_ADDRESSES.has(low)) return true
  if (SCAM_DOMAIN_RE.test(low)) return true
  return false
}

function normalizeEmail(value?: string): string | null {
  if (!value) return null
  const t = value.trim().toLowerCase()
  if (!t.includes('@')) return null
  return t
}

/** Page size used when loading full datasets for the report. */
const REPORT_PAGE = 500

/**
 * Fetch every row by paging through the repository in fixed-size pages. This
 * avoids the hard row caps (e.g. listMessages caps at 1000, resolveCreators at
 * 1000) that would silently drop older creators/messages from the report.
 */
async function fetchAllPages<T>(fetchPage: (offset: number) => Promise<T[]>): Promise<T[]> {
  const out: T[] = []
  for (let off = 0; off < 100_000; off += REPORT_PAGE) {
    const page = await fetchPage(off)
    out.push(...page)
    if (page.length < REPORT_PAGE) break
  }
  return out
}

function isSelfAddress(email: string): boolean {
  const [local, domain] = email.split('@')
  if (SELF_DOMAINS.includes(domain ?? '')) return true
  return local.includes('alex') || local.includes('')
}

/**
 * Local parts that are generic service/bulk aliases, never an individual TikTok
 * creator's handle (e.g. info@, emails@, noreply@). Domain suffixes of known
 * system/corporate senders (e.g. Microsoft product notifications) are also not
 * creators. These are excluded from the creator report.
 */
const NON_CREATOR_ALIASES = new Set([
  'info',
  'emails',
  'mail',
  'noreply',
  'no-reply',
  'noreplies',
  'newsletter',
  'news',
  'support',
  'hello',
  'hi',
  'team',
  'admin',
  'contact',
  'help',
  'helpdesk',
  'security',
  'privacy',
  'update',
  'updates',
  'notifications',
  'alerts',
  'notification',
  'alert',
])
const NON_CREATOR_DOMAIN_RE = /(^|\.)(microsoft\.com|linkedin\.com|notion\.so|slack\.com|airtable\.com|asana\.com|asana\.com|mixpanel\.com|intercom\.io|hubspot\.(com|net)|salesforce\.com)$/i

function isNonCreatorAddress(email: string): boolean {
  const [local, domain] = email.split('@')
  if (!domain) return false
  if (NON_CREATOR_ALIASES.has(local.toLowerCase())) return true
  if (NON_CREATOR_DOMAIN_RE.test(domain)) return true
  return false
}

/** Normalize a username/id to a comparable key (lowercase, strip '@' and dots). */
function normalizeUsername(value?: string): string {
  return (value ?? '').toLowerCase().replace(/[@._\-\s]+/g, '').trim()
}

/** Extract a TikTok handle (without '@') from a link / normalized handle. */
function handleFromTiktok(value?: string): string | undefined {
  if (!value) return undefined
  const m = value.match(/@([A-Za-z0-9._]+)/)
  if (m) return m[1]
  const t = value.trim().replace(/^@/, '')
  return t ? t : undefined
}

/**
 * Pull existing identifiers from the office ES data (namespace 'master').
 * - usernames/emails: used to tag creators already present in the office master.
 * - handleByEmail: map of contact email -> TikTok handle (the ES record id IS
 *   the creator's unique TikTok username), used for display.
 * - picByEmail: map of contact email -> owner PIC. Used to flag records that a
 *   PIC other than Alex already manages (duplicate ownership).
 */
async function fetchEsMasterIdentifiers(): Promise<{
  usernames: Set<string>
  emails: Set<string>
  handleByEmail: Map<string, string>
  picByEmail: Map<string, string>
}> {
  // Fast path: serve from localStorage cache when fresh.
  const cached = readCache<{
    usernames: string[]
    emails: string[]
    handleByEmail: Record<string, string>
    picByEmail: Record<string, string>
  }>(LS_ES_IDENTS, CACHE_TTL_ES)
  if (cached) {
    return {
      usernames: new Set(cached.usernames),
      emails: new Set(cached.emails),
      handleByEmail: new Map(Object.entries(cached.handleByEmail)),
      picByEmail: new Map(Object.entries(cached.picByEmail)),
    }
  }

  const usernames = new Set<string>()
  const emails = new Set<string>()
  const handleByEmail = new Map<string, string>()
  const picByEmail = new Map<string, string>()
  try {
    const sql =
      `SELECT id, (data::jsonb ->> 'contact') AS contact, (data::jsonb ->> 'pic') AS pic ` +
      `FROM usee_workspace.es_data_entries ` +
      `WHERE namespace = '${ES_MASTER_NAMESPACE}' LIMIT 100000`
    const resp = await fetch(`${ES_API_BASE}?__api=query&sql=${encodeURIComponent(sql)}`)
    if (!resp.ok) throw new Error(`ES data HTTP ${resp.status}`)
    const rows = (await resp.json()) as { id?: string; contact?: string; pic?: string }[]
    if (!Array.isArray(rows)) return { usernames, emails, handleByEmail, picByEmail }
    for (const r of rows) {
      if (r.id) usernames.add(normalizeUsername(r.id))
      const em = normalizeEmail(r.contact)
      if (em) {
        emails.add(em)
        if (r.id && !handleByEmail.has(em)) handleByEmail.set(em, r.id.replace(/^@/, ''))
        const pic = (r.pic ?? '').trim()
        if (pic && !picByEmail.has(em)) picByEmail.set(em, pic)
      }
    }
    // Only cache a successful, non-empty fetch.
    writeCache(LS_ES_IDENTS, {
      usernames: [...usernames],
      emails: [...emails],
      handleByEmail: Object.fromEntries(handleByEmail),
      picByEmail: Object.fromEntries(picByEmail),
    })
  } catch {
    // If the office lookup fails, we fail safe: do NOT exclude anything so the
    // user never silently loses creators. The count text reflects it.
  }
  return { usernames, emails, handleByEmail, picByEmail }
}

/**
 * Build the creator report.
 *
 * Exclusions:
 *  - PAID threads/creators
 *  - self/Alex addresses
 *  - known scam / bulk-send (ccSend) addresses
 *  - creators already present in the office ES master data
 */
function buildReport(
  threads: Thread[],
  messages: Message[],
  creators: CreatorRecord[],
  workflows: Workflow[],
  candidates: ClassificationCandidate[],
  statusEvents: StatusEvent[],
  excludeEs = {
    usernames: new Set<string>(),
    emails: new Set<string>(),
    handleByEmail: new Map<string, string>(),
  },
): { rows: Row[]; inEsCount: number } {
  // PAID signals live in workflows, status events, and classification candidates
  // (workflow = 'paid'). Collect both paid creators and paid threads.
  const paidCreatorIds = new Set<string>()
  for (const w of workflows) if (w.type === 'paid' && w.creatorId) paidCreatorIds.add(w.creatorId)
  for (const e of statusEvents) if (e.workflow === 'paid' && e.creatorId) paidCreatorIds.add(e.creatorId)

  const msgToThread = new Map<string, string>()
  for (const m of messages) msgToThread.set(m.id, m.threadId)

  // group classifications by message so we can resolve each thread's top intent
  const candidatesByMessage = new Map<string, ClassificationCandidate[]>()
  for (const c of candidates) {
    const list = candidatesByMessage.get(c.messageId) ?? []
    list.push(c)
    candidatesByMessage.set(c.messageId, list)
  }

  const paidThreadIds = new Set<string>()
  for (const c of candidates) {
    if (c.workflow === 'paid') {
      const tid = msgToThread.get(c.messageId)
      if (tid) paidThreadIds.add(tid)
    }
  }
  for (const e of statusEvents) {
    if (e.workflow === 'paid' && e.threadId) paidThreadIds.add(e.threadId)
  }

  const creatorById = new Map<string, CreatorRecord>()
  // mirror email -> TikTok handle (fallback when live CDF is unreachable)
  const mirrorHandleByEmail = new Map<string, string>()
  for (const c of creators) {
    if (c.id) creatorById.set(c.id, c)
    const em = normalizeEmail(c.email) || normalizeEmail(c.normalizedEmail)
    if (em) {
      const h = handleFromTiktok(c.normalizedTiktok) ?? handleFromTiktok(c.tiktokLink)
      if (h && !mirrorHandleByEmail.has(em)) mirrorHandleByEmail.set(em, h)
    }
  }

  const messagesByThread = new Map<string, Message[]>()
  for (const m of messages) {
    const list = messagesByThread.get(m.threadId) ?? []
    list.push(m)
    messagesByThread.set(m.threadId, list)
  }

  // Stages that mean the creator is in a PAID collaboration (mirrors the inbox
  // category rule). Such creators must NEVER appear in the report.
  const PAID_STATUSES = new Set(['sample_approved', 'negotiating', 'offer_sent', 'accepted', 'completed'])
  function isPaidThread(t: Thread): boolean {
    // Manual drag to the Paid/Deal category always wins.
    const mc = t.manualCategory
    if (mc === 'deal' || mc === 'paid') return true
    // Explicit paid workflow/status signals.
    if (paidThreadIds.has(t.id)) return true
    if (t.creatorId && paidCreatorIds.has(t.creatorId)) return true
    // Top AI classification resolves to a paid stage.
    for (const m of messagesByThread.get(t.id) ?? []) {
      const cs = candidatesByMessage.get(m.id) ?? []
      if (cs.length) {
        const top = [...cs].sort((a, b) => b.confidence - a.confidence)[0]
        if (top.proposedStatus && PAID_STATUSES.has(top.proposedStatus)) return true
      }
    }
    return false
  }

  const out = new Map<string, Row>()
  let inEsCount = 0
  for (const t of threads) {
    // Paid creators/threads NEVER appear in the report.
    if (isPaidThread(t)) continue

    const msgs = messagesByThread.get(t.id) ?? []
    let email = t.creatorId ? normalizeEmail(creatorById.get(t.creatorId)?.email) : null
    if (!email) {
      const inbound = [...msgs].reverse().find((m) => m.direction === 'inbound')
      email = normalizeEmail(inbound?.fromAddress)
    }
    if (!email || isSelfAddress(email) || isScamAddress(email) || isNonCreatorAddress(email) || PAID_SKIPLIST.has(email)) continue

    // Prefer mirror handle (from Creators Data Finder) ; fallback to email local part.
    const username = mirrorHandleByEmail.get(email) ?? email.split('@')[0]

    // ES matching is keyed on the email-local username (office master ids), so
    // keep that check on the email local part, not the TikTok handle.
    const emailLocal = email.split('@')[0]
    const inEs = excludeEs.emails.has(email) || excludeEs.usernames.has(normalizeUsername(emailLocal))
    if (inEs) inEsCount++

    if (!out.has(email)) out.set(email, { username, email, inEs, verified: Boolean(mirrorHandleByEmail.get(email)) })
  }

  return { rows: [...out.values()].sort((a, b) => a.email.localeCompare(b.email)), inEsCount }
}

export function ReportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [allRows, setAllRows] = useState<Row[]>([])
  const [junk, setJunk] = useState<Record<string, string>>({})
  const [junkInput, setJunkInput] = useState('')
  const [picByEmail, setPicByEmail] = useState<Map<string, string>>(new Map())
  const [inEsCount, setInEsCount] = useState(0)
  const [esState, setEsState] = useState<'idle' | 'loading' | 'ok' | 'unavailable'>('idle')

  // Displayed rows = all rows minus manual junk exclusions.
  const rows = useMemo(() => allRows.filter((r) => !junk[r.email]), [allRows, junk])
  const junkCount = useMemo(() => Object.keys(junk).length, [junk])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setAllRows([])
    setInEsCount(0)
    setEsState('loading')
    setJunk(loadJunk())
    setQuery('')
    setPanel(null)
    setPreviewMode('baru')
    void (async () => {
      try {
        const svc = getOutreachService()
        const [threads, messages, creators, workflows, candidates, statusEvents, es] = await Promise.all([
          fetchAllPages((off) => svc.listThreads({ offset: off, limit: REPORT_PAGE })),
          fetchAllPages((off) => svc.listMessages({ offset: off, limit: REPORT_PAGE })),
          fetchAllPages((off) => svc.resolveCreators({ offset: off, limit: REPORT_PAGE })),
          svc.listWorkflows(),
          svc.listCandidates({}),
          svc.listStatusEvents({}),
          fetchEsMasterIdentifiers(),
        ])
        if (cancelled) return
        const esOk = es.usernames.size > 0 || es.emails.size > 0
        setEsState(esOk ? 'ok' : 'unavailable')
        const result = buildReport(threads, messages, creators, workflows, candidates, statusEvents, es)
        if (cancelled) return
        setAllRows(result.rows)
        setInEsCount(result.inEsCount)
        setPicByEmail(es.picByEmail)

        // Live Creator Data Finder enrichment: match each row's username to the
        // creator's real TikTok handle by email, via the `creator-info` edge
        // function (server-side access to the live CDF database). This overrides
        // the (sometimes stale) mirror fallback. Concurrency is limited, and
        // results are cached locally (15 min) so opening the report repeatedly
        // doesn't re-hit the edge function for every email.
        try {
          const client = getSupabaseClient()
          const cachedHandles = readCache<Record<string, string>>(LS_CDF_HANDLES, CACHE_TTL_CDF) ?? {}
          // Only emails we actually resolved to a real handle count as "known";
          // "not found" (empty) results are NOT cached so a transient lookup
          // failure can't leave the email-local-part username stuck for 15 min.
          const handleMap = new Map(Object.entries(cachedHandles).filter(([, h]) => Boolean(h)))
          const uniqueEmails = [...new Set(result.rows.map((r) => r.email))]
          const missingEmails = uniqueEmails.filter((e) => !handleMap.has(e))
          const CHUNK = 10
          for (let i = 0; i < missingEmails.length; i += CHUNK) {
            if (cancelled) return
            const chunk = missingEmails.slice(i, i + CHUNK)
            const found = await Promise.all(
              chunk.map(async (email) => {
                try {
                  const { data } = await client.functions.invoke('creator-info', { body: { email } })
                  if (cancelled) return null
                  const d = data as any
                  if (d && d.ok && d.found) {
                    const link = d.creator?.tiktokLink ?? d.creator?.tiktok_link
                    const h = handleFromTiktok(link)
                    if (h) return [email, h] as const
                  }
                } catch {
                  // ignore per-email lookup failures; keep mirror/email fallback
                }
                return null
              }),
            )
            for (const upd of found) if (upd) handleMap.set(upd[0], upd[1])
          }
          // Persist cache (only real handles; not-found entries are omitted).
          writeCache(LS_CDF_HANDLES, Object.fromEntries(handleMap))
          if (!cancelled && handleMap.size > 0) {
            setAllRows((prev) =>
              prev.map((r) => {
                const h = handleMap.get(r.email)
                return h ? { ...r, username: h, verified: true } : r
              }),
            )
          }
        } catch {
          // Live lookup failed — the report still works with the mirror/email fallback.
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Gagal memuat data.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open])

  // Esc menutup modal.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const newCount = useMemo(() => rows.filter((r) => !r.inEs).length, [rows])
  const unverified = useMemo(() => rows.filter((r) => !r.verified), [rows])

  const [previewMode, setPreviewMode] = useState<'baru' | 'semua'>('baru')
  const [query, setQuery] = useState('')
  const [panel, setPanel] = useState<'junk' | 'unverified' | 'pic' | null>(null)

  // Baru = hanya kreator yang belum ada di ES. Semua = seluruh baris.
  const modeRows = useMemo(
    () => (previewMode === 'baru' ? rows.filter((r) => !r.inEs) : rows),
    [rows, previewMode],
  )
  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return modeRows
    return modeRows.filter((r) => r.username.toLowerCase().includes(q) || r.email.toLowerCase().includes(q))
  }, [modeRows, query])
  // Salin = tepat apa yang terlihat (mode aktif + filter pencarian).
  const copyText = useMemo(
    () => visibleRows.map((r) => `${r.username} ${r.email}`).join('\n'),
    [visibleRows],
  )
  const unverifiedEmails = useMemo(() => unverified.map((r) => r.email).join('\n'), [unverified])
  // Duplikat yang dikelola PIC lain (bukan Alex).
  const otherPicList = useMemo(() => {
    const out: { email: string; pic: string }[] = []
    for (const r of rows) {
      const pic = picByEmail.get(r.email)
      if (pic && pic.toLowerCase() !== 'alex') out.push({ email: r.email, pic })
    }
    return out
  }, [rows, picByEmail])

  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const copy = useCallback(async (value: string, key = 'main') => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000)
    } catch {
      // Clipboard unavailable — user can select manually.
    }
  }, [])

  const tossRow = useCallback((email: string, username: string) => {
    setJunk((prev) => {
      const next = { ...prev, [email]: username }
      saveJunk(next)
      return next
    })
  }, [])

  const restoreJunk = useCallback((email: string) => {
    setJunk((prev) => {
      const next = { ...prev }
      delete next[email]
      saveJunk(next)
      return next
    })
  }, [])

  const addJunkEmail = useCallback(() => {
    const em = normalizeEmail(junkInput)
    if (!em) return
    tossRow(em, em.split('@')[0])
    setJunkInput('')
  }, [junkInput, tossRow])

  if (!open) return null

  const chipClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
      active
        ? 'border-gray-900 bg-gray-900 text-white'
        : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50'
    }`

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Creator Report"
        className="flex h-[min(88vh,780px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl shadow-gray-900/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-gray-100 px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold tracking-tight text-gray-900">Creator Report</h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Kreator unik dari inbox · paid &amp; junk sudah dikecualikan
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="-mr-1 -mt-1 rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm font-medium text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat…
          </div>
        ) : error ? (
          <div className="flex-1 overflow-y-auto p-5">
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600">
              {error}
            </div>
          </div>
        ) : (
          <>
            {/* Toolbar: mode, pencarian, satu tombol salin */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-5 pb-2.5 pt-3">
              <div className="flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs font-semibold">
                <button
                  onClick={() => setPreviewMode('baru')}
                  className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 transition ${
                    previewMode === 'baru'
                      ? 'bg-white text-gray-900 shadow-sm ring-1 ring-gray-200'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Baru
                  <span
                    className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                      previewMode === 'baru' ? 'bg-[#1352BF]/10 text-[#0F4299]' : 'bg-gray-200 text-gray-600'
                    }`}
                  >
                    {newCount}
                  </span>
                </button>
                <button
                  onClick={() => setPreviewMode('semua')}
                  className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 transition ${
                    previewMode === 'semua'
                      ? 'bg-white text-gray-900 shadow-sm ring-1 ring-gray-200'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Semua
                  <span
                    className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                      previewMode === 'semua' ? 'bg-gray-100 text-gray-700' : 'bg-gray-200 text-gray-600'
                    }`}
                  >
                    {rows.length}
                  </span>
                </button>
              </div>

              <div className="relative min-w-[9rem] flex-1 sm:max-w-[16rem]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari username atau email"
                  spellCheck={false}
                  className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-7 text-xs text-gray-700 outline-none transition placeholder:text-gray-500 focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                />
                {query && (
                  <button
                    onClick={() => setQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <button
                onClick={() => void copy(copyText)}
                disabled={visibleRows.length === 0}
                title="Salin daftar yang sedang terlihat"
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#1352BF] px-3.5 py-[7px] text-xs font-semibold text-white shadow-sm shadow-[#1352BF]/20 transition hover:bg-[#0F4299] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copiedKey === 'main' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === 'main' ? 'Tersalin' : `Salin ${visibleRows.length}`}
              </button>
            </div>

            {/* Daftar — satu-satunya tempat kreator tampil */}
            <div className="flex min-h-0 flex-1 flex-col border-t border-gray-100">
              <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_6rem] items-center gap-3 bg-gray-50/70 px-5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                <span>Kreator</span>
                <span>Email</span>
                <span className="text-right tabular-nums">{visibleRows.length} baris</span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {visibleRows.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-1 px-6 py-10 text-center">
                    <p className="text-[13px] font-medium text-gray-600">
                      {query
                        ? 'Tidak ada yang cocok'
                        : previewMode === 'baru'
                          ? 'Tidak ada kreator baru'
                          : 'Belum ada kreator'}
                    </p>
                    <p className="max-w-[42ch] text-xs text-gray-500">
                      {query
                        ? 'Coba kata kunci lain, atau hapus pencarian.'
                        : previewMode === 'baru'
                          ? 'Semua kreator di inbox sudah ada di ES master.'
                          : 'Belum ada thread outreach yang bisa dijadikan report.'}
                    </p>
                  </div>
                ) : (
                  visibleRows.map((r) => (
                    <div
                      key={r.email}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_6rem] items-center gap-3 border-b border-gray-100 px-5 py-[7px] transition-colors last:border-b-0 hover:bg-gray-50/80"
                    >
                      <span className="truncate text-[13px] font-medium text-gray-900">{r.username}</span>
                      <span className="truncate font-mono text-[11.5px] text-gray-500">{r.email}</span>
                      <div className="flex items-center justify-end gap-1">
                        {r.inEs && (
                          <span className="rounded border border-gray-200 bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500">
                            ES
                          </span>
                        )}
                        {!r.verified && (
                          <span
                            title="Username masih tebakan dari email — belum terverifikasi di Creator Data Finder"
                            className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700"
                          >
                            ?
                          </span>
                        )}
                        <button
                          onClick={() => tossRow(r.email, r.username)}
                          title="Buang dari report"
                          aria-label={`Buang ${r.username}`}
                          className="rounded-md p-1 text-gray-300 transition hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Footer: status + panel sekunder */}
            <div className="shrink-0">
              <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 bg-gray-50/60 px-5 py-2">
                <button
                  onClick={() => setPanel((p) => (p === 'junk' ? null : 'junk'))}
                  className={chipClass(panel === 'junk')}
                >
                  <Trash2 className="h-3 w-3" /> Junk
                  <span className="rounded-full bg-red-100 px-1.5 text-[10px] font-bold tabular-nums text-red-600">
                    {junkCount}
                  </span>
                </button>
                {unverified.length > 0 && (
                  <button
                    onClick={() => setPanel((p) => (p === 'unverified' ? null : 'unverified'))}
                    className={chipClass(panel === 'unverified')}
                  >
                    <span className="text-amber-500">⚠</span> Perlu dicek
                    <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-bold tabular-nums text-amber-700">
                      {unverified.length}
                    </span>
                  </button>
                )}
                {otherPicList.length > 0 && (
                  <button
                    onClick={() => setPanel((p) => (p === 'pic' ? null : 'pic'))}
                    className={chipClass(panel === 'pic')}
                  >
                    <span className="text-sky-500">ⓘ</span> PIC lain
                    <span className="rounded-full bg-sky-100 px-1.5 text-[10px] font-bold tabular-nums text-sky-700">
                      {otherPicList.length}
                    </span>
                  </button>
                )}

                <span className="ml-auto flex items-center gap-2 text-[11px] text-gray-500">
                  <span className="tabular-nums">
                    <b className="font-semibold text-gray-700">{inEsCount}</b> di ES
                  </span>
                  {esState === 'ok' && <span className="font-medium text-[#1352BF]">✓ dicek vs ES master</span>}
                  {esState === 'unavailable' && (
                    <span className="font-medium text-amber-600">⚠ ES master tidak terjangkau</span>
                  )}
                </span>
              </div>

              {panel === 'junk' && (
                <div className="max-h-[42vh] overflow-y-auto border-t border-gray-100 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={junkInput}
                      onChange={(e) => setJunkInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') addJunkEmail()
                      }}
                      placeholder="email@domain"
                      spellCheck={false}
                      className="w-52 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700 outline-none transition placeholder:text-gray-500 focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                    />
                    <button
                      onClick={addJunkEmail}
                      disabled={!normalizeEmail(junkInput)}
                      className="rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Tambah
                    </button>
                    <p className="text-[11px] text-gray-500">
                      Disimpan di browser ini — tidak muncul lagi di report berikutnya.
                    </p>
                  </div>

                  {junkCount === 0 ? (
                    <p className="mt-3 text-[11px] text-gray-500">Belum ada kreator yang dibuang.</p>
                  ) : (
                    <>
                      <p className="mt-3 text-[11px] font-semibold text-gray-600">Disembunyikan dari report</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {Object.entries(junk).map(([em, un]) => (
                          <span
                            key={em}
                            className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white py-1 pl-2.5 pr-1 text-[11px] text-gray-700"
                          >
                            <span className="font-medium">{un}</span>
                            <span className="font-mono text-[10px] text-gray-500">{em}</span>
                            <button
                              onClick={() => restoreJunk(em)}
                              title="Pulihkan ke report"
                              aria-label={`Pulihkan ${un}`}
                              className="rounded-full p-1 text-gray-400 transition hover:bg-gray-100 hover:text-[#1352BF]"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {panel === 'unverified' && (
                <div className="max-h-[42vh] overflow-y-auto border-t border-gray-100 px-5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="max-w-[62ch] text-[11px] text-amber-700">
                      Username di bawah masih tebakan dari bagian lokal email, bukan handle TikTok asli. Cek
                      manual di Creator Data Finder.
                    </p>
                    <button
                      onClick={() => void copy(unverifiedEmails, 'unverified')}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-700 transition hover:bg-gray-50"
                    >
                      {copiedKey === 'unverified' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'unverified' ? 'Tersalin' : 'Salin email'}
                    </button>
                  </div>
                  <div className="mt-2 grid gap-x-5 gap-y-1 sm:grid-cols-2">
                    {unverified.map((r) => (
                      <div key={r.email} className="flex min-w-0 items-baseline gap-2 text-[11px]">
                        <span className="max-w-[9rem] truncate font-medium text-gray-700">{r.username}</span>
                        <span className="min-w-0 truncate font-mono text-gray-500">{r.email}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {panel === 'pic' && (
                <div className="max-h-[42vh] overflow-y-auto border-t border-gray-100 px-5 py-3">
                  <p className="text-[11px] text-sky-700">
                    Sudah ada di ES tapi dikelola PIC lain — pastikan tidak ditimpa atau diambil alih.
                  </p>
                  <div className="mt-2">
                    {otherPicList.map((o) => (
                      <div
                        key={o.email}
                        className="flex items-center justify-between gap-3 border-b border-gray-100 py-1 last:border-b-0"
                      >
                        <span className="min-w-0 truncate font-mono text-[11px] text-gray-600">{o.email}</span>
                        <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                          PIC: {o.pic}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-1.5">
                <p className="text-[10px] text-gray-500">
                  Format salin: <code className="font-mono">username email</code> per baris, tanpa penanda.
                </p>
                <p className="text-[10px] text-gray-500">Paid, self, &amp; junk dikecualikan otomatis.</p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
