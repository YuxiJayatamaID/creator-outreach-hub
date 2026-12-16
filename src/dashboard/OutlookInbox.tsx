import { useEffect, useState } from 'react'
import type { CompanyAuthState } from '../hooks/useCompanyAuth'
import { approveOutlookDraft, listOutlookDrafts, listOutlookMessages, readOutlookConversation, saveOutlookDraft, type OutlookDraft, type OutlookMessage } from '../services/outlookGraph'
import { OutlookDraftEditor, type OutlookComposeForm } from './OutlookDraftEditor'

const date = (value: string | number) => new Date(typeof value === 'number' ? value * 1000 : value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
const errorText = (e: unknown) => e instanceof Error ? e.message : 'Permintaan belum berhasil.'
const statusText: Record<string, string> = { draft: 'Menunggu pemeriksaan', sending: 'Pengiriman sedang diproses; cek Outlook', accepted: 'Diterima Microsoft untuk diproses', failed: 'Ditolak Microsoft', uncertain: 'Status belum pasti; cek Outlook sebelum mengulang' }
type Form = OutlookComposeForm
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
  const [lastSubmitted, setLastSubmitted] = useState<OutlookDraft | null>(null)

  const openFolder = (nextFolder: string, nextSearch = '') => {
    if (busy) return
    setView('inbox'); setFolder(nextFolder); setSearch(nextSearch); setCursors([undefined])
    setSelected(null); setConversation([]); setMessages([]); setForm(null); setReview(null)
    setConfirmed(false); setError(''); setDetailError(''); setRefresh(v => v + 1)
  }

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
  useEffect(() => {
    setForm(current => current?.messageId && current.messageId !== selected?.id ? null : current)
  }, [selected?.id])

  const startForm = (message?: OutlookMessage) => {
    if (message && form?.messageId === message.id) return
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
      setLastSubmitted(result)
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
      <nav aria-label="Navigasi email" className="flex flex-wrap gap-3 border-b bg-white px-5 py-3"><button className={`${button} ${view === 'inbox' && folder === 'inbox' ? 'border-blue-600 bg-blue-50 font-semibold text-blue-800' : ''}`} aria-pressed={view === 'inbox' && folder === 'inbox'} onClick={() => openFolder('inbox')} disabled={busy}>Inbox · Email masuk</button><button className={`${button} ${view === 'inbox' && folder === 'sentitems' ? 'border-blue-600 bg-blue-50 font-semibold text-blue-800' : ''}`} aria-pressed={view === 'inbox' && folder === 'sentitems'} onClick={() => openFolder('sentitems')} disabled={busy}>Terkirim di Outlook</button><button className={`${button} ${view === 'outbox' ? 'border-blue-600 bg-blue-50 font-semibold text-blue-800' : ''}`} aria-pressed={view === 'outbox'} onClick={() => { setView('outbox'); setForm(null) }} disabled={busy}>Draft & riwayat</button><button className={button} onClick={() => startForm()} disabled={busy}>Email baru</button><button className={button} onClick={() => setRefresh(v => v + 1)} disabled={busy}>Muat ulang</button><a className={button} href="/api/auth/microsoft">Hubungkan ulang Outlook</a></nav>
      <p className="border-b bg-white px-5 py-3 text-sm text-gray-600">Alur balas: <strong>1. Pilih email masuk</strong> → <strong>2. Tulis balasan</strong> → <strong>3. Periksa & kirim</strong> → <strong>4. Cek Terkirim Outlook</strong></p>
      {error && <p role="alert" className="m-4 rounded-lg bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="m-4 rounded-lg bg-blue-50 p-4 text-sm text-blue-900">{notice}</p>}
      {lastSubmitted && <div className="mx-4 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-white p-4"><p className="text-sm">Cocokkan penerima, waktu, dan isi balasan di folder Terkirim sebelum mengulang pengiriman.</p><button className="rounded-lg bg-[#1352BF] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" onClick={() => openFolder('sentitems', lastSubmitted.subject)} disabled={busy}>Cek email ini di Terkirim Outlook</button></div>}
      {view === 'inbox' ? <>
        <div className="flex flex-wrap gap-3 border-b bg-white p-4"><h2 className="py-2 text-base font-semibold">{folder === 'inbox' ? 'Email masuk' : 'Terkirim di Outlook'}</h2><label className="min-w-56 flex-1 text-sm">Cari email<input className="ml-2 rounded border p-2" type="search" maxLength={160} placeholder="Subjek, pengirim, atau isi" value={search} onChange={e => { setSearch(e.target.value); setCursors([undefined]) }} /></label></div>
        <div className="grid lg:grid-cols-[360px_minmax(0,1fr)]">
          <section aria-label="Daftar email" className="border-r bg-white">
            {loading && <p role="status" className="p-5">Memuat email Outlook…</p>}
            {!loading && !error && !messages.length && <p className="p-5 text-sm">Tidak ada email yang cocok.</p>}
            {messages.map(m => <button key={m.id} className={`block w-full border-b p-4 text-left hover:bg-blue-50 ${m.id === selected?.id ? 'bg-blue-50' : ''}`} onClick={() => setSelected(m)}><time className="text-xs text-gray-500">{date(folder === 'sentitems' ? m.sentAt || m.at : m.at)}</time><p className="truncate text-sm font-semibold">{m.subject || '(Tanpa subjek)'}</p><p className="truncate text-xs">{folder === 'sentitems' && m.recipients?.length ? 'Kepada: ' + m.recipients.join(', ') : m.sender}</p><p className="mt-2 line-clamp-2 text-sm text-gray-500">{m.preview}</p></button>)}
            <div className="flex justify-between p-4"><button className={button} disabled={cursors.length === 1 || loading} onClick={() => setCursors(v => v.slice(0, -1))}>Sebelumnya</button><span className="p-2 text-sm">{cursors.length}</span><button className={button} disabled={!next || loading} onClick={() => { if (next) setCursors(v => [...v, next]) }}>Berikutnya</button></div>
          </section>
          <section aria-label="Percakapan email" className="min-w-0 p-5">
            {!selected && <p className="py-10 text-center text-sm text-gray-500">Pilih email untuk membaca percakapan.</p>}
            {selected && <div className="sticky top-0 z-10 mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 shadow-sm"><h2 className="min-w-0 flex-1 break-words text-lg font-semibold">{selected.subject}</h2>{folder === 'inbox' ? <button className="shrink-0 rounded-lg bg-[#1352BF] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0F4299] disabled:opacity-40" onClick={() => startForm(selected)} disabled={busy}>Balas email</button> : <button className={button} onClick={() => openFolder('inbox')} disabled={busy}>Buka Inbox untuk membalas</button>}</div>}
            {selected && folder === 'sentitems' && <p className="mb-4 rounded-lg border bg-white p-3 text-sm text-gray-600">Ini pesan yang sudah dikirim. Untuk membalas pesan masuk, pilih Inbox. Periksa penerima, waktu, dan isi di sini untuk memastikan pengirimanmu tercatat di Outlook.</p>}
            {detailLoading && <p role="status">Memuat percakapan…</p>}
            {detailError && <p role="alert" className="text-red-700">{detailError}</p>}
            {conversation.map(m => <article key={m.id} className="mb-4 rounded-xl border bg-white p-4"><div className="flex flex-wrap justify-between gap-2 text-xs text-gray-500"><span>Dari: {m.sender}</span><time>{date(m.at)}</time></div>{!!m.recipients?.length && <p className="mt-2 break-all text-xs text-gray-500">Kepada: {m.recipients.join(', ')}</p>}<p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed">{m.body || m.preview}</p>{m.hasAttachments && <p className="mt-4 text-xs text-gray-500">Ada lampiran. Buka Outlook untuk melihatnya.</p>}{m.outlookLink && <a className="mt-3 inline-block text-sm font-semibold text-blue-700" href={m.outlookLink} target="_blank" rel="noopener noreferrer">Buka di Outlook ↗</a>}</article>)}
            {selected && folder === 'inbox' && <section aria-label="Tulis balasan" className="mt-6 rounded-xl border-2 border-blue-200 bg-white p-5"><h3 className="text-lg font-semibold text-blue-900">Balas email ini</h3>{form?.messageId === selected.id ? <OutlookDraftEditor form={form} onChange={setForm} onSave={() => void save()} onCancel={() => setForm(null)} name={state.user.name} busy={busy} error={error} /> : <><p className="my-3 text-sm text-gray-600">Tulis balasan di percakapan ini, lalu periksa penerima dan isi sebelum mengirim.</p><button className="rounded-lg bg-[#1352BF] px-5 py-3 text-sm font-semibold text-white disabled:opacity-40" onClick={() => startForm(selected)} disabled={busy}>Tulis balasan</button></>}</section>}
          </section>
        </div>
      </> : <section className="mx-auto max-w-5xl p-5"><h2 className="text-lg font-semibold">Draft & riwayat akunmu</h2><p className="mb-5 text-sm text-gray-600">Antrean ini khusus aplikasi ini. Status diterima Microsoft belum berarti email sudah sampai ke penerima.</p>{loading && <p role="status">Memuat Outbox…</p>}{!loading && !error && !drafts.length && <p>Belum ada draft.</p>}{drafts.map(d => <article key={d.id} className="mb-3 rounded-xl border bg-white p-4"><p className="text-xs text-gray-500">{date(d.createdAt)} · {statusText[d.status] || d.status}</p><h3 className="mt-2 font-semibold">{d.subject}</h3><p className="break-all text-sm">Kepada: {d.to}</p><p className="mt-3 whitespace-pre-wrap text-sm">{d.body}</p>{d.status === 'draft' && <button className={`${button} mt-4`} onClick={() => { setReview(d); setConfirmed(false); setForm(null) }}>Periksa sebelum kirim</button>}</article>)}</section>}
    </>}
    {((form && !form.messageId) || review) && <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4"><section role="dialog" aria-modal="true" aria-labelledby="compose-heading" className="mx-auto my-8 max-w-2xl rounded-2xl bg-white p-6 shadow-xl"><h2 id="compose-heading" className="text-xl font-semibold">{review ? 'Periksa balasan sebelum dikirim' : 'Siapkan email baru'}</h2>
      {form && !form.messageId && <OutlookDraftEditor form={form} onChange={setForm} onSave={() => void save()} onCancel={() => setForm(null)} name={state.user.name} busy={busy} />}
      {review && <><p className="mt-4 break-all text-sm"><strong>Dari:</strong> {state.user.email}</p><p className="mt-2 break-all text-sm"><strong>Kepada:</strong> {review.to}</p><p className="mt-2 text-sm"><strong>Subjek:</strong> {review.subject}</p><pre className="my-5 whitespace-pre-wrap break-words rounded border bg-gray-50 p-4 font-sans text-sm">{review.body}</pre><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} />Saya sudah memeriksa akun pengirim, penerima, dan isi email.</label><button className={`${button} mt-4 bg-blue-700 text-white`} disabled={!confirmed || busy || !state.graphSendEnabled} onClick={() => void send()}>{busy ? 'Memproses…' : 'Setujui & kirim lewat Outlook'}</button></>}
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}<button className={`${button} ml-3 mt-4`} disabled={busy} onClick={() => { setForm(null); setReview(null); setConfirmed(false) }}>Tutup</button>
    </section></div>}
  </main>
}
