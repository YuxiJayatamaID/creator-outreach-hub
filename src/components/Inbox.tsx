import { useCallback, useEffect, useState } from 'react'
import type { ID } from '../types'
import {
  getCreatorContext,
  INBOX_BUCKETS,
  isPaidDeclined,
  markPaidDeclined,
} from '../services/api'
import type { CreatorContext, InboxBucket, InboxRow } from '../services/api'
import { Avatar } from './charts'

function fmtTime(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  if (diff < 3600000) return `${Math.max(1, Math.round(diff / 60000))}m ago`
  if (diff < 86400000) return `${Math.round(diff / 3600000)}h ago`
  return d.toLocaleDateString()
}

interface ReplyPanelProps {
  row: InboxRow
  remaining: number
  onClose: () => void
  onSent: (creatorId: ID) => void
}

const DECLINE_TEMPLATE =
  'Hi! Thank you for your interest and for sharing your rates. ' +
  'We currently work on product-exchange and CPS (commission-based) collaborations, ' +
  'so we are not able to proceed with a fixed-fee partnership at this time. ' +
  'We will keep you in mind for future opportunities. Wishing you all the best!'

function ReplyPanel({ row, remaining, onClose, onSent }: ReplyPanelProps) {
  const [ctx, setCtx] = useState<CreatorContext | null>(null)
  const [draft, setDraft] = useState(row.isPaid ? DECLINE_TEMPLATE : '')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let alive = true
    getCreatorContext(row.creatorId).then((c) => { if (alive) setCtx(c) })
    return () => { alive = false }
  }, [row.creatorId])

  const send = useCallback(() => {
    setSending(true)
    setTimeout(() => {
      if (row.isPaid) markPaidDeclined(row.creatorId)
      onSent(row.creatorId)
    }, 350)
  }, [row, onSent])

  const isDeclined = isPaidDeclined(row.creatorId)

  return (
    <div className="reply-overlay" onClick={onClose}>
      <div className="reply-panel" onClick={(e) => e.stopPropagation()}>
        <header className="reply-head">
          <div className="reply-creator">
            <Avatar name={row.username} size={36} />
            <div>
              <strong>{row.username}</strong>
              <div className="muted mono">{row.email}</div>
            </div>
          </div>
          <div className="reply-meta">
            <span className={`badge badge-${row.tone}`}>{row.status}</span>
            <button type="button" className="reply-close" onClick={onClose}>✕</button>
          </div>
        </header>

        <div className="reply-context">
          {ctx && ctx.messages.length === 0 && <div className="empty-inline">No past messages for this creator yet.</div>}
          {ctx?.messages.map((m, i) => (
            <div key={i} className={`msg-bubble ${m.direction === 'inbound' ? 'in' : 'out'}`}>
              <div className="msg-meta">{m.direction === 'inbound' ? `${row.username} replied` : 'You sent'} · {fmtTime(m.at)}</div>
              <div className="msg-body">{m.body}</div>
            </div>
          ))}
        </div>

        <div className="reply-composer">
          <textarea className="reply-textarea" placeholder={row.isPaid ? 'Send a polite decline…' : 'Write your reply…'} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="reply-tools">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            {remaining > 1 && (
              <button type="button" className="btn btn-ghost" disabled={sending} onClick={send}>{row.isPaid ? 'Send decline & Next' : 'Reply & Next'}</button>
            )}
            <button type="button" className="btn" disabled={sending || isDeclined} onClick={send}>{sending ? 'Sending…' : row.isPaid ? 'Send decline' : 'Send reply'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Inbox({ rows, countBy }: { rows: InboxRow[]; countBy: Record<InboxBucket, number> }) {
  const [bucket, setBucket] = useState<InboxBucket>('all')
  const [openIndex, setOpenIndex] = useState<number | null>(null)

  const filtered = bucket === 'all' ? rows : rows.filter((r) => r.buckets.includes(bucket))
  const activeRow = openIndex !== null ? filtered[openIndex] ?? null : null
  const remaining = filtered.length - (openIndex ?? 0) - 1

  const handleSent = useCallback(() => {
    const next = (openIndex ?? 0) + 1
    if (next < filtered.length) setOpenIndex(next)
    else setOpenIndex(null)
  }, [openIndex, filtered.length])

  return (
    <section className="ov-section inbox">
      <header className="ov-section-head">
        <div>
          <h3 className="ov-section-title">Your Inbox</h3>
          <div className="ov-section-sub">Every creator that needs an action, in one place.</div>
        </div>
        <span className="section-count">{filtered.length} active</span>
      </header>

      <div className="inbox-tabs">
        {INBOX_BUCKETS.map((b) => (
          <button key={b.key} type="button" className={`inbox-tab ${bucket === b.key ? 'active' : ''}`} onClick={() => { setBucket(b.key); setOpenIndex(null) }}>
            {b.label}
            <span className="inbox-tab-count">{countBy[b.key] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="inbox-list">
        {filtered.length === 0 && <div className="empty-inline">Nothing here right now.</div>}
        {filtered.map((row, i) => (
          <div key={String(row.creatorId)} className={`inbox-item ${openIndex === i ? 'open' : ''} ${row.declined ? 'declined' : ''}`}>
            <Avatar name={row.username} />
            <div className="inbox-main">
              <div className="inbox-topline">
                <strong className="inbox-username">{row.username}</strong>
                <span className="inbox-campaign muted">{row.campaignName}</span>
              </div>
              <div className="inbox-preview">{row.preview}</div>
            </div>
            <div className="inbox-meta">
              <span className={`badge badge-${row.tone}`}>{row.status}</span>
              <span className="inbox-when muted">{fmtTime(row.lastActivity)}</span>
            </div>
            <div className="inbox-actions">
              <button type="button" className={`btn btn-mini ${row.declined ? 'btn-ghost' : ''}`} disabled={row.declined} onClick={() => setOpenIndex(i)}>
                {row.actionLabel}
              </button>
            </div>
          </div>
        ))}
      </div>

      {activeRow && (
        <ReplyPanel row={activeRow} remaining={Math.max(0, remaining)} onClose={() => setOpenIndex(null)} onSent={handleSent} />
      )}
    </section>
  )
}