import { describe, expect, it } from 'vitest'
import { baseSubject, messageHashOf, normalizeEmail } from './email'

describe('email helpers', () => {
  it('normalizes email to lowercase/trimmed', () => {
    expect(normalizeEmail('  Alice@Example.COM ')).toBe('alice@example.com')
    expect(normalizeEmail(undefined)).toBe('')
  })

  it('strips reply prefixes', () => {
    expect(baseSubject('Re: Collaboration')).toBe('Collaboration')
    expect(baseSubject('Fwd: Hi')).toBe('Hi')
    expect(baseSubject('FW: Hello')).toBe('Hello')
    expect(baseSubject('Just a note')).toBe('Just a note')
  })

  it('produces stable and sensitive message hashes', () => {
    const a = messageHashOf('a@x.com', 'Re: Hi', '  Hello   World ')
    const b = messageHashOf('a@x.com', 'Hi', 'Hello world')
    expect(a).toBe(b)
    const c = messageHashOf('a@x.com', 'Hi', 'Hello world different')
    expect(c).not.toBe(a)
  })
})
