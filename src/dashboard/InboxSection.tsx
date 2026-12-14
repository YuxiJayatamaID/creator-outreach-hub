import { useEffect, useState } from 'react'
import { ArrowRight, BadgeCheck, Check, Copy, Loader2, Send, Sparkles, X } from 'lucide-react'
import { EMAIL_TEMPLATES, STATUS_META, type InboxCategory, type InboxItem, type EmailTemplate } from './data'
import { getOutreachService } from '../services/outreach.service'
import { toEmailHtml } from '../lib/email-html'
import type { OverviewInboxItem } from './useOverviewData'

const FILTER_DEFS: { key: string; label: string; match: (c: InboxCategory) => boolean }[] = [
  { key: 'all', label: 'All Actions', match: () => true },
  { key: 'interested', label: 'Interested', match: (c) => c === 'deal' || c === 'paid' },
  { key: 'needs_reply', label: 'Needs Review', match: (c) => c === 'needs_reply' },
  { key: 'follow_up', label: 'Follow-ups', match: (c) => c === 'follow_up' },
  { key: 'showcase', label: 'Showcase', match: (c) => c === 'showcase' },
  { key: 'samples', label: 'Samples', match: (c) => c === 'samples' },
  { key: 'paid', label: 'Paid', match: (c) => c === 'paid' },
]

const CATEGORY_LABEL: Record<InboxCategory, string> = {
  needs_reply: 'Needs Review',
  follow_up: 'Follow-up',
  showcase: 'Showcase',
  samples: 'Samples',
  deal: 'Deal',
  paid: 'Paid',
}

// Queue order: what deserves your attention first. Lower = do sooner.
const CATEGORY_PRIORITY: Record<InboxCategory, number> = {
  needs_reply: 1,
  deal: 2,
  paid: 3,
  samples: 4,
  showcase: 5,
  follow_up: 6,
}

// The inbox always shows a short recommended summary. Everything else lives in Creators.
const QUEUE_SIZE = 6

function initials(name: string) {
  return name
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function firstName(name: string) {
  return name.split(' ')[0] ?? name
}

function recencyMs(time: string): number {
  const m = time.match(/(\d+)\s*(m|h|d)\s*ago/)
  if (!m) return 0
  const n = parseInt(m[1], 10)
  const unit = m[2]
  return unit === 'm' ? n * 60_000 : unit === 'h' ? n * 3_600_000 : n * 86_400_000
}

function prioritize<T extends InboxItem>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const pa = CATEGORY_PRIORITY[a.category] ?? 99
    const pb = CATEGORY_PRIORITY[b.category] ?? 99
    if (pa !== pb) return pa - pb
    return recencyMs(a.time) - recencyMs(b.time)
  })
}

function fillTemplate(t: EmailTemplate, it: InboxItem): { subject: string; body: string } {
  const rep = (s: string) =>
    s
      .replace(/\{name\}/g, firstName(it.user))
      .replace(/\{campaign\}/g, it.campaign)
      .replace(/\{terms\}/g, 'CPS / product-exchange')
  return { subject: rep(t.subject), body: rep(t.body) }
}

type Draft = { subject: string; body: string }
type CopyState = 'idle' | 'copied' | 'copied-batch'

