/**
 * Domain models for Creator Outreach Hub (Phase 1).
 * Mirror the approved final spec (CREATOR_OUTREACH_HUB_FINAL_SPEC.md §11).
 * Pure types — no DB coupling, no runtime dependencies.
 *
 * Naming uses the `outreach_*` concept without being tied to a table name.
 * These types are intentionally database-agnostic so they can be implemented by
 * a MockRepository today and a SupabaseRepository later.
 */

// ---------------------------------------------------------------------------
// Identity / creators
// ---------------------------------------------------------------------------

/**
 * Foreign key to Creator Data Finder `creators.id`.
 * The exact type is `NEEDS VERIFICATION` (may be bigint or uuid); `string` is
 * used here so either fits (numeric ids coerce cleanly). Nullable to preserve
 * history after the source creator is deleted.
 */
export type CreatorId = string

/** Read-only view of a Creator Data Finder creator. Hub never writes this. */
export interface CreatorRecord {
  id: CreatorId
  email?: string
  normalizedEmail?: string
  tiktokLink?: string
  normalizedTiktok?: string
  category?: 'standard' | 'paid' | 'manual'
  /** TikTok follower count (from Creator Data Finder stats). */
  followers?: number
  createdAt?: string
}

/** Historical reference used when a creator's email/username changes. */
export interface IdentitySnapshot {
  id: string
  creatorId: CreatorId | null
  capturedAt: string
  snapshotType: 'email' | 'username'
  oldValue?: string
  newValue?: string
  sourceMessageId?: string
}

/** How a creator is hidden from the Hub. */
export type CreatorSuppressionMode = 'deleted' | 'blocked'

/**
 * A persisted record hiding a creator from every active surface (Inbox,
 * Creators, follow-up, Performa). Keyed by identity (normalized email or
 * TikTok handle), not by creator id, because creator ids come from an
 * external read-only source and can change/disappear.
 *
 * - `deleted`: soft, restorable; a new inbound message may reactivate.
 * - `blocked`: permanent, NOT restorable (identity-only record; no history).
 */
export interface CreatorSuppression {
  id: string
  mode: CreatorSuppressionMode
  normalizedEmail?: string
  normalizedTiktok?: string
  reason?: string
  createdBy?: string
  createdAt: string
  restoredAt?: string | null
}

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

export type CampaignStatus = 'draft' | 'active' | 'ended'

export interface CampaignProduct {
  id: string
  campaignId: string
  name: string
  price?: number
  eligibilityNote?: string
  sortOrder: number
}

export type CampaignType = 'one_off' | 'recurring'

/** Editable Hub campaign context (does not modify Creator Data Finder brand_catalog). */
export interface CampaignContext {
  id: string
  name: string
  brand?: string
  status: CampaignStatus
  offer?: string
  commissionNote?: string
  liveRequired: boolean
  ctaPhrase?: string
  notes?: string
  /** 'one_off' (fixed period) | 'recurring' (always-on program). */
  campaignType: CampaignType
  startsAt?: string | null
  endsAt?: string | null
  /** Terms the classifier matches in email text to auto-link threads. */
  keywords: string[]
  color?: string | null
  createdAt: string
  updatedAt: string
  products: CampaignProduct[]
}

// ---------------------------------------------------------------------------
// Workflows (Sample and Paid, independent)
// ---------------------------------------------------------------------------

export type WorkflowType = 'sample' | 'paid'

export const SAMPLE_STAGES = [
  'interested',
  'showcase_updated',
  'product_list_sent',
  'product_selected',
  'sample_requested',
  'sample_approved',
] as const
export type SampleStage = (typeof SAMPLE_STAGES)[number]

export const PAID_STAGES = [
  'not_started',
  'negotiating',
  'offer_sent',
  'accepted',
  'completed',
  'declined',
] as const
export type PaidStage = (typeof PAID_STAGES)[number]

export type WorkflowStage = SampleStage | PaidStage

/**
 * A workflow instance scoped to a creator + campaign + workflow type.
 * Sample and Paid are separate entities and never share status.
 */
