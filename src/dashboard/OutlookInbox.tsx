import { useEffect, useState } from 'react'
import type { CompanyAuthState } from '../hooks/useCompanyAuth'
import { approveOutlookDraft, listOutlookDrafts, listOutlookMessages, readOutlookConversation, saveOutlookDraft, type OutlookDraft, type OutlookMessage } from '../services/outlookGraph'

const date = (value: string | number) => new Date(typeof value === 'number' ? value * 1000 : value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
const errorText = (e: unknown) => e instanceof Error ? e.message : 'Permintaan belum berhasil.'
const statusText: Record<string, string> = { draft: 'Menunggu pemeriksaan', sending: 'Pengiriman sedang diproses; cek Outlook', accepted: 'Diterima Microsoft untuk diproses', failed: 'Ditolak Microsoft', uncertain: 'Status belum pasti; cek Outlook sebelum mengulang' }
type Form = { messageId?: string; to: string; subject: string; body: string }
const button = 'rounded-lg border px-3 py-2 text-sm disabled:opacity-40'

export function OutlookInbox({ state, signOut }: { state: Extract<CompanyAuthState, { status: 'signed-in' }>; signOut: () => Promise<void> }) {
  const [view, setView] = useState<'inbox' | 'outbox'>('inbox')
  const [folder, setFolder] = useState('inbox')
  const [search, setSearch] = useState('')
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined])
  const cursor = cursors[cursors.length - 1]
  const [next, setNext] = useState<string | null>(null)
  const [messages, setMessages] = useState<OutlookMessage[]>([])
  const [selected, setSelected] = useState<OutlookMessage | null>(null)
  const [conversation, setConversation] = useState<OutlookMessage[]>([])
  const [drafts, setDrafts] = useState<OutlookDraft[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [review, setReview] = useState<OutlookDraft | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    if (!state.graphConnected) return
    const controller = new AbortController()
    setLoading(true); setError(''); setMessages([]); setSelected(null); setNext(null)
    const timer = window.setTimeout(() => {
      const load = view === 'inbox'
        ? listOutlookMessages(folder, search, cursor, controller.signal).then(page => { if (!controller.signal.aborted) { setMessages(page.messages); setNext(page.nextCursor) } })
        : listOutlookDrafts(controller.signal).then(rows => { if (!controller.signal.aborted) setDrafts(rows) })
      void load.catch(e => { if (!controller.signal.aborted) setError(errorText(e)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }, 250)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [state.graphConnected, view, folder, search, cursor, refresh])
  useEffect(() => {
    setConversation([]); setDetailError('')
    if (!selected) return
    const controller = new AbortController(); setDetailLoading(true)
    void readOutlookConversation(selected.id, controller.signal).then(rows => { if (!controller.signal.aborted) setConversation(rows) })
      .catch(e => { if (!controller.signal.aborted) setDetailError(errorText(e)) }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false) })
    return () => controller.abort()
  }, [selected])

  const startForm = (message?: OutlookMessage) => {
    setForm({ ...(message ? { messageId: message.id } : {}), to: message?.sender || '', subject: message?.subject || '', body: '' })
    setReview(null); setConfirmed(false); setError(''); setNotice('')
  }
  const save = async () => {
    if (!form || busy) return
    setBusy(true); setError('')
    try {
      const draft = await saveOutlookDraft(form.messageId ? { message_id: form.messageId, body: form.body } : { to: form.to, subject: form.subject, body: form.body }, state.csrfToken)
      setReview(draft); setForm(null); setConfirmed(false)
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  const send = async () => {
    if (!review || !confirmed || busy || !state.graphSendEnabled) return
    setBusy(true); setError('')
    try {
      const result = await approveOutlookDraft(review, state.csrfToken)
      setReview(null); setConfirmed(false); setView('outbox'); setRefresh(v => v + 1)
      setNotice(statusText[result.status] || result.status)
    } catch (e) { setError(errorText(e)); setRefresh(v => v + 1) } finally { setBusy(false) }
  }
  const logout = async () => { if (busy) return; try { await signOut() } catch (e) { setError(errorText(e)) } }
  return <main className="min-h-screen bg-[#f6f7f8] text-gray-900">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-white px-5 py-4">
      <div><p className="text-sm font-semibold text-[#1352BF]">Creator Outreach Hub</p><h1 className="text-xl font-semibold">Outlook Workspace</h1></div>
      <div className="flex items-center gap-4"><div className="text-right text-sm"><p className="font-semibold">{state.user.name}</p><p>{state.user.email}</p></div><button className={button} onClick={logout} disabled={busy}>Keluar</button></div>
    </header>
    <p className="border-b bg-blue-50 px-5 py-3 text-sm text-blue-900">Outlook langsung · Kotak email mengikuti akun yang masuk. Balasan dikirim setelah kamu memeriksa dan menekan Setujui & kirim.</p>
    {!state.graphConnected ? <section className="mx-auto mt-12 max-w-lg rounded-xl border bg-white p-6"><h2 className="text-xl font-semibold">Hubungkan akun Outlook</h2><p className="my-4 text-sm">Masuk kembali dengan Microsoft untuk memberi izin membaca dan mengirim email atas nama akunmu. Jika Microsoft meminta persetujuan IT, selesaikan melalui tim IT.</p><a className="font-semibold text-blue-700" href="/api/auth/microsoft">Masuk Microsoft & hubungkan Outlook →</a></section> : <>
      <nav className="flex flex-wrap gap-3 border-b bg-white px-5 py-3"><button className={button} onClick={() => setView('inbox')}>Inbox</button><button className={button} onClick={() => setView('outbox')}>Outbox & riwayat</button><button className={button} onClick={() => startForm()}>Email baru</button><button className={button} onClick={() => setRefresh(v => v + 1)} disabled={busy}>Muat ulang</button><a className={button} href="/api/auth/microsoft">Hubungkan ulang Outlook</a></nav>
      {error && <p role="alert" className="m-4 rounded-lg bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="m-4 rounded-lg bg-blue-50 p-4 text-sm text-blue-900">{notice}</p>}
      {view === 'inbox' ? <>
        <div className="flex flex-wrap gap-3 border-b bg-white p-4"><label className="text-sm">Folder<select className="ml-2 rounded border p-2" value={folder} onChange={e => { setFolder(e.target.value); setCursors([undefined]) }}><option value="inbox">Email masuk</option><option value="sentitems">Terkirim di Outlook</option></select></label><label className="min-w-56 flex-1 text-sm">Cari email<input className="ml-2 rounded border p-2" type="search" maxLength={160} placeholder="Subjek, pengirim, atau isi" value={search} onChange={e => { setSearch(e.target.value); setCursors([undefined]) }} /></label></div>
        <div className="grid lg:grid-cols-[360px_minmax(0,1fr)]">
          <section aria-label="Daftar email" className="border-r bg-white">
            {loading && <p role="status" className="p-5">Memuat email Outlook…</p>}
            {!loading && !error && !messages.length && <p className="p-5 text-sm">Tidak ada email yang cocok.</p>}
            {messages.map(m => <button key={m.id} className={`block w-full border-b p-4 text-left hover:bg-blue-50 ${m.id === selected?.id ? 'bg-blue-50' : ''}`} onClick={() => setSelected(m)}><time className="text-xs text-gray-500">{date(m.at)}</time><p className="truncate text-sm font-semibold">{m.subject || '(Tanpa subjek)'}</p><p className="truncate text-xs">{m.sender}</p><p className="mt-2 line-clamp-2 text-sm text-gray-500">{m.preview}</p></button>)}
            <div className="flex justify-between p-4"><button className={button} disabled={cursors.length === 1 || loading} onClick={() => setCursors(v => v.slice(0, -1))}>Sebelumnya</button><span className="p-2 text-sm">{cursors.length}</span><button className={button} disabled={!next || loading} onClick={() => { if (next) setCursors(v => [...v, next]) }}>Berikutnya</button></div>
          </section>
          <section aria-label="Percakapan email" className="min-w-0 p-5">
            {!selected && <p className="py-10 text-center text-sm text-gray-500">Pilih email untuk membaca percakapan.</p>}
            {selected && <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h2 className="break-words text-lg font-semibold">{selected.subject}</h2>{folder === 'inbox' && <button className={button} onClick={() => startForm(selected)}>Siapkan balasan</button>}</div>}
            {detailLoading && <p role="status">Memuat percakapan…</p>}
            {detailError && <p role="alert" className="text-red-700">{detailError}</p>}
            {conversation.map(m => <article key={m.id} className="mb-4 rounded-xl border bg-white p-4"><div className="flex flex-wrap justify-between gap-2 text-xs text-gray-500"><span>{m.sender}</span><time>{date(m.at)}</time></div><p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed">{m.body || m.preview}</p>{m.hasAttachments && <p className="mt-4 text-xs text-gray-500">Ada lampiran. Buka Outlook untuk melihatnya.</p>}{m.outlookLink && <a className="mt-3 inline-block text-sm font-semibold text-blue-700" href={m.outlookLink} target="_blank" rel="noopener noreferrer">Buka di Outlook ↗</a>}</article>)}
          </section>
        </div>
      </> : <section className="mx-auto max-w-5xl p-5"><h2 className="text-lg font-semibold">Draft & riwayat akunmu</h2><p className="mb-5 text-sm text-gray-600">Antrean ini khusus aplikasi ini. Status diterima Microsoft belum berarti email sudah sampai ke penerima.</p>{loading && <p role="status">Memuat Outbox…</p>}{!loading && !error && !drafts.length && <p>Belum ada draft.</p>}{drafts.map(d => <article key={d.id} className="mb-3 rounded-xl border bg-white p-4"><p className="text-xs text-gray-500">{date(d.createdAt)} · {statusText[d.status] || d.status}</p><h3 className="mt-2 font-semibold">{d.subject}</h3><p className="break-all text-sm">Kepada: {d.to}</p><p className="mt-3 whitespace-pre-wrap text-sm">{d.body}</p>{d.status === 'draft' && <button className={`${button} mt-4`} onClick={() => { setReview(d); setConfirmed(false); setForm(null) }}>Periksa sebelum kirim</button>}</article>)}</section>}
    </>}
    {(form || review) && <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4"><section role="dialog" aria-modal="true" aria-labelledby="compose-heading" className="mx-auto my-8 max-w-2xl rounded-2xl bg-white p-6 shadow-xl"><h2 id="compose-heading" className="text-xl font-semibold">{review ? 'Periksa balasan sebelum dikirim' : 'Siapkan draft'}</h2>
      {form && <><p className="my-3 text-sm text-gray-600">Draft belum dikirim. Kamu akan melihat penerima dan isi final sebelum menyetujui.</p>{!form.messageId && <><label className="mt-3 block text-sm">Kepada<input className="mt-1 block w-full rounded border p-2" type="email" maxLength={254} value={form.to} onChange={e => setForm({ ...form, to: e.target.value })} /></label><label className="mt-3 block text-sm">Subjek<input className="mt-1 block w-full rounded border p-2" maxLength={500} value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} /></label></>}{form.messageId && <p className="my-3 text-sm">Balasan untuk: {form.subject}. Penerima akan diperiksa langsung dari email Outlook.</p>}<button className={`${button} my-3`} onClick={() => setForm({ ...form, body: 'Hi,\n\nThank you for your message.\n\nBest regards,\n' + state.user.name })}>Gunakan template sapaan</button><label className="block text-sm">Isi balasan<textarea className="mt-1 min-h-64 w-full rounded border p-3" maxLength={12000} value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} /></label><p className="mt-2 text-xs text-gray-500">Bantuan AI belum diaktifkan pada sambungan Outlook ini. Draft dapat kamu tulis dan periksa sendiri.</p><button className={`${button} mt-4 bg-blue-700 text-white`} disabled={busy || !form.body.trim()} onClick={() => void save()}>{busy ? 'Menyimpan…' : 'Simpan & periksa draft'}</button></>}
      {review && <><p className="mt-4 break-all text-sm"><strong>Dari:</strong> {state.user.email}</p><p className="mt-2 break-all text-sm"><strong>Kepada:</strong> {review.to}</p><p className="mt-2 text-sm"><strong>Subjek:</strong> {review.subject}</p><pre className="my-5 whitespace-pre-wrap break-words rounded border bg-gray-50 p-4 font-sans text-sm">{review.body}</pre><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} />Saya sudah memeriksa akun pengirim, penerima, dan isi email.</label><button className={`${button} mt-4 bg-blue-700 text-white`} disabled={!confirmed || busy || !state.graphSendEnabled} onClick={() => void send()}>{busy ? 'Memproses…' : 'Setujui & kirim lewat Outlook'}</button></>}
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}<button className={`${button} ml-3 mt-4`} disabled={busy} onClick={() => { setForm(null); setReview(null); setConfirmed(false) }}>Tutup</button>
    </section></div>}
  </main>
}
