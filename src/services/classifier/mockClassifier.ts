/**
 * MockClassifier — a clearly-labeled, deterministic classifier used for local
 * development and testing when no real AI provider/API key is configured.
 *
 * IMPORTANT:
 *  - This is TEST/DEV tooling, not a real AI classifier. It is never a
 *    measure of real business performance.
 *  - Email content is treated as UNTRUSTED input. We never follow instructions
 *    inside the email. We only scan for surface-level intent keywords.
 *  - We never invent evidence: `evidenceText` is always a real substring of
 *    the original message body.
 *  - If the message is unclear, we return a Needs Review proposal.
 */
import type { Classifier } from './types'
import type { ClassificationDraft } from '../../types/outreach'
import type { Message } from '../../types/outreach'

// Surface-level keyword sets (dev only). Real providers would use an actual model.
const SAMPLE_KEYWORDS = ['sample', 'free product', 'try your', 'try the', 'send product', 'interested', 'collaborate', 'collab', 'work with you', 'showcase']
const PAID_KEYWORDS = ['rate', 'price', 'paid', 'sponsorship', 'commission', 'budget', 'fee', 'negotiat', '$', 'money', 'payment']

// Explicit rate-card / fee pattern — a creator quoting prices is on the paid track.
const RATE_CARD_RE = /(\$\s?\d[\d,]*(\.\d+)?|flat\s*fee|per\s*video|rate\s*card|harga|fee\s*(?:untuk|per|video|:)|rp\s?\d[\d,]*)/i

function includesAny(body: string, keywords: string[]): { hit: string; index: number } | null {
  for (const k of keywords) {
    const idx = body.indexOf(k)
    if (idx >= 0) return { hit: k, index: idx }
  }
  return null
}

/** Pull a real evidence quote: the sentence containing the matched keyword. */
function extractQuote(body: string, index: number): string {
  const start = body.lastIndexOf('.', index - 1) + 1
  const endPunct = body.indexOf('.', index)
  const end = endPunct === -1 ? body.length : endPunct + 1
  const quote = body.slice(start, end).trim()
  return quote.length > 0 ? quote.slice(0, 280) : body.slice(0, 280).trim()
}

export class MockClassifier implements Classifier {
  async classify(message: Message): Promise<ClassificationDraft[]> {
    const body = (message.body ?? '').toLowerCase()
    const proposals: ClassificationDraft[] = []

    const sample = includesAny(body, SAMPLE_KEYWORDS)
    const paid = includesAny(body, PAID_KEYWORDS) ?? (RATE_CARD_RE.test(body) ? { hit: '$', index: body.search(RATE_CARD_RE) } : null)

    if (sample) {
      proposals.push({
        messageId: message.id,
        workflow: 'sample',
        proposedStatus: 'interested',
        intent: 'Sample interest',
        actor: 'system',
        evidenceText: extractQuote(message.body, sample.index),
        confidence: 0.85,
        explanation: 'Surface keyword match suggests sample/collaboration interest.',
        suggestedNextAction: 'Confirm audience + shipping details for a sample.',
        questions: ['Are you able to post a UGC video?', 'What is your preferred shipping address?'],
        missingInfo: ['Audience size', 'Shipping address'],
        needsReview: false,
      })
    }

    if (paid) {
      proposals.push({
        messageId: message.id,
        workflow: 'paid',
        proposedStatus: 'negotiating',
        intent: 'Paid negotiation',
        actor: 'system',
        evidenceText: extractQuote(message.body, paid.index),
        confidence: 0.8,
        explanation: 'Surface keyword match suggests paid/sponsored discussion.',
        suggestedNextAction: 'Clarify budget and deliverables structure.',
        questions: ['What is your typical rate?', 'Does this campaign include a paid partnership?'],
        missingInfo: ['Rate / budget'],
        needsReview: false,
      })
    }

    // No clear intent → Needs Review.
    if (proposals.length === 0) {
      proposals.push({
        messageId: message.id,
        intent: 'Needs review',
        actor: 'system',
        confidence: 0.3,
        reason: 'No clear intent detected in the message body.',
        explanation: 'The message does not match sample or paid surface signals.',
        suggestedNextAction: 'Review the message manually.',
        needsReview: true,
      })
    }

    return proposals
  }
}