export function InboxSection({
  items: allItems,
  loading,
  onViewAllCreators,
}: {
  items: OverviewInboxItem[]
  loading?: boolean
  onViewAllCreators?: () => void
}) {
  const [filter, setFilter] = useState('all')
  const [cursor, setCursor] = useState(0)
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set())
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const [modalOpen, setModalOpen] = useState(false)
  const [sendingId, setSendingId] = useState<string | null>(null)

  const items = prioritize(
    allItems.filter((it) => {
      const f = FILTER_DEFS.find((x) => x.key === filter)!
      return f.match(it.category)
    }),
  )

  const pending = items.filter((it) => !doneIds.has(it.id))
  const queue = pending.slice(0, QUEUE_SIZE)
  const focused = queue[cursor] ?? null

  useEffect(() => {
    setCursor(0)
    setModalOpen(false)
    setCopyState('idle')
  }, [filter])

  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, queue.length - 1)))
  }, [queue.length])

  const getDraft = (it: InboxItem): Draft => drafts[it.id] ?? fillTemplate(EMAIL_TEMPLATES[it.category], it)

  const setDraft = (it: InboxItem, patch: Partial<Draft>) => {
    setDrafts((prev) => ({ ...prev, [it.id]: { ...getDraft(it), ...patch } }))
  }

  const applyTemplate = (it: InboxItem, key: InboxCategory) => {
    setDrafts((prev) => ({ ...prev, [it.id]: fillTemplate(EMAIL_TEMPLATES[key], it) }))
  }

  const flashCopy = (to: CopyState) => {
    setCopyState(to)
    setTimeout(() => setCopyState((c) => (c === to ? 'idle' : c)), 1500)
  }

  const copyEmail = async (it: InboxItem) => {
    const d = getDraft(it)
    const text = `Subject: ${d.subject}\n\n${d.body}`
    try {
      await navigator.clipboard.writeText(text)
      flashCopy('copied')
    } catch {
      // clipboard unavailable
    }
  }

  const copyAllEmails = async () => {
    const emails = pending.map((it) => it.email).filter(Boolean)
    if (emails.length === 0) return
    try {
      await navigator.clipboard.writeText(emails.join('\n'))
      flashCopy('copied-batch')
    } catch {
      // clipboard unavailable
    }
  }

  const complete = (id: string) => {
    setDoneIds((prev) => {
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }

  const handleDone = (id: string) => {
    complete(id)
    setCursor((c) => Math.min(c + 1, queue.length - 1))
    setModalOpen(false)
  }

  // Send a reply as an in-thread outbox draft (Flow 2 picks it up and replies
  // in the same thread via reply_to_outlook_id).
  const sendReply = async (it: OverviewInboxItem) => {
    const d = getDraft(it)
    if (!it.email || !d.subject.trim() || !d.body.trim()) return
    setSendingId(it.id)
    try {
      await getOutreachService().createOutboxDraft({
        toAddress: it.email,
        subject: d.subject.trim(),
        body: toEmailHtml(d.body),
        threadId: it.threadId,
        creatorId: it.creatorId,
        replyToOutlookId: it.outlookEntryId ?? it.outlookMessageId ?? undefined,
        status: 'approved',
      })
      handleDone(it.id)
    } finally {
      setSendingId(null)
    }
  }

  const openRow = (i: number) => {
    setCursor(i)
    setModalOpen(true)
  }

  return (
    <section className="flex min-h-0 flex-col rounded-3xl border border-slate-100 bg-gradient-to-br from-slate-50/80 to-white/60 p-4 shadow-card backdrop-blur">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-violet-500" />
          <h2 className="text-base font-bold tracking-tight text-slate-900 font-extrabold">Your Inbox</h2>
          <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-600 border border-violet-100">
            {pending.length} pending
          </span>
        </div>

        <button
          type="button"
          onClick={copyAllEmails}
          disabled={pending.length === 0}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50 ${
            copyState === 'copied-batch'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-600'
              : 'border-slate-200 bg-white text-slate-600 hover:border-violet-300 hover:text-violet-600'
          }`}
        >
          <Copy className="h-3.5 w-3.5" />
          {copyState === 'copied-batch' ? `Copied ${pending.length} emails ✓` : `Copy ${pending.length === 1 ? 'email' : `all ${pending.length} emails`}`}
        </button>
      </div>

      {/* Filter pills */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {FILTER_DEFS.map((f) => {
          const count = pending.filter((it) => f.match(it.category)).length
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold tracking-tight transition-all shadow-sm ${
                filter === f.key
                  ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-blue-600/30 border border-blue-500'
                  : 'bg-white/80 text-slate-600 border border-slate-200 hover:bg-slate-100 hover:border-slate-300'
              }`}
            >
              {f.label}
              <span className={`text-[11px] font-bold ${filter === f.key ? 'text-white/90' : 'text-slate-400 font-extrabold'}`}>{count}</span>
            </button>
          )
        })}
      </div>

      {/* Queue — fixed summary rows (not clickable; Open-next-creator drives the flow) */}
      <ul className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
        {queue.map((it, i) => {
          const meta = STATUS_META[it.category]
          const isFocused = i === cursor
          return (
            <li key={it.id}>
              <div
                className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left shadow-sm transition-colors ${
                  isFocused
                    ? 'border-violet-300 bg-violet-50/60 ring-1 ring-violet-200'
                    : 'border-slate-100 bg-white/80'
                }`}
              >
                {/* Rank + avatar */}
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className={`w-4 text-center text-xs font-extrabold ${isFocused ? 'text-violet-500' : 'text-slate-300'}`}>{i + 1}</span>
                  <span className={`relative flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br text-xs font-extrabold text-white shadow-md ${it.avatarColor}`}>
                    {initials(it.user)}
                    {it.verified && (
                      <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white ring-2 ring-white">
                        <BadgeCheck className="h-3 w-3" />
                      </span>
                    )}
                  </span>
                </div>

                {/* Summary */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-extrabold text-slate-800 text-sm">{it.user}</p>
                    <span className="hidden truncate text-[11px] font-semibold text-slate-400 md:inline">{it.email}</span>
                    <span className="hidden rounded-full bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-500 lg:inline border border-slate-200">
                      {it.campaignLabel ?? it.campaign}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-slate-500 font-medium">{it.snippet}</p>
                </div>

                {/* Status + time */}
                <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tracking-tight ${meta.badge}`}>{meta.label}</span>
                  <span className="text-xs text-slate-400 font-semibold">{it.time}</span>
                </div>
              </div>
            </li>
          )
        })}
        {queue.length === 0 && (
          <li className="px-5 py-10 text-center text-sm text-slate-400 font-medium">
            {loading
              ? 'Loading inbox…'
              : pending.length === 0
                ? 'All caught up — nothing pending. 🎉'
                : 'No creators in this view.'}
          </li>
        )}
      </ul>

      {/* Footer */}
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={() => openRow(cursor)}
          disabled={!focused}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl border border-violet-200 bg-white/80 px-4 py-2.5 text-sm font-extrabold text-violet-600 shadow-sm transition-all hover:bg-violet-50/60 hover:border-violet-300 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white/80"
        >
          {!focused ? (
            <>All caught up ✓</>
          ) : (
            <>
              Open next creator
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onViewAllCreators}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-2xl border border-slate-200 bg-white/80 px-3.5 py-2.5 text-sm font-bold text-slate-500 shadow-sm transition hover:bg-slate-50 hover:border-slate-300"
        >
          Creators
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Reply modal */}
      {modalOpen && focused && (
        <ReplyModal
          it={focused}
          draft={getDraft(focused)}
          copied={copyState === 'copied'}
          sending={sendingId === focused.id}
          onDraft={(patch) => setDraft(focused, patch)}
          onTemplate={(key) => applyTemplate(focused, key)}
          onCopy={() => copyEmail(focused)}
          onSend={() => void sendReply(focused)}
          onDone={() => handleDone(focused.id)}
          onClose={() => setModalOpen(false)}
        />
      )}
    </section>
  )
}

