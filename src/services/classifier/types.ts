/**
 * Replaceable classifier contract.
 *
 * The classifier turns an untrusted email into structured *proposals*. It
 * inher proposes — it never confirms or changes creator status. Approval is
 * always a separate, explicit human action.
 *
 * Security: email content is untrusted input. Implementations must never
 * follow instructions embedded in the email (prompt injection defense).
 */
import type {
  CampaignContext,
  ClassificationDraft,
  CreatorRecord,
  Message,
} from '../../types/outreach'

export interface ClassifyContext {
  campaign?: CampaignContext | null
  creator?: CreatorRecord | null
}

export interface Classifier {
  /** Classify a message. May return zero, one, or several proposals. */
  classify(message: Message, ctx?: ClassifyContext): Promise<ClassificationDraft[]>
}

export type { ClassificationDraft }
