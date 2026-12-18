import { defaults, type Settings } from './workflow'
import { latest, triage, type Job, type Thread } from './queue'
export type Campaign = {
  name: string
  product: string
  terms: string
  showcase: boolean
  faq: string
  forbidden: string
}
export type Note = { email: string; text: string; scope: 'Personal' | 'Team'; at: number; author: string }
export type Version = { at: number; config: Partial<Settings>; campaigns?: Campaign[] }
export type Workspace = {
  threads: Thread[]
  outbox: Job[]
  notes: Note[]
  config: Partial<Settings>
  versions: Version[]
  campaigns: Campaign[]
  drafts: Record<string, string>
  onboarded: boolean
  offset: number
}
export const setup = (config: Partial<Settings>, base = defaults): Settings => ({ ...base, ...config })
export function personal(config: Settings): Partial<Settings> {
  return Object.fromEntries(
    Object.entries(config).filter(
      ([k, v]) => JSON.stringify(v) !== JSON.stringify(defaults[k as keyof Settings]),
    ),
  )
}
export const sign = (s: Settings) => s.signature.trim() || s.name
export function expand(text: string, t: Thread, s: Settings) {
  return (
    text
      .split('{{name}}')
      .join(t.name.split(' ')[0] || 'there')
      .split('{{campaign}}')
      .join(t.campaign || 'your collaboration') +
    '\n\n' +
    sign(s)
  )
}
export function compose(t: Thread, s: Settings, c?: Campaign) {
  if (!latest(t).inbound) return expand(s.templates.follow, t, s)
  const info = triage(t, s)
  if (info.stop || info.declined || info.internal) return ''
  const lines: string[] = []
  const has = (label: string) => info.labels.includes(label)
  if (info.contextual)
    lines.push('Thanks for the update! Could you confirm which items you added to your Showcase?')
  else if (info.claimed) lines.push('Thanks for the Showcase update!')
  else if (has('Showcase')) lines.push('Which products would you like to add to your Showcase?')
  if (has('Paid')) lines.push('I’ll check the paid options with our team before confirming any terms.')
  if (has('Sample')) {
    if (info.sample === 'Submitted')
      lines.push('Thanks for submitting your sample request. I’ll check its status.')
    else if (info.sample === 'Blocked')
      lines.push(
        'Could you share a screenshot of the sample request issue, with any personal details hidden?',
      )
    else
      lines.push(
        s.requireHandle
          ? 'Could you send your TikTok username so I can check sample eligibility?'
          : 'I’ll check sample availability for you.',
      )
  }
  if (has('Deal')) lines.push('Let me review the details with the team and get back to you.')
  if (has('LIVE')) lines.push('What time window works for your live stream?')
  if (info.progress.showcase === 'Claimed' && !info.claimed && has('Paid'))
    lines.push('I’ll check the Showcase update you mentioned earlier.')
  else if (!info.claimed && !t.verified && (c?.showcase || s.requireShowcase) && has('Paid'))
    lines.push('Have you already added the products to your Showcase?')
  if (!lines.length)
    lines.push(
      has('Interested')
        ? 'Thanks for your interest in {{campaign}}! Which product caught your eye?'
        : 'Thanks for getting in touch. Could you tell me a little more?',
    )
  if (s.length === 'Detailed' && c?.product)
    lines.unshift('I’m following up about ' + c.product + ' for {{campaign}}.')
  return expand(
    (s.tone === 'Casual' ? 'Hey' : s.tone === 'Formal' ? 'Hello' : 'Hi') +
      ' {{name}},\n\n' +
      lines.join(s.length === 'Detailed' ? '\n\n' : ' '),
    t,
    s,
  )
}
export function empty(): Workspace {
  return {
    threads: [],
    outbox: [],
    notes: [],
    config: {},
    versions: [],
    campaigns: [],
    drafts: {},
    onboarded: false,
    offset: 0,
  }
}
