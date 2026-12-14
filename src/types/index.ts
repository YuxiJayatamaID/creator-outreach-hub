// Provisional client types mirroring the proposed outreach_* Supabase schema.
// DB-dependent logic stays in src/services/api.ts (swap for Supabase later).

export type ID = number | string;

// ---------------------------------------------------------------- Creator (read-only from Creator Data Finder)
export interface Creator {
  id: ID;
  recordDate?: string;
  tikTokLink?: string;
  email?: string;
  normalizedEmail?: string;
  normalizedTikTok?: string;
  createdAt?: string;
  category: 'standard' | 'paid' | 'manual';
}

// ---------------------------------------------------------------- Campaigns
export interface CampaignProduct {
  name: string;
  link?: string;
  price?: number;
}

export interface Campaign {
  id: ID;
  name: string;
  brand: string;
  offer?: string;
  ctaPhrase?: string;
  startDate?: string;
  endDate?: string;
  priority: 'low' | 'normal' | 'high';
  status: 'draft' | 'active' | 'paused' | 'ended';
  totalSent: number;
  replied: number;
  products?: CampaignProduct[];
  commission?: string;
  description?: string;
  sampleEligibility?: string;
}

export interface CreatorCampaign {
  id: ID;
  creatorId: ID;
  campaignId: ID;
  outreachState: 'not_contacted' | 'contacted' | 'replied';
  ctaState: 'pending' | 'completed' | 'n_a';
  conversationState: 'open' | 'waiting_creator' | 'waiting_alex' | 'closed';
  masterdataStatus: 'pending' | 'added' | 'not_required';
}

// ---------------------------------------------------------------- Email
export interface Thread {
  id: ID;
  creatorId: ID;
  campaignId: ID;
  subject: string;
  lastMessageAt: string;
}

export interface Message {
  id: ID;
  threadId: ID;
  creatorId: ID;
  campaignId: ID;
  direction: 'inbound' | 'outbound';
  subject: string;
  body: string;
  receivedAt: string;
  source: string;
  matchStatus: 'matched' | 'unmatched' | 'ambiguous';
  /** Provider (Outlook/Power Automate) message id — used as reply_to_outlook_id for in-thread replies. */
  outlookMessageId?: string | null;
  /** Outlook entry ID ("Message Id") — the value Reply actions require for same-thread replies. */
  outlookEntryId?: string | null;
}

export interface Classification {
  id: ID;
  messageId: ID;
  intent: string;
  replyCategory: string;
  summary?: string;
  ctaStatus: string;
  ctaPhraseDetected?: string | null;
  sampleIntent: string;
  sampleStatus: string;
  showcaseStatus: string;
  whatsAppShared: boolean;
  paidIntent: boolean;
  questions: string[];
  suggestedNextAction?: string;
  conversationState: string;
  confidence: number;
  model: string;
  promptVersion: string;
  requiresHumanReview: boolean;
  reviewStatus: 'pending' | 'approved' | 'corrected';
}

// ---------------------------------------------------------------- Timeline events
export interface CreatorEvent {
  id: ID;
  creatorId: ID;
  eventType: string;
  occurredAt: string;
  payload?: Record<string, unknown>;
}

export interface SampleEvent {
  id: ID;
  creatorId: ID;
  eventType: string;
  occurredAt: string;
  notes?: string;
}

// ---------------------------------------------------------------- Deals
export interface Deal {
  id: ID;
  creatorId: ID;
  status: 'proposed' | 'negotiating' | 'accepted' | 'deliverables' | 'completed' | 'cancelled';
  proposedTerms?: string;
  acceptedTerms?: string;
  deliverables?: string;
  amount?: number;
  dueDate?: string;
  acceptedAt?: string;
  completedAt?: string;
}

// ---------------------------------------------------------------- Follow-ups
export interface Sequence {
  id: ID;
  campaignId: ID | null;
  name: string;
  maxAttempts: number;
  active: boolean;
}

export type QueueStatus =
  | 'not_eligible'
  | 'waiting'
  | 'candidate'
  | 'approved'
  | 'exported'
  | 'sent'
  | 'paused'
  | 'cancelled'
  | 'failed'
  | 'completed';

