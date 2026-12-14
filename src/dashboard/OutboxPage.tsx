import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import { toEmailHtml } from '../lib/email-html'
import type { CreatorRecord, OutboxItem, OutboxStatus } from '../types/outreach'

type FilterKey = 'all' | OutboxStatus

const STATUS_META: Record<OutboxStatus, { label: string; badge: string }> = {
  draft: { label: 'Draft', badge: 'bg-slate-100 text-slate-600' },
  approved: { label: 'Approved', badge: 'bg-blue-50 text-blue-600 ring-1 ring-inset ring-blue-100' },
  sending: { label: 'Sending', badge: 'bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-100' },
  sent: { label: 'Sent', badge: 'bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100' },
  failed: { label: 'Failed', badge: 'bg-red-50 text-red-600 ring-1 ring-inset ring-red-100' },
  cancelled: { label: 'Cancelled', badge: 'bg-slate-100 text-slate-400' },
}

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'approved', label: 'Approved' },
  { key: 'sending', label: 'Sending' },
  { key: 'sent', label: 'Sent' },
  { key: 'failed', label: 'Failed' },
]

function timeAgo(iso: string): string {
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

interface NewDraftForm {
  toAddress: string
  subject: string
  body: string
  approveDirectly: boolean
}

const EMPTY_FORM: NewDraftForm = { toAddress: '', subject: '', body: '', approveDirectly: false }

export function OutboxPage() {
  const [items, setItems] = useState<OutboxItem[]>([])
  const [filter, setFilter] = useState<FilterKey>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<NewDraftForm>(EMPTY_FORM)
  const [creatorSearch, setCreatorSearch] = useState('')
  const [creatorResults, setCreatorResults] = useState<CreatorRecord[]>([])
  const [selectedCreator, setSelectedCreator] = useState<CreatorRecord | null>(null)
  const [saving, setSaving] = useState(false)
  const [requeueBusy, setRequeueBusy] = useState(false)
  const [requeueMsg, setRequeueMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const rows = await getOutreachService().listOutbox()
      setItems(rows)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const runRequeueStuck = useCallback(async () => {
    setRequeueBusy(true)
    setRequeueMsg(null)
    setError(null)
    try {
      const n = await getOutreachService().requeueStaleOutbox(15)
      setRequeueMsg(n > 0 ? `Requeued ${n} stuck item${n === 1 ? '' : 's'} — they will be retried.` : 'No stuck items to requeue.')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRequeueBusy(false)
    }
  }, [load])

  const runAction = useCallback(
    async (id: string, action: 'approve' | 'cancel') => {
      setBusyId(id)
      setError(null)
      try {
        const service = getOutreachService()
        if (action === 'approve') await service.approveOutbox(id)
        else await service.cancelOutbox(id)
        await load()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusyId(null)
      }
    },
    [load],
  )

  const searchCreators = useCallback(async (q: string) => {
    setCreatorSearch(q)
    if (!q.trim()) {
      setCreatorResults([])
      return
    }
    const results = await getOutreachService().resolveCreators({ search: q, limit: 8 })
    setCreatorResults(results)
  }, [])

  useEffect(() => {
    if (!modalOpen) return
    const t = setTimeout(() => {
      void searchCreators(creatorSearch)
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creatorSearch, modalOpen])

  const saveDraft = async () => {
    if (!form.toAddress.trim() || !form.subject.trim() || !form.body.trim()) {
      setError('To address, subject and body are required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await getOutreachService().createOutboxDraft({
        toAddress: form.toAddress.trim(),
        subject: form.subject.trim(),
        body: toEmailHtml(form.body),
        creatorId: selectedCreator?.id,
        status: form.approveDirectly ? 'approved' : 'draft',
      })
      setModalOpen(false)
      setForm(EMPTY_FORM)
      setSelectedCreator(null)
      setCreatorSearch('')
      setCreatorResults([])
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const filtered = filter === 'all' ? items : items.filter((i) => i.status === filter)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900">Outbox</h2>
          <p className="text-sm text-slate-500 font-semibold">
            Approved replies are picked up by Power Automate Flow 2 and sent as in-thread replies.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void runRequeueStuck()}
            disabled={requeueBusy || loading}
            title="Requeue send stuck in Sending for more than 15 minutes"
            className="inline-flex items-center gap-2 rounded-2xl border border-amber-200 bg-white px-3.5 py-2.5 text-sm font-bold text-amber-600 transition hover:bg-amber-50 disabled:opacity-50"
          >
            {requeueBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            Retry stuck
          </button>
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-500/30 transition hover:opacity-95"
          >
            <Plus className="h-4 w-4" />
            New draft
          </button>
        </div>
      </div>

      {requeueMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
          {requeueMsg}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((f) => {
          const count =
            f.key === 'all' ? items.length : items.filter((i) => i.status === f.key).length
          const isActive = filter === f.key
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-500 border border-slate-200 hover:text-slate-800'
              }`}
            >
              {f.label}
              <span className={`rounded-full px-1.5 text-[10px] ${isActive ? 'bg-white/20' : 'bg-slate-100'}`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-col gap-2">
        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-3xl border border-slate-100 bg-white/70 p-10 text-sm font-semibold text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading outbox…
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-200 bg-white/50 p-10 text-center">
            <p className="text-sm font-semibold text-slate-400">
              {filter === 'all' ? 'No emails queued yet. Create a draft to get started.' : `No ${filter} items.`}
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const meta = STATUS_META[item.status]
            return (
              <div key={item.id} className="rounded-3xl border border-slate-100 bg-white/80 p-4 shadow-card backdrop-blur">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                      <p className="truncate text-[13px] font-extrabold text-slate-800">{item.subject}</p>
                    </div>
                    <p className="mt-0.5 truncate text-[12px] font-medium text-slate-500">
                      to <span className="font-bold text-slate-700">{item.toAddress}</span>
                      {item.ccAddress ? ` · cc ${item.ccAddress}` : ''}
                    </p>
                    {item.replyToOutlookId && (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-600 ring-1 ring-inset ring-violet-100">
                        <Send className="h-3 w-3" />
                        In-thread reply
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${meta.badge}`}>
                      {meta.label}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400">{timeAgo(item.createdAt)}</span>
                  </div>
                </div>

                <p className="mt-2 line-clamp-2 text-[13px] leading-snug text-slate-600">
                  {item.body}
                </p>

                {item.status === 'failed' && item.lastError && (
                  <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-600">
                    {item.lastError}
                  </p>
                )}
                {item.status === 'sent' && item.providerMessageId && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Sent {item.sentAt ? timeAgo(item.sentAt) : ''} · Outlook ID {item.providerMessageId.slice(0, 18)}…
                  </p>
                )}

                <div className="mt-3 flex items-center gap-2">
                  {(item.status === 'draft' || item.status === 'failed') && (
                    <button
                      onClick={() => runAction(item.id, 'approve')}
                      disabled={busyId === item.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1.5 text-[12px] font-extrabold text-white transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      {busyId === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      {item.status === 'failed' ? 'Retry' : 'Approve & queue'}
                    </button>
                  )}
                  {(item.status === 'draft' || item.status === 'approved' || item.status === 'failed') && (
                    <button
                      onClick={() => runAction(item.id, 'cancel')}
                      disabled={busyId === item.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-500 transition hover:text-red-600 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  )}
                  {item.status === 'sending' && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-amber-600">
                      <Clock className="h-3.5 w-3.5" />
                      Waiting for Flow 2…
                    </span>
                  )}
                  {item.status === 'cancelled' && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-400">
                      <RotateCcw className="h-3.5 w-3.5" />
                      Cancelled — not sent
                    </span>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-slate-100 bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900">
                <Pencil className="h-5 w-5 text-violet-500" />
                New outbox draft
              </h3>
              <button onClick={() => setModalOpen(false)} className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100">
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-extrabold text-slate-500">Recipient creator (optional)</label>
                <input
                  value={creatorSearch}
                  onChange={(e) => setCreatorSearch(e.target.value)}
                  placeholder="Search creators…"
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-violet-400 focus:bg-white"
                />
                {creatorResults.length > 0 && (
                  <div className="mt-1.5 max-h-40 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                    {creatorResults.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setSelectedCreator(c)
                          setCreatorResults([])
                          setForm((f) => ({ ...f, toAddress: c.email || f.toAddress }))
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-violet-50"
                      >
                        <span className="truncate font-bold text-slate-700">{c.email || `Creator #${c.id}`}</span>
                        <span className="shrink-0 text-[11px] text-slate-400">{c.tiktokLink ?? ''}</span>
                      </button>
                    ))}
                  </div>
                )}
                {selectedCreator && (
                  <div className="mt-1.5 flex items-center gap-2 rounded-xl bg-violet-50 px-3 py-1.5 text-[12px] font-bold text-violet-700">
                    <span className="h-2 w-2 rounded-full bg-violet-500" />
                    {selectedCreator.email}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-extrabold text-slate-500">To address</label>
                <input
                  value={form.toAddress}
                  onChange={(e) => setForm((f) => ({ ...f, toAddress: e.target.value }))}
                  placeholder="creator@example.com"
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-violet-400 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-extrabold text-slate-500">Subject</label>
                <input
                  value={form.subject}
                  onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                  placeholder="Re: …"
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-violet-400 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-extrabold text-slate-500">Body</label>
                <textarea
                  value={form.body}
                  onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                  rows={5}
                  placeholder="Write the reply…"
                  className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-violet-400 focus:bg-white"
                />
              </div>

              <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={form.approveDirectly}
                  onChange={(e) => setForm((f) => ({ ...f, approveDirectly: e.target.checked }))}
                  className="h-4 w-4 rounded accent-violet-500"
                />
                Queue for sending immediately (approve now)
              </label>

              <div className="mt-1 flex items-center justify-end gap-2">
                <button
                  onClick={() => setModalOpen(false)}
                  className="rounded-2xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void saveDraft()}
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-500/30 transition hover:opacity-95 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  Save draft
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}