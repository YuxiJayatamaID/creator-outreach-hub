export interface OutlookComposeForm { messageId?: string; to: string; subject: string; body: string }

export function OutlookDraftEditor({ form, onChange, onSave, onCancel, name, busy, error }: {
  form: OutlookComposeForm; onChange: (form: OutlookComposeForm) => void
  onSave: () => void; onCancel: () => void; name: string; busy: boolean; error?: string
}) {
  return <div>
    <p className="my-3 text-sm text-gray-600">Tulis draft dulu. Penerima dan isi final akan ditampilkan untuk kamu periksa sebelum email dikirim.</p>
    {!form.messageId ? <>
      <label className="mt-3 block text-sm font-medium">Kepada<input className="mt-1 block w-full rounded-lg border p-2" type="email" maxLength={254} value={form.to} onChange={e => onChange({ ...form, to: e.target.value })} disabled={busy} /></label>
      <label className="mt-3 block text-sm font-medium">Subjek<input className="mt-1 block w-full rounded-lg border p-2" maxLength={500} value={form.subject} onChange={e => onChange({ ...form, subject: e.target.value })} disabled={busy} /></label>
    </> : <p className="my-3 break-words text-sm"><strong>Percakapan:</strong> {form.subject}. Penerima balasan diperiksa langsung dari email Outlook.</p>}
    <button type="button" className="my-3 rounded-lg border px-3 py-2 text-sm disabled:opacity-40" disabled={busy} onClick={() => onChange({ ...form, body: 'Hi,\n\nThank you for your message.\n\nBest regards,\n' + name })}>Gunakan template sapaan</button>
    <label className="block text-sm font-semibold">{form.messageId ? 'Tulis balasanmu' : 'Isi email'}
      <textarea autoFocus className="mt-2 min-h-48 w-full rounded-lg border border-blue-300 p-3 text-sm leading-relaxed focus:outline-blue-600" maxLength={12000} placeholder="Tulis pesan yang ingin kamu kirim…" value={form.body} onChange={e => onChange({ ...form, body: e.target.value })} disabled={busy} />
    </label>
    <p className="mt-2 text-xs text-gray-500">Belum dikirim. Bantuan AI belum diaktifkan pada sambungan ini.</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" className="rounded-lg bg-[#1352BF] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0F4299] disabled:opacity-40" disabled={busy || !form.body.trim() || (!form.messageId && (!form.to.trim() || !form.subject.trim()))} onClick={onSave}>{busy ? 'Menyimpan draft…' : 'Lanjut: periksa penerima & isi'}</button>
      <button type="button" className="rounded-lg border px-4 py-2 text-sm disabled:opacity-40" disabled={busy} onClick={onCancel}>Batalkan penulisan</button>
    </div>
  </div>
}