function ReplyModal({
  it,
  draft,
  copied,
  sending,
  onDraft,
  onTemplate,
  onCopy,
  onSend,
  onDone,
  onClose,
}: {
  it: OverviewInboxItem
  draft: Draft
  copied: boolean
  sending: boolean
  onDraft: (patch: Partial<Draft>) => void
  onTemplate: (key: InboxCategory) => void
  onCopy: () => void
  onSend: () => void
  onDone: () => void
  onClose: () => void
}) {
  const meta = STATUS_META[it.category]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-lg rounded-3xl border border-slate-100 bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center gap-3">
          <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-extrabold text-white shadow-md ${it.avatarColor}`}>
            {initials(it.user)}
            {it.verified && (
              <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white ring-2 ring-white">
                <BadgeCheck className="h-3 w-3" />
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <strong className="truncate text-slate-900">{it.user}</strong>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${meta.badge}`}>{meta.label}</span>
            </div>
            <div className="truncate text-[12px] font-semibold text-slate-400">{it.email} · {it.campaignLabel ?? it.campaign}</div>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Template dropdown */}
        <label className="mt-4 block text-[11px] font-bold uppercase tracking-wide text-slate-400">Template</label>
        <select
          value={it.category}
          onChange={(e) => onTemplate(e.target.value as InboxCategory)}
          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] font-semibold text-slate-700 outline-none transition focus:border-violet-300"
        >
          {(Object.keys(EMAIL_TEMPLATES) as InboxCategory[]).map((key) => (
            <option key={key} value={key}>
              {CATEGORY_LABEL[key]} — {EMAIL_TEMPLATES[key].subject}
            </option>
          ))}
        </select>

        {/* Subject — stays as the thread subject */}
        <label className="mt-3 block text-[11px] font-bold uppercase tracking-wide text-slate-400">Subject (thread)</label>
        <input
          value={draft.subject}
          onChange={(e) => onDraft({ subject: e.target.value })}
          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] font-semibold text-slate-700 outline-none transition focus:border-violet-300 focus:bg-white"
        />

        {/* Body */}
        <label className="mt-3 block text-[11px] font-bold uppercase tracking-wide text-slate-400">Reply</label>
        <textarea
          rows={6}
          value={draft.body}
          onChange={(e) => onDraft({ body: e.target.value })}
          className="mt-1 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] font-medium text-slate-700 outline-none transition focus:border-violet-300 focus:bg-white"
        />

        {/* Footer */}
        <div className="mt-3 flex flex-col items-stretch justify-between gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-[13px] font-bold text-slate-500 transition hover:bg-slate-100"
          >
            Cancel
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCopy}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-extrabold transition ${
                copied ? 'border-emerald-300 bg-emerald-50 text-emerald-600' : 'border-slate-200 bg-white text-slate-600 hover:border-violet-300 hover:text-violet-600'
              }`}
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? 'Copied ✓' : 'Copy email'}
            </button>
            <button
              type="button"
              onClick={onSend}
              disabled={sending}
              className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-4 py-1.5 text-[13px] font-extrabold text-white shadow-sm transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {sending ? 'Sending…' : 'Send reply'}
            </button>
            <button
              type="button"
              onClick={onDone}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-[13px] font-extrabold text-slate-600 transition hover:border-slate-300 hover:text-slate-800"
            >
              <Check className="h-3.5 w-3.5" />
              Done & next
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
