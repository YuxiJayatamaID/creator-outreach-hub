import { afterEach, describe, expect, it, vi } from 'vitest'
import { readCompanyConversation, readCompanyMailboxes, readCompanyMessages } from './companyEmail'

afterEach(() => vi.unstubAllGlobals())
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
describe('company email read boundary', () => {
  it('requires an explicitly verified read-only source', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ mailboxes: [] })))
    await expect(readCompanyMailboxes()).rejects.toThrow('Sumber email belum berhasil diverifikasi.')
  })
  it('does not substitute demo messages or an empty list on permission failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({}, 403)))
    await expect(readCompanyMailboxes()).rejects.toThrow('belum mendapat izin')
  })
  it('scopes search and pagination to the selected mailbox using cookies', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ dataConnected: true, readOnly: true, messages: [], hasMore: false }))
    vi.stubGlobal('fetch', fetch)
    await readCompanyMessages('pic+alias@example.invalid', 'sample & reply', 50)
    const [path, options] = fetch.mock.calls[0]
    const query = new URL(path, 'https://example.invalid').searchParams
    expect(query.get('mailbox')).toBe('pic+alias@example.invalid')
    expect(query.get('search')).toBe('sample & reply')
    expect(query.get('offset')).toBe('50')
    expect(options).toMatchObject({ credentials: 'same-origin', cache: 'no-store', redirect: 'error' })
  })
  it('does not merge shared conversation IDs across mailboxes', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ dataConnected: true, readOnly: true, messages: [], hasMore: false }))
    vi.stubGlobal('fetch', fetch)
    await readCompanyConversation({ mailbox: 'a@example.invalid', messageId: 'shared-id', conversation: 'shared-thread', direction: 'received', at: '', sender: '', recipients: '', subject: '', preview: '', outlookLink: null })
    const query = new URL(fetch.mock.calls[0][0], 'https://example.invalid').searchParams
    expect(query.get('mailbox')).toBe('a@example.invalid')
    expect(query.get('conversation')).toBe('shared-thread')
  })
})
