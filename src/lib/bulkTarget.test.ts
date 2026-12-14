import { describe, expect, it } from 'vitest'
import { resolveBulkEmail, shouldSkipBulkTarget } from './bulkTarget'

describe('resolveBulkEmail', () => {
  it('uses the inbound fromAddress when present', () => {
    expect(resolveBulkEmail({ fromAddress: 'a@x.com' })).toBe('a@x.com')
  })

  it('falls back to the contact email when inbound has no address', () => {
    expect(resolveBulkEmail({ fromAddress: '' }, 'b@x.com')).toBe('b@x.com')
  })

  it('returns fallback when there is no inbound message', () => {
    expect(resolveBulkEmail(null, 'c@x.com')).toBe('c@x.com')
  })
})

describe('shouldSkipBulkTarget', () => {
  it('does NOT skip an unmatched thread when an email and draft exist', () => {
    expect(shouldSkipBulkTarget('creator@x.com', { subject: 'Re: hi', body: 'Hi!' })).toBe(false)
  })

  it('skips only when there is no email', () => {
    expect(shouldSkipBulkTarget('', { subject: 'Re: hi', body: 'Hi!' })).toBe(true)
  })

  it('skips when the draft renders empty', () => {
    expect(shouldSkipBulkTarget('creator@x.com', { subject: '', body: '' })).toBe(true)
  })
})
