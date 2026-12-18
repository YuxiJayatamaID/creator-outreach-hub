import { expect, it } from 'vitest'
import { preview, triage, type Thread } from './queue'
import { classify, defaults } from './workflow'
import { compose } from './model'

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
  expect(compose(t, defaults)).not.toContain('Have you already added')
  const automatic = () => preview([t], [t], defaults, [], () => compose(t, defaults), 'auto')[0]
  expect(automatic().reason).toBe('Manual review')
  t.verified = true
  expect(automatic().status).toBe('Queued')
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

it('recognizes an acknowledgement above a quoted invitation without verifying the claim', () => {
  const t: Thread = {
    id: '3',
    email: 'j@example.invalid',
    name: 'Jordan',
    campaign: 'Spring',
    subject: 'Invite',
    unread: true,
    messages: [
      { at: 1, inbound: false, text: 'Please add the item to your Showcase.' },
      {
        at: 2,
        inbound: true,
        text: 'All set!\nOn Monday, Alex wrote:\nPlease add the item to your Showcase.',
      },
    ],
  }
  expect(triage(t, defaults)).toMatchObject({ primary: 'Showcase', review: true, claimed: false })
  expect(compose(t, defaults)).not.toContain('would you like to add')
})

it('uses the sample sentence for evidence and keeps separate questions in the same reply', () => {
  const result = classify('I submitted a sample request. Let me know if there are paid options.', defaults)
  expect(result).toMatchObject({ sample: 'Submitted', labels: ['Paid', 'Sample'] })
  expect(
    classify('If I submitted a sample request, how long would approval take?', defaults).sample,
  ).not.toBe('Submitted')
  expect(classify('I requested a sample! I cannot go live today.', defaults).sample).toBe('Submitted')
  expect(classify('I live in Miami. Can I request a sample?', defaults).labels).toEqual(['Sample'])
})

it('routes a quoted price to human review even without a currency symbol', () => {
  for (const message of [
    'I charge 500 USD per paid video.',
    'My fee is 350 for a paid post.',
    'Would you do 250 per video?',
  ]) {
    expect(classify(message, defaults)).toMatchObject({ commitment: true, review: true, mode: 'Manual' })
  }
})
