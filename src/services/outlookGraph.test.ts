import { afterEach, describe, expect, it, vi } from 'vitest'
import { listOutlookMessages, saveOutlookDraft, approveOutlookDraft, type OutlookDraft } from './outlookGraph'
afterEach(() => vi.unstubAllGlobals())
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
describe('delegated Outlook transport', () => {
  it('addresses same-origin backend without caller mailbox or bearer tokens', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ source: 'outlook', messages: [], nextCursor: null }))
    vi.stubGlobal('fetch', fetch)
    await listOutlookMessages('inbox', 'creator & sample')
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/outlook/messages?folder=inbox&search=creator+%26+sample')
    expect(options).toMatchObject({ credentials: 'same-origin', redirect: 'error', cache: 'no-store' })
    expect(options.headers).toBeUndefined()
  })
  it('saving a draft cannot approve or send it', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ id: 'synthetic-draft', status: 'draft' }, 201))
    vi.stubGlobal('fetch', fetch)
    await saveOutlookDraft({ message_id: 'messageA', body: 'Hello' }, 'csrf-test')
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/outlook/drafts')
    expect(JSON.parse(options.body)).toEqual({ message_id: 'messageA', body: 'Hello' })
    expect(options.headers['x-csrf-token']).toBe('csrf-test')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('sending identifies an exact reviewed draft revision', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ status: 'accepted' }))
    vi.stubGlobal('fetch', fetch)
    await approveOutlookDraft({ id: 'draft-A', revision: 'review-v1' } as OutlookDraft, 'csrf-test')
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/outlook/drafts/draft-A/send')
    expect(JSON.parse(options.body)).toEqual({ approved: true, revision: 'review-v1' })
  })
  it('never falls back to saved USEE data when Outlook needs reconnection', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ error: 'outlook_reconnect_required' }, 401))
    vi.stubGlobal('fetch', fetch)
    await expect(listOutlookMessages('inbox', '')).rejects.toThrow('Hubungkan kembali Outlook')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
