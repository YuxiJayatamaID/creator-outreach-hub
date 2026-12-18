import { expect, it } from 'vitest'
import { triage, type Thread } from './queue'
import { defaults } from './workflow'

it('keeps earlier sample progress when the creator follows up about pay', () => {
  const t: Thread = {
    id: '1',
    email: 'r@example.invalid',
    name: 'River',
    campaign: 'New',
    subject: 'Examples',
    unread: true,
    messages: [
      { at: 1, inbound: true, text: 'I submitted a sample request after I added it to the showcase.' },
      { at: 2, inbound: false, text: 'Thanks, I will check.' },
      { at: 3, inbound: true, text: 'Is there sponsorship for the next post?' },
    ],
  }
  const info = triage(t, defaults)
  expect(info.primary).toBe('Paid')
  expect(info.progress.sample).toBe('Submitted')
  expect(info.progress.showcase).toBe('Claimed')
  expect(info.progress.paid).toBe('Inquiry')
  expect(info.claimed).toBe(false)
})

it('routes a short reply back to its context without inventing verification', () => {
  const t: Thread = {
    id: '2',
    email: 'r@example.invalid',
    name: 'River',
    campaign: 'New',
    subject: 'Examples',
    unread: true,
    messages: [
      { at: 1, inbound: false, text: 'Would you update the products in your Showcase?' },
      { at: 2, inbound: true, text: 'UPDATED!' },
    ],
  }
  expect(triage(t, defaults)).toMatchObject({
    primary: 'Showcase',
    review: true,
    mode: 'Manual',
    claimed: false,
  })
  t.messages[0].text = 'What color?'
  expect(triage(t, defaults)).toMatchObject({ primary: 'Other', review: true })
})
