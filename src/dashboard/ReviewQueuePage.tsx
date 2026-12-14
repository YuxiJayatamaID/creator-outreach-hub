import { useEffect, useMemo, useState } from 'react'
import { Check, ClipboardCheck, Loader2, ShieldAlert, X } from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import type { ClassificationCandidate, Message, WorkflowType } from '../types/outreach'
import { PAID_STAGES, SAMPLE_STAGES } from '../types/outreach'

export function ReviewQueuePage() {
  const [candidates, setCandidates] = useState<ClassificationCandidate[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editFor, setEditFor] = useState<string | null>(null)
  const [correctedStatus, setCorrectedStatus] = useState<string>('')
  const [error, setError] = useState<string | null>(null)

  const reload = async () => {
    const service = getOutreachService()
    const [cands, msgs] = await Promise.all([
      service.listCandidates({ decision: 'pending' }),
      service.listMessages({}),
    ])
    setCandidates(cands)
    setMessages(msgs)
    if (!cands.some((c) => c.id === selectedId)) setSelectedId(cands[0]?.id ?? null)
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const messageById = useMemo(() => {
    const m = new Map<string, Message>()
    for (const msg of messages) m.set(msg.id, msg)
    return m
  }, [messages])

  const selected = candidates.find((c) => c.id === selectedId) ?? null
  const selectedMessage = selected ? messageById.get(selected.messageId) ?? null : null

  async function decide(candidateId: string, decision: 'confirmed' | 'rejected', opts?: { correctedStatus?: string }) {
    setBusy(true)
    setError(null)
    try {
      await getOutreachService().decideCandidate(candidateId, decision, opts?.correctedStatus ? { correctedStatus: opts.correctedStatus } : undefined)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed.')
    } finally {
      setBusy(false)
      setEditFor(null)
      setCorrectedStatus('')
    }
  }

  const stagesFor = (wf?: WorkflowType): string[] => (wf === 'paid' ? [...PAID_STAGES] : [...SAMPLE_STAGES])

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Review queue</h2>
        <p className="text-sm font-semibold text-slate-500">
          {candidates.length} pending proposal{candidates.length === 1 ? '' : 's'}. Approving is explicit and records a workflow status change — Sample and Paid stay independent.
        </p>
      </div>

      {error && <div className="rounded-2xl border border-red-100 bg-red-50 p-3 text-sm font-semibold text-red-600">{error}</div>}

      {candidates.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-100 bg-white/70 p-12 text-center">
          <ClipboardCheck className="h-10 w-10 text-slate-300" />
          <p className="text-sm font-bold text-slate-600">No pending proposals.</p>
          <p className="text-sm text-slate-400">Run the mock classifier on a message in the Inbox to create proposals.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Queue list */}
          <div className="lg:col-span-4">
            <div className="rounded-2xl border border-slate-100 bg-white/80 shadow-card backdrop-blur">
              <div className="max-h-[70vh] overflow-y-auto p-2">
                {candidates.map((c) => {
                  const msg = messageById.get(c.messageId)
                  const active = c.id === selectedId
                  return (
                    <button
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      className={`w-full rounded-xl p-3 text-left transition ${active ? 'bg-violet-50 ring-1 ring-violet-200' : 'hover:bg-slate-50'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-extrabold text-slate-800">{c.intent ?? c.workflow ?? 'Proposal'}</span>
                        <span className="shrink-0 text-[11px] font-extrabold text-slate-500">{Math.round(c.confidence * 100)}%</span>
                      </div>
                      <p className="mt-0.5 truncate text-xs font-semibold text-slate-500">{msg?.subject ?? '—'}</p>
                      <div className="mt-1 flex items-center gap-1.5">
                        {c.needsReview && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-600">
                            <ShieldAlert className="h-3 w-3" /> Needs review
                          </span>
                        )}
                        {c.workflow && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">{c.workflow}</span>}
                        {c.proposedStatus && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">{c.proposedStatus}</span>}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Detail */}
          <div className="lg:col-span-8">
            {!selected ? null : (
              <div className="rounded-2xl border border-slate-100 bg-white/80 p-4 shadow-card backdrop-blur">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">{selected.intent ?? 'Proposal'}</h3>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500">
                      {selected.workflow ? `${selected.workflow} workflow` : 'No workflow'} · proposed status:{' '}
                      {selected.proposedStatus ?? '—'}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${selected.needsReview ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}
                  >
                    {selected.needsReview ? 'Needs review' : 'Proposal'}
                  </span>
                </div>

                {/* Confidence */}
                <div className="mt-3">
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                    <span>Confidence</span>
                    <span>{Math.round(selected.confidence * 100)}%</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full bg-gradient-to-r from-violet-400 to-fuchsia-500" style={{ width: `${selected.confidence * 100}%` }} />
                  </div>
                </div>

                {/* Evidence */}
                <div className="mt-4 rounded-2xl border border-violet-100 bg-violet-50/50 p-3">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-violet-500">Evidence quote</p>
                  <p className="mt-1 text-sm italic text-slate-700">
                    {selected.evidenceText ? `“${selected.evidenceText}”` : '—'}
                  </p>
                  {selected.reason && <p className="mt-1 text-xs font-semibold text-slate-500">Reason: {selected.reason}</p>}
                  {selected.explanation && <p className="mt-1 text-xs text-slate-500">{selected.explanation}</p>}
                  {selected.suggestedNextAction && (
                    <p className="mt-1 text-xs font-bold text-slate-600">Next action: {selected.suggestedNextAction}</p>
                  )}
                  {selected.questions && selected.questions.length > 0 && (
                    <div className="mt-2">
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Questions / missing info</p>
                      <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">
                        {selected.questions.map((q, i) => (
                          <li key={i}>{q}</li>
                        ))}
                        {selected.missingInfo?.map((m, i) => (
                          <li key={`mi-${i}`} className="text-amber-600">{m} (missing)</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Original message */}
                {selectedMessage && (
                  <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Original message</p>
                      <span className="text-[11px] font-bold text-slate-400">
                        {selectedMessage.fromAddress ?? '—'} · {new Date(selectedMessage.receivedAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-extrabold text-slate-800">{selectedMessage.subject}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{selectedMessage.body}</p>
                  </div>
                )}

                {/* Decision controls */}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {editFor === selected.id ? (
                    <>
                      <select
                        value={correctedStatus}
                        onChange={(e) => setCorrectedStatus(e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 outline-none"
                      >
                        <option value="">Select corrected status…</option>
                        {stagesFor(selected.workflow).map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                      <button
                        onClick={() => void decide(selected.id, 'confirmed', { correctedStatus: correctedStatus || undefined })}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-extrabold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" /> Approve as {correctedStatus || '(unchanged)'}
                      </button>
                      <button
                        onClick={() => {
                          setEditFor(null)
                          setCorrectedStatus('')
                        }}
                        className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-500"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => void decide(selected.id, 'rejected')}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-extrabold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        <X className="h-4 w-4" /> Reject
                      </button>
                      <button
                        onClick={() => void decide(selected.id, 'confirmed')}
                        disabled={busy || (selected.needsReview && !selected.proposedStatus)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-extrabold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                        title={selected.needsReview && !selected.proposedStatus ? 'Correct the status before approving.' : 'Approve proposal'}
                      >
                        <Check className="h-4 w-4" /> Approve
                      </button>
                      <button
                        onClick={() => {
                          setEditFor(selected.id)
                          setCorrectedStatus(selected.proposedStatus ?? '')
                        }}
                        className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 transition hover:bg-slate-50"
                      >
                        Edit / correct
                      </button>
                    </>
                  )}
                  {busy && <Loader2 className="h-4 w-4 animate-spin text-violet-500" />}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
