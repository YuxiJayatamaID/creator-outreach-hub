export interface OutlookMessage { id: string; conversationId: string; subject: string; preview: string; sender: string; recipients?: string[]; sentAt?: string; at: string; body: string; outlookLink: string | null; hasAttachments: boolean }
export interface OutlookDraft { id: string; revision: string; messageId: string | null; to: string; subject: string; body: string; status: string; createdAt: number; updatedAt: number }
const errors: Record<string, string> = {
  session_required: 'Sesi masuk berakhir. Silakan masuk kembali.',
  outlook_reconnect_required: 'Hubungkan kembali Outlook melalui tombol Masuk Microsoft.',
  outlook_permission_required: 'Izin Outlook belum tersedia. Minta IT memeriksa izin baca dan kirim aplikasi.',
  outlook_send_disabled: 'Pengiriman Outlook belum diaktifkan untuk akun ini.',
  outlook_pilot_only: 'Uji Outlook langsung saat ini hanya tersedia untuk akun pilot.',
  company_membership_required: 'Akun ini belum mempunyai penugasan PIC aktif yang terverifikasi.',
  draft_already_handled: 'Draft ini sudah diproses. Muat ulang Outbox dan cek Outlook sebelum membuat pengiriman lain.',
  outlook_message_not_found: 'Email ini tidak tersedia di kotak email akunmu.',
  reply_recipient_changed: 'Penerima balasan berubah. Buka ulang email dan buat draft baru.',
  outlook_multiple_reply_recipients: 'Email ini mempunyai beberapa alamat balasan. Untuk pilot ini, balas melalui Outlook agar semua penerima bisa kamu periksa.',
  outlook_busy: 'Outlook sedang membatasi permintaan. Tunggu sebentar lalu muat ulang.',
}
async function request(path: string, signal?: AbortSignal, mutation?: { csrf: string; body: unknown }) {
  const response = await fetch('/api/outlook/' + path, {
    method: mutation ? 'POST' : 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal,
    ...(mutation ? { headers: { 'content-type': 'application/json', 'x-csrf-token': mutation.csrf }, body: JSON.stringify(mutation.body) } : {}),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(errors[data?.error] || 'Permintaan belum berhasil. Muat ulang; cek status Outbox sebelum mengulang pengiriman.')
  return data
}
export async function listOutlookMessages(folder: string, search: string, cursor?: string, signal?: AbortSignal): Promise<{ messages: OutlookMessage[]; nextCursor: string | null }> {
  const query = new URLSearchParams({ folder, search }); if (cursor) query.set('cursor', cursor)
  const page = await request('messages?' + query, signal)
  if (page.source !== 'outlook' || !Array.isArray(page.messages) || !page.messages.every((m: OutlookMessage) => typeof m.id === 'string')) throw new Error('Daftar email Outlook tidak valid.')
  return page
}
export async function readOutlookConversation(id: string, signal?: AbortSignal): Promise<OutlookMessage[]> {
  const data = await request('conversation?' + new URLSearchParams({ message_id: id }), signal)
  if (!Array.isArray(data.messages)) throw new Error('Percakapan Outlook tidak valid.')
  return data.messages
}
export async function listOutlookDrafts(signal?: AbortSignal): Promise<OutlookDraft[]> {
  const data = await request('drafts', signal)
  if (!Array.isArray(data.drafts)) throw new Error('Daftar draft tidak valid.')
  return data.drafts
}
export async function saveOutlookDraft(body: { message_id?: string; to?: string; subject?: string; body: string }, csrf: string): Promise<OutlookDraft> {
  return request('drafts', undefined, { csrf, body })
}
export async function approveOutlookDraft(draft: OutlookDraft, csrf: string): Promise<OutlookDraft> {
  return request('drafts/' + encodeURIComponent(draft.id) + '/send', undefined, { csrf, body: { approved: true, revision: draft.revision } })
}
