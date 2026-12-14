import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, UploadCloud } from 'lucide-react'
import { parseCSV } from '../lib/csv'
import { messageHashOf, normalizeEmail } from '../lib/email'
import { getOutreachService } from '../services/outreach.service'
import type { CreatorRecord, ImportAnalysis, ImportBatch, Message } from '../types/outreach'

type PreviewRow = {
  key: string
  row: number
  email: string
  subject: string
  body: string
  direction: 'inbound' | 'outbound'
  receivedAt: string
  matchStatus: 'matched' | 'unmatched' | 'ambiguous'
  creatorId?: string
  isDuplicate: boolean
  error?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Clearly-labeled TEST fixture — never presented as real business data. */
const SAMPLE_CSV = `sender_email,subject,message,received_at,direction
alice@example.com,Re: Collaboration inquiry,"I'm interested in collaborating. please send me the product list.",2026-10-02T09:12:00Z,inbound
new.creator@example.com,Partnership question,Hi! What are your paid sponsorship rates?,2026-10-02T10:00:00Z,inbound
alice@example.com,Re: Collaboration inquiry,"please send me the product list.",2026-10-02T09:12:00Z,inbound
unknown@nowhere.io,Sample request,Can you send me a free sample to try?,2026-10-02T11:00:00Z,inbound
`

function headerIndex(headers: string[], matcher: (h: string) => boolean): number {
  return headers.findIndex((h) => matcher(h.trim().toLowerCase()))
}

export function ImportPage() {
  const [preview, setPreview] = useState<PreviewRow[] | null>(null)
  const [summary, setSummary] = useState<ImportAnalysis | null>(null)
  const [result, setResult] = useState<ImportBatch | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [creators, setCreators] = useState<CreatorRecord[]>([])
  const [messages, setMessages] = useState<Message[]>([])

  useEffect(() => {
    let active = true
    ;(async () => {
      const service = getOutreachService()
      const [cs, ms] = await Promise.all([service.resolveCreators({ limit: 1000 }), service.listMessages({})])
      if (active) {
        setCreators(cs)
        setMessages(ms)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const creatorByNormalized = new Map<string, CreatorRecord[]>()
  for (const c of creators) {
    const key = normalizeEmail(c.normalizedEmail ?? c.email)
    if (!key) continue
    const arr = creatorByNormalized.get(key) ?? []
    arr.push(c)
    creatorByNormalized.set(key, arr)
  }

  const existingHashes = new Set(messages.map((m) => m.messageHash).filter(Boolean))

  async function analyzeText(text: string, filename: string) {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const rows = parseCSV(text)
      if (rows.length === 0) {
        setError('The file appears to be empty.')
        return
      }

      const headers = rows[0]
      const iEmail = headerIndex(headers, (h) => h.includes('email') || h === 'from')
      const iSubject = headerIndex(headers, (h) => h.includes('subject'))
      const iBody = headerIndex(headers, (h) => h.includes('body') || h.includes('message') || h.includes('content') || h.includes('text'))
      const iDate = headerIndex(headers, (h) => h.includes('date') || h.includes('received') || h.includes('sent') || h.includes('time'))
      const iDir = headerIndex(headers, (h) => h.includes('direction') || h.includes('type'))

      const hasHeader = iEmail >= 0 || iBody >= 0 || iSubject >= 0
      const dataRows = hasHeader ? rows.slice(1) : rows
      const colEmail = hasHeader ? iEmail : 0
      const colSubject = hasHeader ? iSubject : 1
      const colBody = hasHeader ? iBody : 2
      const colDate = hasHeader ? iDate : -1
      const colDir = hasHeader ? iDir : -1

      const parsed: PreviewRow[] = []
      const errors: ImportAnalysis['errors'] = []

      for (let r = 0; r < dataRows.length; r++) {
        const row = dataRows[r]
        const rowNumber = hasHeader ? r + 2 : r + 1
        const email = normalizeEmail(row[colEmail])
        const subject = (row[colSubject] ?? '').trim()
        const body = (row[colBody] ?? '').trim()
        const receivedAtRaw = colDate >= 0 ? (row[colDate] ?? '').trim() : ''
        const directionRaw = colDir >= 0 ? (row[colDir] ?? '').trim().toLowerCase() : ''
        const direction = directionRaw === 'outbound' ? 'outbound' : 'inbound'
        const receivedAt = receivedAtRaw || new Date().toISOString()

        const rowError = (field: string, message: string) => {
          const idx = errors.findIndex((e) => e.row === rowNumber)
          if (idx >= 0) errors[idx] = { row: rowNumber, field, message: `${errors[idx].message} ${message}`.trim() }
          else errors.push({ row: rowNumber, field, message })
        }

        if (!email) rowError('email', 'Missing sender email.')
        else if (!EMAIL_RE.test(email)) rowError('email', 'Invalid email address.')
        if (!body) rowError('body', 'Missing message body.')

        const hash = messageHashOf(email, subject, body)
        const isDuplicate = existingHashes.has(hash) || parsed.some((p) => !p.error && messageHashOf(p.email, p.subject, p.body) === hash)

        let matchStatus: PreviewRow['matchStatus'] = 'unmatched'
        let creatorId: string | undefined
        if (email) {
          const matches = creatorByNormalized.get(email) ?? []
          if (matches.length === 1) {
            matchStatus = 'matched'
            creatorId = matches[0].id
          } else if (matches.length > 1) {
            matchStatus = 'ambiguous'
          }
        }

        parsed.push({
          key: `${rowNumber}-${email}`,
          row: rowNumber,
          email: email || '—',
          subject,
          body,
          direction,
          receivedAt,
          matchStatus,
          creatorId,
          isDuplicate,
          error: errors.find((e) => e.row === rowNumber)?.message,
        })
      }

      const valid = parsed.filter((p) => !p.error && !p.isDuplicate)
      setSummary({
        total: parsed.length,
        valid: valid.length,
        errors,
        duplicateCount: parsed.filter((p) => p.isDuplicate).length,
        matchedCount: valid.filter((p) => p.matchStatus === 'matched').length,
        unmatchedCount: valid.filter((p) => p.matchStatus === 'unmatched').length,
        ambiguousCount: valid.filter((p) => p.matchStatus === 'ambiguous').length,
      })
      setPreview(parsed)
      setLastFilename(filename)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to parse CSV.')
    } finally {
      setBusy(false)
    }
  }

  const [lastFilename, setLastFilename] = useState('')

  async function handleFile(file: File) {
    setBusy(true)
    try {
      const text = await file.text()
      await analyzeText(text, file.name)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to read file.')
      setBusy(false)
    }
  }

  async function doImport() {
    if (!preview || !summary) return
    setBusy(true)
    setError(null)
    try {
      const valid = preview.filter((p) => !p.error && !p.isDuplicate)
      const messagesInput = valid.map((p) => ({
        direction: p.direction,
        fromAddress: p.email === '—' ? undefined : p.email,
        subject: p.subject,
        body: p.body,
        receivedAt: p.receivedAt,
        sentAt: p.receivedAt,
        source: 'csv',
        matchStatus: p.matchStatus,
        creatorId: p.creatorId,
        messageHash: messageHashOf(p.email, p.subject, p.body),
      }))
      const batch = await getOutreachService().importMessages({ filename: lastFilename || 'import.csv', kind: 'csv', messages: messagesInput })
      setResult(batch)
      // Refresh known messages so future duplicate detection sees the new rows.
      setMessages(await getOutreachService().listMessages({}))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Import email messages</h2>
        <p className="text-sm font-semibold text-slate-500">
          Upload a CSV of creator messages. Records are previewed and validated before anything is stored.
        </p>
      </div>

      {/* Upload zone */}
      <div className="rounded-2xl border border-slate-100 bg-white/80 p-4 shadow-card backdrop-blur">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-violet-200 bg-violet-50/40 px-6 py-8 text-center transition hover:border-violet-300 hover:bg-violet-50/70">
          <FileUp className="h-8 w-8 text-violet-500" />
          <span className="text-sm font-extrabold text-slate-700">Choose a CSV file</span>
          <span className="text-xs font-semibold text-slate-400">Columns: sender_email, subject, message, received_at, direction</span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleFile(f)
            }}
          />
        </label>

        <button
          type="button"
          disabled={busy}
          onClick={() => void analyzeText(SAMPLE_CSV, 'sample-test-data.csv')}
          className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-500 transition hover:bg-slate-50 disabled:opacity-50"
        >
          <UploadCloud className="h-3.5 w-3.5" /> Load sample CSV (TEST DATA)
        </button>
      </div>

      {busy && (
        <div className="flex items-center gap-2 text-sm font-bold text-violet-600">
          <Loader2 className="h-4 w-4 animate-spin" /> Processing…
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-100 bg-red-50 p-3 text-sm font-semibold text-red-600">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {summary && preview && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <SummaryCard label="Total rows" value={summary.total} tone="neutral" />
            <SummaryCard label="Valid" value={summary.valid} tone="positive" />
            <SummaryCard label="Matched" value={summary.matchedCount} tone="positive" />
            <SummaryCard label="Unmatched" value={summary.unmatchedCount} tone="warning" />
            <SummaryCard label="Ambiguous" value={summary.ambiguousCount} tone="warning" />
            <SummaryCard label="Duplicates" value={summary.duplicateCount} tone="negative" />
          </div>

          {/* Preview table */}
          <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white/80 shadow-card backdrop-blur">
            <div className="max-h-[46vh] overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wide text-slate-400">
                    <th className="px-3 py-2 font-extrabold">Row</th>
                    <th className="px-3 py-2 font-extrabold">From</th>
                    <th className="px-3 py-2 font-extrabold">Subject</th>
                    <th className="px-3 py-2 font-extrabold">Match</th>
                    <th className="px-3 py-2 font-extrabold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((p) => (
                    <tr key={p.key} className="border-b border-slate-50 last:border-0">
                      <td className="px-3 py-2 text-slate-400">#{p.row}</td>
                      <td className="px-3 py-2 font-semibold text-slate-700">{p.email}</td>
                      <td className="max-w-[220px] truncate px-3 py-2 text-slate-600">{p.subject || '—'}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                            p.matchStatus === 'matched'
                              ? 'bg-emerald-50 text-emerald-600'
                              : p.matchStatus === 'ambiguous'
                                ? 'bg-amber-50 text-amber-600'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {p.matchStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs font-bold">
                        {p.error ? (
                          <span className="text-red-500" title={p.error}>{p.error}</span>
                        ) : p.isDuplicate ? (
                          <span className="text-orange-500">Duplicate</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" /> OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={busy || summary.valid === 0}
              onClick={() => void doImport()}
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-500/30 transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
              Import {summary.valid} valid message{summary.valid === 1 ? '' : 's'}
            </button>
          </div>
        </>
      )}

      {result && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-700">
          Imported {result.summary?.inserted ?? 0} messages · skipped {result.summary?.duplicatesSkipped ?? 0} duplicates
          ({result.filename}) — <span className="font-extrabold">test data for local development only.</span>
        </div>
      )}
    </div>
  )
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone: 'neutral' | 'positive' | 'warning' | 'negative' }) {
  const toneCls =
    tone === 'positive'
      ? 'text-emerald-600'
      : tone === 'warning'
        ? 'text-amber-600'
        : tone === 'negative'
          ? 'text-red-600'
          : 'text-slate-700'
  return (
    <div className="rounded-2xl border border-slate-100 bg-white/80 p-3 shadow-sm backdrop-blur">
      <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-0.5 text-2xl font-extrabold ${toneCls}`}>{value}</p>
    </div>
  )
}
