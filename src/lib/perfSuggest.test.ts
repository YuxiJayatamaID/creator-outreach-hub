import { describe, expect, it } from 'vitest'
import { recommendNextStep } from './perfSuggest'

describe('recommendNextStep', () => {
  it('suggests a GMV follow-up when the creator is generating GMV', () => {
    const s = recommendNextStep('gmv', 'not_contacted')
    expect(s).not.toBeNull()
    expect(s!.badge).toBe('GMV')
    expect(s!.copy).toContain('momentum')
  })

  it('suggests a Posting / Ad-Code follow-up once they go live', () => {
    const s = recommendNextStep('posting', 'awaits_reply')
    expect(s!.badge).toBe('Posting')
    expect(s!.copy).toContain('Ad-Code')
  })

  it('suggests a Showcase follow-up when the showcase is updated', () => {
    const s = recommendNextStep('showcase', 'sent')
    expect(s!.badge).toBe('Showcase')
    expect(s!.copy.toLowerCase()).toContain('showcase')
  })

  it('returns null when the creator already replied (message through the thread)', () => {
    expect(recommendNextStep('gmv', 'replied')).toBeNull()
    expect(recommendNextStep('posting', 'replied')).toBeNull()
  })

  it('returns null for not-started creators (normal cold outreach)', () => {
    expect(recommendNextStep('not_started', 'not_contacted')).toBeNull()
  })

  it('returns null for archived-and-quiet creators', () => {
    expect(recommendNextStep('gmv', 'archived')).toBeNull()
  })
})