export interface FollowupQueueItem {
  id: ID;
  creatorId: ID;
  campaignId: ID;
  sequenceId: ID | null;
  stepNumber: number;
  status: QueueStatus;
  dueAt?: string;
  priority: 'low' | 'normal' | 'high';
  eligibilityReason?: string;
  lastContactedAt?: string;
}

// ---------------------------------------------------------------- Suppressions
export interface Suppression {
  id: ID;
  creatorId: ID | null;
  campaignId: ID | null;
  normalizedEmail?: string;
  normalizedTikTok?: string;
  reason: string;
  effectiveUntil?: string;
  note?: string;
}

// ---------------------------------------------------------------- Templates
export interface TemplateVersion {
  id: ID;
  campaignId: ID | null;
  internalName: string;
  version: number;
  subject: string;
  body: string;
  ctaPhrase?: string;
  createdAt?: string;
}

// ---------------------------------------------------------------- Imports / matching
export interface ImportBatch {
  id: ID;
  filename: string;
  recordCount: number;
  importedAt: string;
  status: string;
}

export interface IdentityResolution {
  id: ID;
  email?: string;
  tikTok?: string;
  status: 'auto_matched' | 'human_resolved' | 'ambiguous' | 'unresolved';
  resolvedCreatorId?: ID;
  candidateIds?: ID[];
  supersededById?: ID;
}

// ---------------------------------------------------------------- Audit / team
export interface AuditEntry {
  id: ID;
  tableName: string;
  recordId: string;
  action: 'insert' | 'update' | 'delete';
  oldValue?: unknown;
  newValue?: unknown;
  changedBy?: string;
  createdAt: string;
}

export interface TeamMember {
  userId: string;
  displayName: string;
  addedAt: string;
}

// ---------------------------------------------------------------- UI helpers
export interface Metric {
  label: string;
  value: number | string;
  delta?: string;
  tone?: 'neutral' | 'positive' | 'warning' | 'negative';
}

// ---------------------------------------------------------------- Work-model (aggregated creator row)
export type InterestState = 'contacted' | 'replied' | 'interested' | 'not_interested' | 'unknown';
export type SampleState = 'none' | 'requested' | 'approved' | 'shipped' | 'delivered' | 'content_posted';
export type DealState = 'none' | 'negotiating' | 'accepted' | 'completed';

export interface CreatorRow {
  id: ID;
  username: string;
  email: string;
  category: Creator['category'];
  campaignIds: ID[];
  interest: InterestState;
  sample: SampleState;
  deal: DealState;
  followupDue: boolean;
  journey: JourneyStage;
  lastActivity: string;
  nextAction: string;
}

export type WorkQueue =
  | 'interested'
  | 'sample_requested'
  | 'sample_approved'
  | 'deals'
  | 'followups';

// Workspace filter tabs.
export type WorkTab =
  | 'all'
  | 'contacted'
  | 'interested'
  | 'showcase_updated'
  | 'product_list_sent'
  | 'product_selected'
  | 'paid'
  | 'samples'
  | 'followups';

// ---------------------------------------------------------------- Outreach journey
export type JourneyStage =
  | 'outreach_sent'
  | 'showcase_updated'
  | 'product_list_sent'
  | 'product_selected'
  | 'sample_flow'
  | 'paid_negotiating'
  | 'deal_accepted'
  | 'deal_completed'
  | 'closed';

export interface TimelineEvent {
  kind: 'message_in' | 'message_out' | 'classification' | 'correction' | 'journey' | 'sample' | 'deal' | 'followup';
  at: string;
  summary: string;
  detail?: string;
  author?: 'creator' | 'me' | 'ai';
}

export interface WorkFilter {
  campaign?: string;
  status?: string;
  q?: string;
}

// Preset for jumping from Dashboard into the creator database.
export interface DbPreset {
  campaign?: string;
  journey?: string;
  interest?: string;
  sample?: string;
  paid?: string;
  followup?: 'all' | 'due';
  q?: string;
  openCreatorId?: ID;
}
