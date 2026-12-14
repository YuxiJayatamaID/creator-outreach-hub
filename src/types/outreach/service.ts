/**
 * Service gateway contract for Creator Outreach Hub (Phase 1).
 *
 * Definitions = the application's data-access boundary. Components and domain
 * logic depend on this interface, never on a concrete database. It is implemented
 * by `MockRepository` today and `SupabaseRepository` later.
 */
import type {
  AnalyticsFilters,
  AnalyticsReport,
  CampaignContext,
  ClassificationCandidate,
  ClassificationDecision,
  ClassificationDraft,
  CreatorEventKind,
  CreatorEventRecord,
  CreatorId,
  CreatorMemory,
  CreatorMemoryInput,
  CreatorMonthlyStats,
  CreatorRecord,
  CreatorSuppression,
  CreatorSuppressionMode,
  FollowupTask,
  FollowupTaskStatus,
  ImportBatch,
  Message,
  OutboxInput,
  OutboxItem,
  OutboxStatus,
  ReplyHistoryEntry,
  StatusEvent,
  Thread,
  Workflow,
  WorkflowType,
} from './domain'

// ---------------------------------------------------------------------------
// Reply templates (editable message templates)
// ---------------------------------------------------------------------------

export interface TemplateAttachment {
  name: string
  url: string
  mime: string
  /** SHA-256 of the original file, used to dedupe identical attachments. */
  hash?: string
}

export interface ReplyTemplate {
  id?: string
  category: string
  name: string
  subject: string
  body: string
  attachments: TemplateAttachment[]
}

/** Reply templates grouped by scenario/category ("folder"). */
export type ReplyTemplateMap = Record<string, ReplyTemplate[]>

// ---------------------------------------------------------------------------
// Input DTOs
// ---------------------------------------------------------------------------

/** Input for ingesting a single email message. */
export interface MessageInput {
  threadId?: string
  creatorId?: CreatorId
  campaignId?: string
  direction: 'inbound' | 'outbound'
  fromAddress?: string
  toAddress?: string
  subject: string
  body: string
  sentAt: string
  receivedAt: string
  source?: string
  importBatchId?: string
  messageHash?: string
  matchStatus?: 'matched' | 'unmatched' | 'ambiguous'
  outlookMessageId?: string
  outlookEntryId?: string
}

/** Input for recording a confirmed status event. */
export interface StatusEventInput {
  creatorId?: CreatorId
  threadId: string
  workflowId: string
  workflow: WorkflowType
  status: string
  actor: 'creator' | 'user' | 'system'
  source: 'email' | 'manual'
  evidenceMessageId?: string
  evidenceQuote?: string
  manualReason?: string
  manualNotes?: string
  priorStatus?: string
  correctionOfId?: string
}

/** Input for creating (or AI-suggesting) a follow-up task. */
export interface FollowupTaskInput {
  creatorId?: CreatorId
  threadId?: string
  campaignId?: string
  status?: FollowupTaskStatus
  dueAt?: string
  note?: string
}

/** Input for a manual email import batch. */
export interface ImportBatchInput {
  filename: string
  kind: 'csv' | 'html'
  messages: MessageInput[]
}

/** Input for suppressing (hide) a creator — Delete or Block. */
export interface CreatorSuppressionInput {
  mode: CreatorSuppressionMode
  normalizedEmail?: string
  normalizedTiktok?: string
  reason?: string
}

// ---------------------------------------------------------------------------
// Query filters
// ---------------------------------------------------------------------------

/** Creator search. */
export interface CreatorQuery {
  search?: string
  email?: string
  limit?: number
  offset?: number
}

/** Thread listing filter. */
export interface ThreadFilter {
  creatorId?: CreatorId
  campaignId?: string
  limit?: number
  offset?: number
}

/** Message listing filter. */
export interface MessageFilter {
  threadId?: string
  creatorId?: CreatorId
  limit?: number
  offset?: number
}

/** Candidate (classification) filter. */
export interface CandidateFilter {
  decision?: ClassificationDecision
  workflow?: WorkflowType
  messageId?: string
}

/** Status-event filter. */
export interface StatusEventFilter {
  creatorId?: CreatorId
  workflowId?: string
  workflow?: WorkflowType
}

/** Follow-up task filter. */
export interface FollowupTaskFilter {
  creatorId?: CreatorId
  status?: FollowupTaskStatus
}