export interface Workflow {
  id: string
  creatorId: CreatorId | null
  campaignId: string | null
  type: WorkflowType
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------
// Conversation (threads + messages)
// ---------------------------------------------------------------------------

export type MessageDirection = 'inbound' | 'outbound'
export type MessageMatchStatus = 'matched' | 'unmatched' | 'ambiguous'

export interface Thread {
  id: string
  creatorId: CreatorId | null
  campaignId: string | null
  subject: string
  createdAt: string
  updatedAt: string
  lastMessageAt?: string
  /** When set, the thread is archived (hidden from the active Inbox). */
  archivedAt?: string | null
  /**
   * Manual Inbox category override, set when Alex drags a thread to another
   * category (e.g. correcting an AI misclassification). Takes precedence over
   * the AI-derived category. Null = use the AI-derived category.
   */
  manualCategory?: string | null
  /**
   * Explicit, human-editable goal for this thread. The AI drafts toward this
   * outcome (e.g. "collect shipping address", "get application for paid").
   * Null/undefined = no explicit goal set yet.
   */
  goal?: string | null
}

/** Factual email record. Never overwritten; treated as history. */
export interface Message {
  id: string
  threadId: string
  creatorId: CreatorId | null
  campaignId: string | null
  direction: MessageDirection
  fromAddress?: string
  toAddress?: string
  subject: string
  body: string
  sentAt: string
  receivedAt: string
  importedAt: string
  source?: string
  importBatchId?: string
  messageHash?: string
  matchStatus?: MessageMatchStatus
  isDuplicate: boolean
  /** Provider (Outlook/Power Automate) message id — used as reply_to_outlook_id for in-thread replies. */
  outlookMessageId?: string | null
  /** Outlook entry ID ("Message Id", e.g. "AAMkAD...") — the value Reply actions require for same-thread replies. */
  outlookEntryId?: string | null
}

// ---------------------------------------------------------------------------
// Event track (personalized outreach event series — Fase A)
// ---------------------------------------------------------------------------

/** Segment kinds stored in `outreach_creator_events` (source event types). */
export type CreatorEventKind = 'showcase' | 'gmv' | 'posting'

/** Per-month creator status/segmentation (mirrors `outreach_creator_monthly`). */
export interface CreatorMonthlyStats {
  creator: string
  /** First day of the month, ISO (e.g. `2026-12-01`). */
  month: string
  gmv: number
  videoGmv: number
  liveGmv: number
  videos: number
  liveStreams: number
  showcaseProducts: number
  orders: number
  followers: number
  /** Date the snapshot was captured. */
  snapshotDate?: string | null
}

/** A single observed milestone event (mirrors `outreach_creator_events`). */
export interface CreatorEventRecord {
  id: string
  creator: string
  kind: CreatorEventKind
  month?: string | null
  dataDate?: string | null
  value?: number | null
  dateBasis?: string | null
  evidence?: unknown
  /** True once the outbox has already sent a message for this event. */
  consumed: boolean
  createdAt: string
}

// ---------------------------------------------------------------------------
// AI classifications (candidates)
// ---------------------------------------------------------------------------

export type Actor = 'creator' | 'user' | 'system'
export type ClassificationDecision = 'pending' | 'confirmed' | 'rejected' | 'superseded'

/** AI proposal. Never applied without Alex confirming. */
export interface ClassificationCandidate {
  id: string
  messageId: string
  workflow?: WorkflowType
  proposedStatus?: WorkflowStage
  actor: Actor
  evidenceText?: string
  confidence: number
  reason?: string
  decision: ClassificationDecision
  createdAt: string
  decidedAt?: string
  decidedBy: string
  /** Short human-readable intent label (e.g. "Sample request", "Paid negotiation"). */
  intent?: string
  /** Longer explanation of the proposal. */
  explanation?: string
  suggestedNextAction?: string
  questions?: string[]
  missingInfo?: string[]
  /** True when the classifier judged the message unclear and requires human review. */
  needsReview?: boolean
}

/**
 * Draft proposal produced by a classifier before it is persisted.
 * The AI only proposes — it never confirms or changes creator status.
 */
export interface ClassificationDraft {
  messageId: string
  workflow?: WorkflowType
  proposedStatus?: WorkflowStage
  intent: string
  actor: Actor
  evidenceText?: string
  confidence: number
  reason?: string
  explanation?: string
  suggestedNextAction?: string
  questions?: string[]
  missingInfo?: string[]
  needsReview: boolean
}

/** A per-row validation error from a CSV import. */
export interface ImportRowError {
  row: number
  field: string
  message: string
}

/** Summary of a parsed/validated import preview. */
export interface ImportAnalysis {
  total: number
  valid: number
  errors: ImportRowError[]
  duplicateCount: number
  matchedCount: number
  unmatchedCount: number
  ambiguousCount: number
}

// ---------------------------------------------------------------------------
// Status events
// ---------------------------------------------------------------------------

export type StatusEventSource = 'email' | 'manual'

/**
 * The only thing that changes a workflow status.
 * - Email-based events MUST carry evidenceMessageId + evidenceQuote.
 * - Manual events MUST carry a reason/notes audit trail.
 */
export interface StatusEvent {
  id: string
  creatorId: CreatorId | null
  threadId: string
  workflowId: string
  workflow: WorkflowType
  status: WorkflowStage
  actor: Actor
  source: StatusEventSource
  evidenceMessageId?: string
  evidenceQuote?: string
  manualReason?: string
  manualNotes?: string
  priorStatus?: WorkflowStage
  confirmedBy: string
  confirmedAt: string
  correctionOfId?: string
}

// ---------------------------------------------------------------------------
// Follow-up tasks (operational, NOT status)
// ---------------------------------------------------------------------------

export type FollowupTaskStatus = 'suggested' | 'open' | 'completed' | 'dismissed'

export interface FollowupTask {
  id: string
  creatorId: CreatorId | null
  threadId?: string
  campaignId?: string
  status: FollowupTaskStatus
  dueAt?: string
  note?: string
  suggestedAt?: string
  createdAt: string
  completedAt?: string
  dismissedAt?: string
}

// ---------------------------------------------------------------------------
// Import batches
// ---------------------------------------------------------------------------

export type ImportStatus = 'processing' | 'completed' | 'failed'

export interface ImportBatch {
  id: string
  filename: string
  kind: 'csv' | 'html'
  recordCount: number
  status: ImportStatus
  errorLog?: unknown
  importedAt: string
  /** Summary counts after import (dev/local persistence). */
  summary?: { inserted: number; duplicatesSkipped: number; rowErrors: number }
}

// ---------------------------------------------------------------------------
// Corrections (thread-specific classification feedback)
// ---------------------------------------------------------------------------

export interface ClassificationCorrection {
  id: string
  threadId: string
  messageId?: string
  originalProposal?: unknown
  correctedStatus?: WorkflowStage
  correctedWorkflow?: WorkflowType
  reason?: string
  appliedAt: string
  notes?: string
}

// ---------------------------------------------------------------------------
// Outbox (outbound email queue, consumed by Power Automate Flow 2)
// ---------------------------------------------------------------------------

export type OutboxStatus = 'draft' | 'approved' | 'sending' | 'sent' | 'failed' | 'cancelled'

export interface OutboxAttachment {
  /** Original filename (for the sender, e.g. image.png). */
  name: string
  /** MIME type of the attachment. */
  mime: string
  /** Public URL in Supabase Storage (what the sender attaches). */
  url?: string | null
  /** Local preview only (data URL) — never persisted. */
  dataUrl?: string | null
}

/** A persisted attachment reference carried on an outbox draft. */
export interface OutboxAttachmentRef {
  name: string
  mime: string
  url: string
}

export interface OutboxItem {
  id: string
  threadId: string | null
  creatorId: CreatorId | null
  campaignId?: string | null
  inReplyToMessageId?: string | null
  replyToOutlookId?: string | null
  toAddress: string
  ccAddress?: string | null
  subject: string
  body: string
  status: OutboxStatus
  scheduledAt?: string | null
  approvedAt?: string | null
  claimedAt?: string | null
  sentAt?: string | null
  attempts: number
  providerMessageId?: string | null
  lastError?: string | null
  createdAt: string
  updatedAt: string
  /** Optional single-image attachment (data URL + metadata). */
  attachment?: OutboxAttachment | null
  /** Zero-or-more persisted attachment references (url). */
  attachments?: OutboxAttachmentRef[]
}

/** An append-only record of a reply Alex actually sent (for style personalization). */
export interface ReplyHistoryEntry {
  id: string
  threadId: string | null
  creatorId: CreatorId | null
  category?: string | null
  subject?: string | null
  body: string
  threadSubject?: string | null
  sentAt?: string | null
}

export type CreatorMemoryKind =
  | 'preference'
  | 'objection'
  | 'tone'
  | 'insight'
  | 'goal'
  | 'other'

export type CreatorMemorySource = 'manual' | 'suggested'

/** A confirmed per-creator observation note. */
export interface CreatorMemory {
  id: string
  creatorId: CreatorId | null
  threadId?: string | null
  kind: CreatorMemoryKind
  note: string
  source: CreatorMemorySource
  createdAt?: string
  updatedAt?: string
}

/** Input to create a new creator-memory note. */
export interface CreatorMemoryInput {
  creatorId: CreatorId | null
  threadId?: string | null
  kind: CreatorMemoryKind
  note: string
  source?: CreatorMemorySource
}

export interface OutboxInput {
  toAddress: string
  subject: string
  body: string
  ccAddress?: string
  threadId?: string
  creatorId?: CreatorId
  campaignId?: string
  inReplyToMessageId?: string
  /** The replied-to message's Provider outlook message id → drives in-thread SendReply. */
  replyToOutlookId?: string
  scheduledAt?: string
  status?: 'draft' | 'approved'
  /** Priority in the outbox claim queue (1 = manual reply, jumps ahead of bulk). */
  priority?: number
  idempotencyKey?: string
  /** Optional single-image attachment (data URL + metadata). */
  attachment?: OutboxAttachment | null
  /** Zero-or-more persisted attachment references (url). */
  attachments?: OutboxAttachmentRef[]
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export interface AnalyticsFilters {
  from?: string
  to?: string
  workflow?: WorkflowType
  campaignId?: string
}

export interface MetricSummary {
  emailsSent: number
  uniqueCreatorsContacted: number
  replies: number
  interested: number
  showcaseUpdated: number
  productListSent: number
  productSelected: number
  sampleRequested: number
  sampleApproved: number
  paidNegotiating: number
  paidOfferSent: number
  paidAccepted: number
  paidCompleted: number
  replyRate: number // percent, 0–100
  conversionRates: Record<string, number>
}

export interface SubjectPerformanceRow {
  subject: string
  sent: number
  replied: number
  replyRate: number
}

export interface SendTimeBucket {
  key: string
  sent: number
  replied: number
  rate: number
}

export interface AnalyticsReport {
  period?: { from?: string; to?: string }
  summary: MetricSummary
  subjects: SubjectPerformanceRow[]
  sendTime: SendTimeBucket[]
}
