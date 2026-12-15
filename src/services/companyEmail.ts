export interface CompanyMailbox { mailbox: string; pic: string; mode: string }
export interface SavedCompanyMessage {
  mailbox: string; messageId: string; conversation: string | null
  direction: string; at: string; sender: string; recipients: string
  subject: string; preview: string; outlookLink: string | null
}
export interface CompanyMessagePage { messages: SavedCompanyMessage[]; hasMore: boolean }

async function read(path: string, signal?: AbortSignal) {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal })
  if (response.status === 401) throw new Error('Sesi masuk berakhir. Silakan masuk kembali.')
  if (response.status === 403) throw new Error('Akun ini belum mendapat izin membaca email USEE.')
  if (response.status === 404) throw new Error('Email atau penugasan ini tidak tersedia untuk akunmu.')
  if (response.status === 503) throw new Error('Koneksi baca USEE belum tersedia. Hubungi pengelola aplikasi.')
  if (!response.ok) throw new Error('Data email belum bisa dimuat. Silakan coba lagi.')
  const data = await response.json()
  if (data.dataConnected !== true || data.readOnly !== true) throw new Error('Sumber email belum berhasil diverifikasi.')
  return data
}

export async function readCompanyMailboxes(signal?: AbortSignal): Promise<CompanyMailbox[]> {
  const data = await read('/api/company/mailboxes', signal)
  if (!Array.isArray(data.mailboxes)) throw new Error('Daftar penugasan email tidak valid.')
  return data.mailboxes
}
export async function readCompanyMessages(mailbox: string, search: string, offset: number, signal?: AbortSignal): Promise<CompanyMessagePage> {
  const query = new URLSearchParams({ mailbox, search, offset: String(offset), limit: '50' })
  const data = await read(`/api/company/messages?${query}`, signal)
  if (!Array.isArray(data.messages) || typeof data.hasMore !== 'boolean') throw new Error('Daftar email tidak valid.')
  return data
}
export async function readCompanyConversation(message: SavedCompanyMessage, signal?: AbortSignal): Promise<CompanyMessagePage> {
  const query = new URLSearchParams({ mailbox: message.mailbox })
  if (message.conversation) query.set('conversation', message.conversation)
  else query.set('message_id', message.messageId)
  const data = await read(`/api/company/conversation?${query}`, signal)
  if (!Array.isArray(data.messages)) throw new Error('Percakapan tidak valid.')
  return data
}
