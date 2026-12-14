import { describe, expect, it } from 'vitest'
import {
  activeSuppressionIdentities,
  filterSuppressed,
  isSuppressed,
  suppressionModeLabel,
} from './creatorSuppression'
import type { CreatorSuppression } from '../types/outreach'

const base = (p: Partial<CreatorSuppression>): CreatorSuppression => ({
  id: '1',
  mode: 'deleted',
  createdAt: '2026-12-01T00:00:00.000Z',
  ...p,
})

describe('creatorSuppression', () => {
  const suppressions: CreatorSuppression[] = [
    base({ id: '1', mode: 'deleted', normalizedEmail: 'Spam@Example.com' }),
    base({ id: '2', mode: 'blocked', normalizedTiktok: '@scam' }),
    base({ id: '3', mode: 'deleted', normalizedEmail: 'restored@example.com', restoredAt: '2026-12-02T00:00:00.000Z' }),
  ]

  it('activeSuppressionIdentities ignores restored rows and normalizes case', () => {
    const { emails, tiktoks } = activeSuppressionIdentities(suppressions)
    expect(emails.has('spam@example.com')).toBe(true)
    expect(emails.has('restored@example.com')).toBe(false)
    expect(tiktoks.has('@scam')).toBe(true)
  })

  it('isSuppressed matches by email or tiktok regardless of case', () => {
    expect(isSuppressed(suppressions, { normalizedEmail: 'SPAM@example.com' })).toBe(true)
    expect(isSuppressed(suppressions, { normalizedTiktok: '@SCAM' })).toBe(true)
    expect(isSuppressed(suppressions, { normalizedEmail: 'clean@example.com' })).toBe(false)
    expect(isSuppressed(suppressions, { normalizedEmail: 'restored@example.com' })).toBe(false)
  })

  it('filterSuppressed drops suppressed items and keeps others', () => {
    const items = [
      { id: 'a', normalizedEmail: 'spam@example.com' },
      { id: 'b', normalizedEmail: 'ok@example.com' },
      { id: 'c', normalizedTiktok: '@scam' },
      { id: 'd', normalizedEmail: 'restored@example.com' },
    ]
    const out = filterSuppressed(items, suppressions, (i) => i)
    expect(out.map((i) => i.id)).toEqual(['b', 'd'])
  })

  it('filterSuppressed short-circuits when empty', () => {
    const items = [{ id: 'a', normalizedEmail: 'x@y.com' }]
    expect(filterSuppressed(items, [], (i) => i).length).toBe(1)
    expect(filterSuppressed(items, null, (i) => i).length).toBe(1)
  })

  it('suppressionModeLabel maps modes', () => {
    expect(suppressionModeLabel('blocked')).toBe('Blocked')
    expect(suppressionModeLabel('deleted')).toBe('Deleted')
  })
})
