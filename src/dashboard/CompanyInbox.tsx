import { useEffect, useState } from 'react'
import type { CompanyAuthState } from '../hooks/useCompanyAuth'
import { readCompanyConversation, readCompanyMailboxes, readCompanyMessages, type CompanyMailbox, type SavedCompanyMessage } from '../services/companyEmail'

const messageKey = (message: SavedCompanyMessage) => `${message.mailbox}:${message.messageId}`
const dateLabel = (value: string) => Number.isNaN(Date.parse(value)) ? value : new Date(value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Data belum bisa dimuat.'

export function CompanyInbox({ state, signOut }: {
  state: Extract<CompanyAuthState, { status: 'signed-in' }>
  signOut: () => Promise<void>
}) {
  const [mailboxes, setMailboxes] = useState<CompanyMailbox[]>([])
  const [mailbox, setMailbox] = useState('')
  const [messages, setMessages] = useState<SavedCompanyMessage[]>([])
  const [selected, setSelected] = useState<SavedCompanyMessage | null>(null)
  const [conversation, setConversation] = useState<SavedCompanyMessage[]>([])
  const [moreConversation, setMoreConversation] = useState(false)
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [error, setError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setError(''); setLoading(true)
    readCompanyMailboxes(controller.signal).then(rows => {
      if (controller.signal.aborted) return
      setMailboxes(rows)
      setMailbox(current => rows.some(row => row.mailbox === current) ? current : rows[0]?.mailbox || '')
      if (!rows.length) { setMessages([]); setSelected(null); setLoading(false) }
    }).catch(error => { if (!controller.signal.aborted) { setError(errorText(error)); setMessages([]); setSelected(null); setMailbox(''); setLoading(false) } })
    return () => controller.abort()
  }, [refresh])

  useEffect(() => {
    if (!mailbox) return
    const controller = new AbortController()
    setMessages([]); setSelected(null); setConversation([]); setError(''); setHasMore(false); setLoading(true)
    const timer = window.setTimeout(() => {
      readCompanyMessages(mailbox, search, offset, controller.signal).then(page => {
        if (!controller.signal.aborted) { setMessages(page.messages); setHasMore(page.hasMore); setLoading(false) }
      }).catch(error => { if (!controller.signal.aborted) { setError(errorText(error)); setLoading(false) } })
    }, 250)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [mailbox, search, offset, refresh])

  useEffect(() => {
    setConversation([]); setDetailError(''); setMoreConversation(false)
    if (!selected) { setLoadingDetail(false); return }
    const controller = new AbortController()
    setLoadingDetail(true)
    readCompanyConversation(selected, controller.signal).then(page => {
      if (!controller.signal.aborted) { setConversation(page.messages); setMoreConversation(page.hasMore); setLoadingDetail(false) }
    }).catch(error => { if (!controller.signal.aborted) { setDetailError(errorText(error)); setLoadingDetail(false) } })
    return () => controller.abort()
  }, [selected])

  const logout = async () => { try { await signOut() } catch (error) { setError(errorText(error)) } }
  return (
    <main className="flex min-h-screen flex-col bg-[#f6f7f8] text-gray-900">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-white px-5 py-4">
        <div><p className="text-sm font-semibold text-[#1352BF]">Creator Outreach Hub</p><h1 className="text-xl font-semibold">Inbox</h1></div>
        <div className="flex items-center gap-4"><div className="text-right text-sm"><p className="font-semibold">{state.user.name}</p><p className="text-gray-500">{state.user.email}</p></div><button onClick={logout} className="rounded-lg border px-3 py-2 text-sm">Keluar</button></div>
      </header>
      <p className="border-b border-blue-100 bg-blue-50 px-5 py-3 text-sm text-blue-900">Mode baca email USEE · Penugasan mengikuti akun yang masuk. Draft dan pengiriman belum diaktifkan.</p>
      <div className="flex flex-wrap items-end gap-3 border-b bg-white px-5 py-4">
        <label className="min-w-56 text-sm font-medium">Kotak email / PIC<select value={mailbox} onChange={event => { setMailbox(event.target.value); setOffset(0); setSelected(null); setMessages([]) }} className="mt-1 block w-full rounded-lg border bg-white px-3 py-2">
          {!mailboxes.length && <option value="">Belum ada penugasan</option>}
          {mailboxes.map(row => <option key={row.mailbox} value={row.mailbox}>{row.mailbox} · {row.pic}</option>)}
        </select></label>
        <label className="min-w-56 flex-1 text-sm font-medium">Cari email<input type="search" maxLength={160} value={search} onChange={event => { setSearch(event.target.value); setOffset(0) }} placeholder="Subjek, pengirim, atau ringkasan" className="mt-1 block w-full rounded-lg border px-3 py-2" /></label>
        <button onClick={() => { setSelected(null); setMessages([]); setRefresh(value => value + 1) }} className="rounded-lg border px-4 py-2 text-sm">Muat ulang</button>
      </div>
      {error && <p role="alert" className="m-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {!loading && !error && !mailboxes.length && <p className="p-6 text-sm text-gray-600">Belum ada kotak email terverifikasi yang ditugaskan ke akunmu. Hubungi pengelola untuk memeriksa penugasan.</p>}
      <div className="grid flex-1 lg:grid-cols-[380px_minmax(0,1fr)]">
        <section aria-label="Daftar email" className="border-r bg-white">
          {loading && <p role="status" className="p-5 text-sm text-gray-500">Memuat email…</p>}
          {!loading && mailbox && !error && !messages.length && <p className="p-5 text-sm text-gray-500">Tidak ada ringkasan email tersimpan yang cocok.</p>}
          {messages.map(message => <button key={messageKey(message)} onClick={() => setSelected(message)} className={`block w-full border-b p-4 text-left hover:bg-blue-50 ${selected && messageKey(selected) === messageKey(message) ? 'bg-blue-50' : ''}`}>
            <div className="flex justify-between gap-2 text-xs text-gray-500"><span>{message.direction === 'sent' ? 'Terkirim' : 'Masuk'}</span><time>{dateLabel(message.at)}</time></div>
            <p className="mt-1 truncate text-sm font-semibold">{message.subject || '(Tanpa subjek)'}</p><p className="truncate text-xs text-gray-600">{message.sender}</p><p className="mt-2 line-clamp-2 text-sm text-gray-500">{message.preview}</p>
          </button>)}
          {mailbox && <div className="flex items-center justify-between gap-2 p-4 text-sm"><button disabled={offset === 0 || loading} onClick={() => setOffset(value => Math.max(0, value - 50))} className="rounded border px-3 py-2 disabled:opacity-40">Sebelumnya</button><span>Halaman {Math.floor(offset / 50) + 1}</span><button disabled={!hasMore || loading || offset >= 5000} onClick={() => setOffset(value => value + 50)} className="rounded border px-3 py-2 disabled:opacity-40">Berikutnya</button></div>}
        </section>
        <section aria-label="Percakapan email" className="min-w-0 p-5">
          {!selected && <p className="py-10 text-center text-sm text-gray-500">Pilih email untuk membaca ringkasan percakapannya.</p>}
          {selected && <><h2 className="break-words text-lg font-semibold">{selected.subject || '(Tanpa subjek)'}</h2><p className="mt-1 break-all text-xs text-gray-500">{selected.mailbox}</p><p className="my-4 rounded-lg bg-white p-3 text-sm text-gray-600">USEE menyimpan ringkasan pesan. Buka Outlook untuk membaca isi lengkap dan lampiran.</p></>}
          {loadingDetail && <p role="status" className="text-sm text-gray-500">Memuat percakapan…</p>}
          {detailError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{detailError}</p>}
          {moreConversation && <p className="mb-3 text-xs text-amber-800">Menampilkan 100 pesan terbaru. Riwayat selengkapnya tersedia di Outlook.</p>}
          {conversation.map(message => <article key={messageKey(message)} className="mb-4 rounded-xl border bg-white p-4"><div className="flex flex-wrap justify-between gap-2 text-xs text-gray-500"><span className="break-all">{message.sender}</span><time>{dateLabel(message.at)}</time></div><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{message.preview || 'Ringkasan pesan tidak tersedia.'}</p>{message.outlookLink && <a href={message.outlookLink} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-semibold text-[#1352BF]">Buka di Outlook ↗</a>}</article>)}
        </section>
      </div>
    </main>
  )
}
