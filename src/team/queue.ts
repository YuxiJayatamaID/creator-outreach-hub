import { classify, currentText, type Settings } from './workflow'

export type Message = { at: number; inbound: boolean; text: string; sourceId?: string; files?: string[] }
export type Thread = {
  id: string
  name: string
  email: string
  subject: string
  campaign: string
  unread: boolean
  messages: Message[]
  handle?: string
  owner?: string
  verified?: boolean
  primary?: string
  reviewed?: number
  link?: string
  pinned?: boolean
}
export const latest = (t: Thread) => t.messages[t.messages.length - 1]
export const address = (t: Thread) => t.email.trim().toLowerCase()
export function canReply(t: Thread, all: Thread[], s: Settings) {
  if (!/^[^\s@<>,;]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address(t))) return 'Invalid recipient'
  for (const other of all.filter((r) => address(r) === address(t))) {
    for (const m of other.messages.filter((m) => m.inbound)) {
      const c = classify(m.text, s)
      if (c.stop) return 'Opt-out'
      if (c.declined && other.campaign === t.campaign) return 'Declined'
    }
  }
  if (!t.campaign) return 'Select campaign'
  return ''
}
export function due(t: Thread, s: Settings, now = Date.now()) {
  let count = 0
  for (let i = t.messages.length - 1; i >= 0 && !t.messages[i].inbound; i--) count++
  return count > 0 && count <= s.attempts && now - latest(t).at >= s.delay * 86400000
}
export function triage(t: Thread, s: Settings) {
  const last = latest(t)
  const history = t.messages.filter((m) => m.inbound).map((m) => classify(m.text, s))
  const result = history[history.length - 1] || classify('', s)
  const progress = { sample: '—', showcase: '—', paid: '—', live: '—' }
  for (const event of history) {
    if (event.sample !== 'None' && (event.sample !== 'Interested' || progress.sample === '—'))
      progress.sample = event.sample
    if (event.claimed) progress.showcase = 'Claimed'
    else if (event.labels.includes('Showcase') && progress.showcase === '—') progress.showcase = 'Interested'
    if (event.labels.includes('Paid')) progress.paid = event.commitment ? 'Negotiating' : 'Inquiry'
    if (event.labels.includes('LIVE')) progress.live = 'Interested'
  }
  if (t.verified) progress.showcase = 'Verified'
  const previous = t.messages[t.messages.length - 2]
  const contextual =
    last.inbound &&
    previous &&
    !previous.inbound &&
    /^(?:yes[ ,.!-]*)?(?:done|updated|all set)[.!\s]*$/i.test(currentText(last.text)) &&
    /\bshowcase\b/i.test(currentText(previous.text)) &&
    result.primary === 'Other'
  if (contextual) {
    result.primary = 'Showcase'
    result.labels = ['Showcase']
  }
  const review =
    last.inbound &&
    (!t.campaign || result.stop || result.declined || (result.review && t.reviewed !== last.at))
  return { ...result, review, progress, contextual: !!contextual, primary: t.primary || result.primary }
}
export type Kind = 'manual' | 'bulk' | 'auto'
export type Job = {
  id: string
  thread: string
  to: string
  name: string
  subject: string
  body: string
  version: number
  time: number
  kind: Kind
  status: 'Queued' | 'Simulated' | 'Cancelled' | 'Skipped'
  reason: string
  files?: string[]
}

// This queue has no transport. Only synthetic records can be advanced.
function blocked(t: Thread, all: Thread[], s: Settings, kind: Kind, now: number) {
  const reason = canReply(t, all, s)
  if (reason) return reason
  if (!address(t).endsWith('@example.invalid')) return 'Simulation only'
  const info = triage(t, s)
  if (kind !== 'manual') {
    if (info.internal || info.commitment || info.review || (info.mode === 'Manual' && latest(t).inbound))
      return 'Review individually'
    if (!latest(t).inbound && !due(t, s, now)) return 'Already replied'
    if (
      kind === 'auto' &&
      (info.mode !== 'Automatic' || !latest(t).inbound || t.owner || info.progress.showcase === 'Claimed')
    )
      return 'Manual review'
  }
  return ''
}
export function preview(
  selection: Thread[],
  all: Thread[],
  s: Settings,
  previous: Job[],
  write: (t: Thread) => string,
  kind: Kind,
  now = Date.now(),
): Job[] {
  const result: Job[] = []
  const pending = previous.filter((x) => x.status === 'Queued')
  const gap = Math.max(s.gap, 2) * 60000
  let time = kind === 'manual' ? now : Math.max(now, ...pending.map((j) => j.time + gap))
  for (const t of selection) {
    const body = write(t).trim()
    const reason =
      blocked(t, all, s, kind, now) ||
      (!body ? 'Empty reply' : '') ||
      ([...pending, ...result].some(
        (j) =>
          j.status === 'Queued' &&
          (j.thread === t.id || (j.to === address(t) && j.subject === t.subject && j.body === body)),
      )
        ? 'Already queued'
        : '')
    result.push({
      id: crypto.randomUUID(),
      thread: t.id,
      to: address(t),
      name: t.name,
      subject: t.subject,
      body,
      version: latest(t).at,
      time,
      kind,
      status: reason ? 'Skipped' : 'Queued',
      reason,
    })
    if (!reason) time += gap
  }
  return result
}
export function inHours(s: Settings, now: number) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: s.timezone, hour: '2-digit', hourCycle: 'h23' }).format(now),
  )
  return hour >= s.hours[0] && hour < s.hours[1]
}
export function advance(initial: Thread[], queue: Job[], s: Settings, now = Date.now()) {
  let threads = initial
  let next = Math.max(
    0,
    ...queue
      .filter((j) => j.kind !== 'manual' && j.status === 'Simulated')
      .map((j) => j.time + s.gap * 60000),
  )
  const outbox = queue.map((job): Job => {
    if (job.status !== 'Queued') return job
    const t = threads.find((r) => r.id === job.thread)
    const reason =
      !t || latest(t).at !== job.version || address(t) !== job.to
        ? 'Conversation changed'
        : blocked(t, threads, s, job.kind, now)
    if (reason || !t) return { ...job, status: 'Cancelled', reason }
    if (job.time > now || (job.kind !== 'manual' && (s.paused || now < next || !inHours(s, now)))) return job
    if (job.kind !== 'manual') next = now + s.gap * 60000
    threads = threads.map((r) =>
      r.id !== job.thread
        ? r
        : {
            ...r,
            unread: false,
            messages: [...r.messages, { text: job.body, at: now, inbound: false, files: job.files }],
          },
    )
    return { ...job, time: now, status: 'Simulated' }
  })
  return { threads, outbox }
}