/** Event-track filter. */
export interface CreatorEventFilter {
  /** Restrict to a single creator (TikTok username). */
  creator?: string
  /** If set, filter by the `consumed_by_outbox` flag. */
  consumed?: boolean
  kind?: CreatorEventKind
  limit?: number
}

/** Monthly-stats filter. */
export interface CreatorMonthlyFilter {
  creator?: string
  /** First day of the month, ISO (e.g. `2026-12-01`). */
  month?: string
  limit?: number
}

// ---------------------------------------------------------------------------
// OutreachService gateway
// ---------------------------------------------------------------------------

/** One row of the webhook ingest diagnostic log. */
export interface IngestLogEntry {
  id: string
  createdAt: string
  direction?: string | null
  fromEmail?: string | null
  toEmail?: string | null
  subject?: string | null
  bodyLen?: number | null
  outcome: string
  reason?: string | null
  matchStatus?: string | null
  creatorId?: string | null
  threadId?: string | null
  messageId?: string | null
  detail?: string | null
}

export interface OutreachService {
  // Creators (read-only view of Creator Data Finder master data)
  resolveCreators(query: CreatorQuery): Promise<CreatorRecord[]>
  getCreator(id: CreatorId): Promise<CreatorRecord | null>
  /** Fetch the full creator catalog (paged) for building handle→owner maps. */
  listAllCreators(): Promise<CreatorRecord[]>

  // Creator suppression (Delete vs Block)
  /** List all suppressed creators (both modes), newest first. */
  listSuppressions(): Promise<CreatorSuppression[]>
  /** Hide a creator (Delete = soft/restorable; Block = permanent). */
  suppressCreator(input: CreatorSuppressionInput): Promise<CreatorSuppression>
  /** Restore a soft-deleted creator (undo). Blocked rows cannot be restored. */
  restoreSuppression(id: string): Promise<void>

  // Threads + messages
  listThreads(filter?: ThreadFilter): Promise<Thread[]>
  listMessages(filter?: MessageFilter): Promise<Message[]>
  getMessage(id: string): Promise<Message | null>
  getThread(id: string): Promise<Thread | null>
  addMessage(input: MessageInput): Promise<Message>
  /** Delete a thread and all its messages + AI candidates (for junk/promotions). */
  deleteThread(threadId: string): Promise<void>
  /** Archive (hide from active Inbox) or restore a thread. */
  setThreadArchived(threadId: string, archived: boolean): Promise<void>
  /**
   * Set (or clear, with `null`) the manual Inbox category override for a thread.
   * Used to correct an AI misclassification (drag-and-drop between categories).
   */
  setThreadManualCategory(threadId: string, category: string | null): Promise<void>
  /**
   * Set (or clear, with `null`) the explicit goal for a thread. The AI uses
   * this goal to write drafts toward a clear outcome instead of a generic
   * rephrase.
   */
  setThreadGoal(threadId: string, goal: string | null): Promise<void>

  // Personalization — creator memory (learned per-creator observations)
  /** List confirmed memory notes for a creator (newest first). */
  listCreatorMemory(creatorId: CreatorId): Promise<CreatorMemory[]>
  /** Add a confirmed creator-memory note. */
  addCreatorMemory(input: CreatorMemoryInput): Promise<CreatorMemory>

  // Classifications (AI candidates)
  listCandidates(filter?: CandidateFilter): Promise<ClassificationCandidate[]>
  addClassificationCandidates(
    messageId: string,
    drafts: ClassificationDraft[],
  ): Promise<ClassificationCandidate[]>
  decideCandidate(
    candidateId: string,
    decision: Extract<ClassificationDecision, 'confirmed' | 'rejected'>,
    opts?: { correctedStatus?: string; reason?: string },
  ): Promise<void>

  // Workflows + status events
  listWorkflows(creatorId?: CreatorId): Promise<Workflow[]>
  ensureWorkflow(
    creatorId: CreatorId | null,
    campaignId: string | null,
    type: WorkflowType,
  ): Promise<Workflow>
  listStatusEvents(filter?: StatusEventFilter): Promise<StatusEvent[]>
  recordStatusEvent(input: StatusEventInput): Promise<StatusEvent>

