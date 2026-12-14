import { describe, it, expect } from 'vitest'
import { deriveChip, buildDraft, CHIP_ORDER } from './useeStatus'
import type { UseeCreatorSample } from '../data/useeSample'

const row = (p: Partial<UseeCreatorSample>): UseeCreatorSample => ({
  creator: '@giotakeoo_',
  gmv: 0,
  video_gmv: 0,
  live_gmv: 0,
  videos: 0,
  live_streams: 0,
  showcase_products: 0,
  orders: 0,
  followers: 0,
  ...p,
})

describe('deriveChip', () => {
  it('classifies GMV with video/live detail', () => {
    const c = deriveChip(row({ gmv: 2313.44, video_gmv: 2313.44, live_gmv: 0, orders: 116 }))
    expect(c.status).toBe('gmv')
    expect(c.gmvDetail).toContain('Video $2,313.44')
  })

  it('flags posting when only videos/live exist', () => {
    expect(deriveChip(row({ videos: 4 })).status).toBe('posting')
    expect(deriveChip(row({ live_streams: 3 })).status).toBe('posting')
  })

  it('flags showcase when no gmv/posting but showcase_products', () => {
    expect(deriveChip(row({ showcase_products: 800 })).status).toBe('showcase')
  })

  it('returns not_started when all signals empty', () => {
    expect(deriveChip(row({})).status).toBe('not_started')
  })

  it('GMV outranks showcase/posting', () => {
    const c = deriveChip(row({ gmv: 10, videos: 2, showcase_products: 500 }))
    expect(c.status).toBe('gmv')
  })
})

describe('buildDraft', () => {
  it('produces a personalized English GMV body (name + evidence)', () => {
    const d = buildDraft('@giotakeoo_', deriveChip(row({ gmv: 2313.44, video_gmv: 2313.44 })))
    expect(d.subject).toContain('Hi giotakeoo_')
    expect(d.body).toContain('giotakeoo_')
    expect(d.body).toContain('GMV $2,313.44')
    expect(d.body).toContain('Ad Code')
  })

  it('uses "there" when no name/username is available', () => {
    const d = buildDraft('', deriveChip(row({ gmv: 10 })))
    expect(d.subject).toContain('Hi there')
    expect(d.body).toContain('Hi there')
  })

  it('writes showcase draft in English with Ad Code', () => {
    const d = buildDraft('@creator1', deriveChip(row({ showcase_products: 100 })))
    expect(d.subject).toContain('$15K GMV/week')
    expect(d.body).toContain('your showcase')
    expect(d.body).toContain('Ad Code')
  })

  it('writes posting draft in English', () => {
    const d = buildDraft('@creator2', deriveChip(row({ videos: 3 })))
    expect(d.subject).toContain('TikTok content')
    expect(d.body).toContain('posting your video')
  })

  it('handles not_started in English', () => {
    const d = buildDraft('@newcomer', deriveChip(row({})))
    expect(d.subject).toContain('let\'s start a collaboration')
    expect(d.body).toContain('Alex')
  })
})

describe('CHIP_ORDER', () => {
  it('orders not_started < showcase < posting < gmv', () => {
    expect(CHIP_ORDER).toEqual(['not_started', 'showcase', 'posting', 'gmv'])
  })
})
