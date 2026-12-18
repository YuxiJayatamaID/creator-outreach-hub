export const modes = ['Automatic', 'Draft', 'Suggested', 'Manual'] as const
export type Mode = (typeof modes)[number]
export type Rule = { label: string; words: string; enabled: boolean; mode: Mode }
export const labels = ['Deal', 'Paid', 'Sample', 'Showcase', 'LIVE', 'Interested', 'Other']
const rules: Rule[] = [
  {
    label: 'Deal',
    words: 'terms look good, agreed, accept the offer, accept the deal, contract',
    enabled: true,
    mode: 'Draft',
  },
  {
    label: 'Paid',
    words:
      'paid, rate card, my rate, rates, fee, flat fee, pricing, budget, payment, commission, compensation, sponsorship, sponsor, brand deal, ad support',
    enabled: true,
    mode: 'Automatic',
  },
  { label: 'Sample', words: 'sample, samples, free product, trial kit', enabled: true, mode: 'Draft' },
  { label: 'Showcase', words: 'showcase, product links, affiliate', enabled: true, mode: 'Draft' },
  { label: 'LIVE', words: 'live, livestream, live stream', enabled: true, mode: 'Suggested' },
  {
    label: 'Interested',
    words: 'interested, love to try, love to join, count me in',
    enabled: true,
    mode: 'Suggested',
  },
]
export const defaults = {
  name: 'Alex',
  role: 'ES Data',
  language: 'EN',
  history: 30,
  tone: 'Friendly',
  length: 'Short',
  signature: '',
  instructions: '',
  provider: 'Local',
  model: '',
  rules,
  delay: 3,
  attempts: 1,
  gap: 5,
  paused: false,
  hours: [9, 18],
  timezone: 'Asia/Jakarta',
  requireShowcase: true,
  requireHandle: true,
  autoNext: false,
  hidden: [] as string[],
  favorite: [] as string[],
  templates: {
    reply: 'Hi {{name}},\n\nThanks for getting in touch about {{campaign}}. How can I help?',
    follow: 'Hi {{name}},\n\nJust checking back on {{campaign}}. Are you still interested?',
    sample:
      'Hi {{name}},\n\nThanks for your interest in {{campaign}}! Could you share your TikTok username so I can check sample eligibility?',
  },
}
export type Settings = typeof defaults

/** Quoted history is not evidence of what the creator just said. */
export function currentText(text: string) {
  return text
    .split(
      /\r?\n\s*(?:On .{1,320}wrote:|On (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* \d|From: |>+|[- ]*Original Message[- ]*|Sent from my|Get Outlook)/i,
    )[0]
    .trim()
}

export function classify(text: string, settings: Settings) {
  const message = currentText(text).toLowerCase()
  const stop =
    /\b(unsubscribe|stop (?:emailing|contacting|messaging|sending)|(?:do not|don['’]t|never) (?:email|contact|message|reach out)|remove me|opt[ -]?out|no more (?:emails|messages))\b/i.test(
      message,
    )
  const declined = /\b(not interested|no thanks|no thank you|pass on this|not a fit|not for me)\b/i.test(
    message,
  )
  const internal =
    /\b(out of office|automatic reply|undeliverable|newsletter|delivery status notification|internal memo)\b/i.test(
      message,
    )
  const quotedPrice =
    /\b(?:usd|eur|gbp|my fee is|i charge)\s*\d|\b\d[\d,.]*\s*(?:usd|eur|gbp|dollars?|(?:per|for (?:a|one)|\/)\s*(?:video|post|reel|live|deliverable))\b/.test(
      message,
    )
  const commitment =
    quotedPrice ||
    /[$€£]\s*\d|\b(rate card|terms|accept|agreement|exclusiv\w*|contract|usage rights|payment|invoic\w*|my rate|guarantee\w*|approved|flat fee)\b/i.test(
      message,
    )
  const sentences = message.split(/[.!?\n]/)
  const claimed = sentences.some(
    (sentence) =>
      /\b(added|put|listed)\b.{0,80}\bshowcase\b|\bshowcase\b.{0,20}\b(?:added|done)\b/.test(sentence) &&
      !/\b(not|haven['’]t|didn['’]t|never|if|can i|should i|have you|once|did you)\b/.test(sentence),
  )
  const tokens =
    ' ' +
    message
      .replace(/\b(?:i|we|they) live (?:in|at|near|outside|on)\b/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ') +
    ' '
  const hits = settings.rules.filter(
    (rule) =>
      rule.enabled &&
      ((rule.label === 'Paid' && quotedPrice) ||
        rule.words.split(',').some((w) => {
          const pattern = w
            .trim()
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, ' ')
            .trim()
          return pattern && tokens.includes(' ' + pattern + ' ')
        })),
  )
  const labels = stop
    ? ['Opt-out']
    : declined
      ? ['Declined']
      : internal
        ? ['Other']
        : hits.length
          ? hits.map((r) => r.label)
          : ['Other']
  const sampleSentences = sentences.filter((sentence) =>
    /\b(?:samples?|free product|trial kit)\b/.test(sentence),
  )
  const sample = !labels.includes('Sample')
    ? 'None'
    : sampleSentences.some((sentence) =>
          /(?:no option|unable|can['’]t|cannot|doesn['’]t|not (?:able|available|eligible)|won['’]t|issue|error|trouble|couldn['’]t)/.test(
            sentence,
          ),
        )
      ? 'Blocked'
      : sampleSentences.some(
            (sentence) =>
              /\b(?:submitted|sent in|requested|applied for)\b.{0,55}\bsamples?\b|\bsample request (?:has been |was )?submitted\b/.test(
                sentence,
              ) && !/\b(if|not|haven['’]t|never|didn['’]t)\b/.test(sentence),
          )
        ? 'Submitted'
        : 'Interested'
  const review = stop || declined || internal || !hits.length || commitment || sample === 'Blocked'
  const rank = review ? 3 : Math.max(...hits.map((r) => modes.indexOf(r.mode)))
  return {
    labels,
    primary: labels[0],
    mode: modes[rank] ?? 'Manual',
    review,
    stop,
    declined,
    claimed,
    internal,
    commitment,
    sample,
  }
}