  // Event track (personalized outreach event series — reads only in Fase A)
  listUnconsumedEvents(filter?: CreatorEventFilter): Promise<CreatorEventRecord[]>
  listCreatorMonthly(filter?: CreatorMonthlyFilter): Promise<CreatorMonthlyStats[]>

  // Follow-up tasks
  listFollowupTasks(filter?: FollowupTaskFilter): Promise<FollowupTask[]>
  createFollowupTask(input: FollowupTaskInput): Promise<FollowupTask>
  updateFollowupTask(
    id: string,
    patch: Partial<Pick<FollowupTask, 'status' | 'dueAt' | 'note'>>,
  ): Promise<FollowupTask>

  // Campaigns
  listCampaigns(): Promise<CampaignContext[]>
  getCampaign(id: string): Promise<CampaignContext | null>
  createCampaign(input: Omit<CampaignContext, 'id' | 'createdAt' | 'updatedAt' | 'products'>): Promise<CampaignContext>
  updateCampaign(id: string, patch: Partial<Omit<CampaignContext, 'id' | 'createdAt' | 'updatedAt' | 'products'>>): Promise<CampaignContext>

  // Import
  importMessages(input: ImportBatchInput): Promise<ImportBatch>
  listImportBatches(): Promise<ImportBatch[]>

  // Outbox (outbound queue)
  listOutbox(filter?: { status?: OutboxStatus; limit?: number; offset?: number }): Promise<OutboxItem[]>
  createOutboxDraft(input: OutboxInput): Promise<OutboxItem>
  /** Find a non-terminal queued reply for the same thread/recipient/subject/body (dedup helper for UI feedback). */
  findPendingReply(input: { threadId?: string; toAddress: string; subject: string; body: string }): Promise<OutboxItem | null>
  approveOutbox(id: string): Promise<OutboxItem>
  cancelOutbox(id: string): Promise<OutboxItem>
  /** Requeue rows stuck in `sending` for longer than `ageMinutes` back to `approved`. Returns count requeued. */
  requeueStaleOutbox(ageMinutes?: number): Promise<number>
  /** Push `failed` rows back to `approved` for retry. Returns count requeued. */
  retryFailedOutbox(limit?: number): Promise<number>

  // Reply templates (single source shared by Inbox + Admin)
  getReplyTemplates(): Promise<ReplyTemplateMap>
  saveReplyTemplates(templates: ReplyTemplateMap): Promise<void>
  /** All DB-saved templates (no default-folder fallback) for the template library. */
  listSavedReplyTemplates(): Promise<ReplyTemplate[]>
  createReplyTemplate(input: { category?: string; name: string; subject: string; body: string }): Promise<ReplyTemplate>
  updateReplyTemplate(id: string, patch: Partial<Pick<ReplyTemplate, 'category' | 'name' | 'subject' | 'body'>>): Promise<ReplyTemplate>
  deleteReplyTemplate(id: string): Promise<void>

  // Reply history (sent replies used to personalize AI drafts)
  listReplyHistory(limit?: number): Promise<ReplyHistoryEntry[]>

  // Ingest diagnostic log (what the webhook saw, and why anything was skipped)
  listIngestLog(limit?: number): Promise<IngestLogEntry[]>

  // Analytics
  getAnalytics(filters?: AnalyticsFilters): Promise<AnalyticsReport>

  /**
   * Server-side dashboard metrics. Returns the computed follow-ups count
   * directly from the DB (see `get_dashboard_metrics` RPC), so the browser
   * doesn't have to ship every message + outbox row just to derive one
   * number. This keeps the business rule in one place (Postgres).
   */
  getDashboardMetrics(): Promise<DashboardMetrics>

  /**
   * Thread ids the server currently counts as due follow-ups (same rule as
   * `get_dashboard_metrics`, one id per eligible thread). Lets the inbox show
   * exactly what the dashboard card reports instead of re-deriving an
   * approximate count client-side.
   */
  listFollowupDueThreadIds(): Promise<string[]>
}

/** Lightweight server-computed dashboard numbers. */
export interface DashboardMetrics {
  /** Threads idle ≥3 days that are actionable (mirrors `deriveFollowups`). */
  followups: number
  /**
   * Follow-up stage breakdown (stage 1..4), per the cadence in
   * `src/lib/followUpCadence.ts`. Optional — repositories may omit it and the
   * UI falls back to the total count.
   */
  followUpStages?: Record<1 | 2 | 3 | 4, number>
}
