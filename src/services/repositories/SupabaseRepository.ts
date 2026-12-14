/**
 * SupabaseRepository — production implementation of `OutreachService`.
 *
 * Backed by the Hub project (`main`) tables:
 *   creators_mirror (read-only copy of the Creator Data Finder master data)
 *   outreach_threads / outreach_messages / outreach_classifications
 *   outreach_workflows / outreach_status_events / outreach_followup_tasks
 *   outreach_campaigns / outreach_import_batches
 *
 * Rules:
 *  - `creators_mirror` is NEVER written. Read-only by design.
 *  - AI only proposes (`outreach_classifications`). A status change is written
 *    exclusively by `recordStatusEvent`, reached through `decideCandidate`
 *    (explicit human confirmation).
 *  - Sample and Paid workflows are independent rows + event streams.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  AnalyticsFilters,
  AnalyticsReport,
  DashboardMetrics,
  CampaignContext,
  CampaignProduct,
  CandidateFilter,
  ClassificationCandidate,
  ClassificationDraft,
  CreatorEventFilter,
  CreatorEventRecord,
  CreatorId,
  CreatorMemory,
  CreatorMemoryInput,
  CreatorMonthlyFilter,
  CreatorMonthlyStats,
  CreatorQuery,
  CreatorRecord,
  CreatorSuppression,
  CreatorSuppressionInput,
  FollowupTask,
  FollowupTaskFilter,
  FollowupTaskInput,
  ImportBatch,
  ImportBatchInput,
  IngestLogEntry,
  Message,
  MessageFilter,
  MessageInput,
  MetricSummary,
  OutboxInput,
  OutboxItem,
  OutboxStatus,
  OutreachService,
  ReplyHistoryEntry,
  SendTimeBucket,
  StatusEvent,
  StatusEventFilter,
  StatusEventInput,
  SubjectPerformanceRow,
  Thread,
  ThreadFilter,
  Workflow,
  WorkflowStage,
  WorkflowType,
  ReplyTemplateMap,
  ReplyTemplate,
  TemplateAttachment,
} from '../../types/outreach'
import { DEFAULT_TEMPLATE_FOLDERS, type ReplyTemplateCategory } from '../../dashboard/data'
import { clampedPct } from '../../lib/metricRate'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const mapReplyTemplateRow = (r: any): ReplyTemplate => ({
  id: r.id ? String(r.id) : undefined,
  category: String(r.category ?? ''),
  name: String(r.name ?? ''),
  subject: String(r.subject ?? ''),
  body: String(r.body ?? ''),
  attachments: Array.isArray(r.attachments) ? (r.attachments as TemplateAttachment[]) : [],
})

// Creators are read live from the external Creator Data Finder project via the
// `creators-proxy` edge function (server-side secret, no mirror table). The old
// `creators_mirror` table is kept for reference but is no longer the source.
const CREATOR_PROXY_FN = 'creators-proxy'

interface CreatorRow {
  id: string
  email: string | null
  normalizedEmail: string | null
  tiktokLink: string | null
  normalizedTiktok: string | null
  followers: number | null
  createdAt: string | null
}

function mapCreatorRow(row: CreatorRow): CreatorRecord {
  return {
    id: String(row.id),
    email: row.email ?? undefined,
    normalizedEmail: row.normalizedEmail ?? undefined,
    tiktokLink: row.tiktokLink ?? undefined,
    normalizedTiktok: row.normalizedTiktok ?? undefined,
    followers: typeof row.followers === 'number' ? row.followers : undefined,
    createdAt: row.createdAt ?? undefined,
  }
}

/** Invoke the creators-proxy edge function and return mapped CreatorRecords. */
async function fetchCreatorsProxy(
  client: SupabaseClient,
  input: { search?: string; email?: string; id?: string; offset?: number; limit?: number },
): Promise<CreatorRecord[]> {
  const { data, error } = await client.functions.invoke(CREATOR_PROXY_FN, {
    body: input,
  })
  if (error) throw new Error(`creators-proxy: ${error.message}`)
  const payload = data as { ok?: boolean; error?: string; creators?: CreatorRow[] }
  if (!payload?.ok) throw new Error(`creators-proxy: ${payload?.error ?? 'unknown error'}`)
  return (payload.creators ?? []).map((row) => mapCreatorRow(row))
}

function throwSupabaseError(error: { message?: string; code?: string; details?: string }): never {
  throw new Error(`Supabase error: ${error.message ?? error.code ?? 'Unknown error'}`)
}

function idOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v)
}

function num(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function iso(v: unknown): string {
  return typeof v === 'string' && v ? v : new Date().toISOString()
}

// -- row mappers ------------------------------------------------------------

interface ThreadRow {
  id: number
  creator_id: number | null
  campaign_id: number | null
  subject: string | null
  created_at: string | null
  updated_at: string | null
  last_message_at: string | null
  archived_at: string | null
  manual_category: string | null
  goal: string | null
}

function mapThread(r: ThreadRow): Thread {
  return {
    id: String(r.id),
    creatorId: idOrNull(r.creator_id),
    campaignId: idOrNull(r.campaign_id),
    subject: r.subject ?? '',
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at ?? r.created_at),
    lastMessageAt: r.last_message_at ?? undefined,
    archivedAt: r.archived_at ?? null,
    manualCategory: r.manual_category ?? null,
    goal: r.goal ?? null,
  }
}

interface MessageRow {
  id: number
  thread_id: number
  creator_id: number | null
  campaign_id: number | null
  direction: 'inbound' | 'outbound'
  from_address: string | null
  to_address: string | null
  subject: string | null
  body: string | null
  sent_at: string | null
  received_at: string | null
  imported_at: string | null
  source: string | null
  import_batch_id: number | null
  message_hash: string | null
  match_status: 'matched' | 'unmatched' | 'ambiguous' | null
  is_duplicate: boolean | null
  outlook_message_id: string | null
  outlook_entry_id: string | null
}

function mapMessage(r: MessageRow): Message {
  return {
    id: String(r.id),
    threadId: String(r.thread_id),
    creatorId: idOrNull(r.creator_id),
    campaignId: idOrNull(r.campaign_id),
    direction: r.direction,
    fromAddress: r.from_address ?? undefined,
    toAddress: r.to_address ?? undefined,
    subject: r.subject ?? '',
    body: r.body ?? '',
    sentAt: iso(r.sent_at ?? r.received_at ?? r.imported_at),
    receivedAt: iso(r.received_at ?? r.sent_at ?? r.imported_at),
    importedAt: iso(r.imported_at),
    source: r.source ?? undefined,
    importBatchId: idOrNull(r.import_batch_id) ?? undefined,
    messageHash: r.message_hash ?? undefined,
    matchStatus: r.match_status ?? undefined,
    isDuplicate: Boolean(r.is_duplicate),
    outlookMessageId: r.outlook_message_id ?? undefined,
    outlookEntryId: r.outlook_entry_id ?? undefined,
  }
}

interface CandidateRow {
  id: number
  message_id: number
  workflow: WorkflowType | null
  proposed_status: string | null
  actor: 'creator' | 'user' | 'system'
  evidence_text: string | null
  confidence: number | string
  reason: string | null
  decision: 'pending' | 'confirmed' | 'rejected' | 'superseded'
  created_at: string | null
  decided_at: string | null
  decided_by: string | null
}

function mapCandidate(r: CandidateRow): ClassificationCandidate {
  return {
    id: String(r.id),
    messageId: String(r.message_id),
    workflow: r.workflow ?? undefined,
    proposedStatus: (r.proposed_status ?? undefined) as WorkflowStage | undefined,
    actor: r.actor,
    evidenceText: r.evidence_text ?? undefined,
    confidence: num(r.confidence),
    reason: r.reason ?? undefined,
    decision: r.decision,
    createdAt: iso(r.created_at),
    decidedAt: r.decided_at ?? undefined,
    decidedBy: r.decided_by ?? 'alex',
  }
}

interface StatusEventRow {
  id: number
  creator_id: number | null
  thread_id: number | null
  workflow_id: number
  workflow: WorkflowType
  status: string
  actor: 'creator' | 'user' | 'system'
  source: 'email' | 'manual'
  evidence_message_id: number | null
  evidence_quote: string | null
  manual_reason: string | null
  manual_notes: string | null
  prior_status: string | null
  confirmed_by: string
  confirmed_at: string
  correction_of_id: number | null
}

function mapStatusEvent(r: StatusEventRow): StatusEvent {
  return {
    id: String(r.id),
    creatorId: idOrNull(r.creator_id),
    threadId: r.thread_id === null ? '' : String(r.thread_id),
    workflowId: String(r.workflow_id),
    workflow: r.workflow,
    status: r.status as WorkflowStage,
    actor: r.actor,
    source: r.source,
    evidenceMessageId: idOrNull(r.evidence_message_id) ?? undefined,
    evidenceQuote: r.evidence_quote ?? undefined,
    manualReason: r.manual_reason ?? undefined,
    manualNotes: r.manual_notes ?? undefined,
    priorStatus: (r.prior_status ?? undefined) as WorkflowStage | undefined,
    confirmedBy: r.confirmed_by,
    confirmedAt: iso(r.confirmed_at),
    correctionOfId: idOrNull(r.correction_of_id) ?? undefined,
  }
}

interface WorkflowRow {
  id: number
  creator_id: number | null
  campaign_id: number | null
  type: WorkflowType
  created_at: string | null
  updated_at: string | null
}

function mapWorkflow(r: WorkflowRow): Workflow {
  return {
    id: String(r.id),
    creatorId: idOrNull(r.creator_id),
    campaignId: idOrNull(r.campaign_id),
    type: r.type,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at ?? r.created_at),
  }
}

interface TaskRow {
  id: number
  creator_id: number | null
  thread_id: number | null
  campaign_id: number | null
  status: 'suggested' | 'open' | 'completed' | 'dismissed'
  due_at: string | null
  note: string | null
  suggested_at: string | null
  created_at: string | null
  completed_at: string | null
  dismissed_at: string | null
}

function mapTask(r: TaskRow): FollowupTask {
  return {
    id: String(r.id),
    creatorId: idOrNull(r.creator_id),
    threadId: idOrNull(r.thread_id) ?? undefined,
    campaignId: idOrNull(r.campaign_id) ?? undefined,
    status: r.status,
    dueAt: r.due_at ?? undefined,
    note: r.note ?? undefined,
    suggestedAt: r.suggested_at ?? undefined,
    createdAt: iso(r.created_at),
    completedAt: r.completed_at ?? undefined,
    dismissedAt: r.dismissed_at ?? undefined,
  }
}

interface CampaignRow {
  id: number
  name: string
  brand: string | null
  status: 'draft' | 'active' | 'ended'
  offer: string | null
  commission_note: string | null
  live_required: boolean
  cta_phrase: string | null
  notes: string | null
  campaign_type?: 'one_off' | 'recurring' | null
  starts_at?: string | null
  ends_at?: string | null
  keywords?: string[] | null
  color?: string | null
  products: unknown
  created_at: string | null
  updated_at: string | null
}

function mapCampaign(r: CampaignRow): CampaignContext {
  const raw = Array.isArray(r.products) ? r.products : []
  const products: CampaignProduct[] = raw.map((p: any, i: number) => ({
    id: String(p?.id ?? `${r.id}-${i}`),
    campaignId: String(r.id),
    name: String(p?.name ?? ''),
    price: typeof p?.price === 'number' ? p.price : undefined,
    eligibilityNote: typeof p?.eligibilityNote === 'string' ? p.eligibilityNote : undefined,
    sortOrder: typeof p?.sortOrder === 'number' ? p.sortOrder : i,
  }))
  return {
    id: String(r.id),
    name: r.name,
    brand: r.brand ?? undefined,
    status: r.status,
    offer: r.offer ?? undefined,
    commissionNote: r.commission_note ?? undefined,
    liveRequired: Boolean(r.live_required),
    ctaPhrase: r.cta_phrase ?? undefined,
    notes: r.notes ?? undefined,
    campaignType: r.campaign_type ?? 'one_off',
    startsAt: r.starts_at ?? null,
    endsAt: r.ends_at ?? null,
    keywords: Array.isArray(r.keywords) ? r.keywords : [],
    color: r.color ?? null,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at ?? r.created_at),
    products,
  }
}

interface BatchRow {
  id: number
  filename: string
  kind: 'csv' | 'html'
  record_count: number
  status: 'processing' | 'completed' | 'failed'
  error_log: unknown
  imported_at: string
}

function mapBatch(r: BatchRow): ImportBatch {
  return {
    id: String(r.id),
    filename: r.filename,
    kind: r.kind,
    recordCount: r.record_count,
    status: r.status,
    errorLog: r.error_log ?? undefined,
    importedAt: iso(r.imported_at),
  }
}

interface SuppressionRow {
  id: number
  mode: 'deleted' | 'blocked'
  normalized_email: string | null
  normalized_tiktok: string | null
  reason: string | null
  created_by: string | null
  created_at: string | null
  restored_at: string | null
}

function mapSuppression(r: SuppressionRow): CreatorSuppression {
  return {
    id: String(r.id),
    mode: r.mode,
    normalizedEmail: r.normalized_email ?? undefined,
    normalizedTiktok: r.normalized_tiktok ?? undefined,
    reason: r.reason ?? undefined,
    createdBy: r.created_by ?? undefined,
    createdAt: iso(r.created_at),
    restoredAt: r.restored_at ?? null,
  }
}

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------

export class SupabaseRepository implements OutreachService {
  constructor(private readonly client: SupabaseClient) {}

  // -- Creators (read-only mirror) -------------------------------------------

  async resolveCreators(query: CreatorQuery): Promise<CreatorRecord[]> {
    if (query.search && query.search.trim()) {
      return fetchCreatorsProxy(this.client, {
        search: query.search.trim(),
        offset: query.offset ?? 0,
        limit: query.limit ?? 500,
      })
    }
    return fetchCreatorsProxy(this.client, {
      email: query.email ?? undefined,
      offset: query.offset ?? 0,
      limit: query.limit ?? 500,
    })
  }

  async getCreator(id: CreatorId): Promise<CreatorRecord | null> {
    if (!/^[0-9]+$/.test(id)) throw new Error(`Invalid creator id: ${JSON.stringify(id)}`)
    const creators = await fetchCreatorsProxy(this.client, { id })
    return creators[0] ?? null
  }

  async listAllCreators(): Promise<CreatorRecord[]> {
    const all: CreatorRecord[] = []
    // The proxy caps responses at 1000 rows/request regardless of the requested
    // limit, so page with a small size and keep going until a short page. Using
    // a large page here silently truncated the catalog at 1000 rows — dropping
    // high-id creators — which broke handle→conversation linking in the Performa
    // tab. Dedup by id as a guard against any overlap between pages.
    const LIMIT = 1000
    let offset = 0
    const seen = new Set<string>()
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const batch = await fetchCreatorsProxy(this.client, { offset, limit: LIMIT })
      for (const rec of batch) {
        if (rec.id && !seen.has(rec.id)) {
          seen.add(rec.id)
          all.push(rec)
        }
      }
      if (batch.length < LIMIT) break
      offset += LIMIT
      if (offset > 100000) break // safety guard
    }
    return all
  }

  // -- Creator suppression (Delete vs Block) -------------------------------

  async listSuppressions(): Promise<CreatorSuppression[]> {
    const { data, error } = await this.client
      .from('outreach_creator_suppression')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapSuppression(r as SuppressionRow))
  }

  async suppressCreator(input: CreatorSuppressionInput): Promise<CreatorSuppression> {
    const row: Record<string, unknown> = { mode: input.mode }
    if (input.normalizedEmail) row.normalized_email = input.normalizedEmail
    if (input.normalizedTiktok) row.normalized_tiktok = input.normalizedTiktok
    if (input.reason) row.reason = input.reason
    const { data, error } = await this.client
      .from('outreach_creator_suppression')
      .insert(row)
      .select('*')
      .single()
    if (error || !data) throwSupabaseError(error ?? { message: 'suppress insert failed' })
    return mapSuppression(data as SuppressionRow)
  }

  async restoreSuppression(id: string): Promise<void> {
    const { data: row, error: selErr } = await this.client
      .from('outreach_creator_suppression')
      .select('mode')
      .eq('id', Number(id))
      .maybeSingle()
    if (selErr) throwSupabaseError(selErr)
    if (!row) throw new Error(`Suppression ${id} not found`)
    if (row.mode === 'blocked') throw new Error('Blocked creators cannot be restored')
    const { error } = await this.client
      .from('outreach_creator_suppression')
      .update({ restored_at: new Date().toISOString() })
      .eq('id', Number(id))
    if (error) throwSupabaseError(error)
  }

  // -- Threads ---------------------------------------------------------------

  async listThreads(filter?: ThreadFilter): Promise<Thread[]> {
    let q = this.client.from('outreach_threads').select('*')
    if (filter?.creatorId) q = q.eq('creator_id', filter.creatorId)
    if (filter?.campaignId) q = q.eq('campaign_id', filter.campaignId)
    const limit = filter?.limit ?? 500
    const offset = filter?.offset ?? 0
    const { data, error } = await q.order('updated_at', { ascending: false }).range(offset, offset + limit - 1)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapThread(r as ThreadRow))
  }

  async getThread(id: string): Promise<Thread | null> {
    const { data, error } = await this.client.from('outreach_threads').select('*').eq('id', id).maybeSingle()
    if (error) throwSupabaseError(error)
    return data ? mapThread(data as ThreadRow) : null
  }

  // -- Messages --------------------------------------------------------------

  async listMessages(filter?: MessageFilter): Promise<Message[]> {
    let q = this.client.from('outreach_messages').select('*')
    if (filter?.threadId) q = q.eq('thread_id', filter.threadId)
    if (filter?.creatorId) q = q.eq('creator_id', filter.creatorId)
    // Load the full message history by default. A lower default (e.g. 1000)
    // silently truncates older conversations (ordered received_at desc), so
    // chats with history beyond the newest 1000 messages would disappear from
    // the UI. 20000 comfortably covers current data and future growth.
    const limit = filter?.limit ?? 20000
    const offset = filter?.offset ?? 0
    const { data, error } = await q
      .order('received_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .range(offset, offset + limit - 1)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapMessage(r as MessageRow))
  }

  async getMessage(id: string): Promise<Message | null> {
    const { data, error } = await this.client.from('outreach_messages').select('*').eq('id', id).maybeSingle()
    if (error) throwSupabaseError(error)
    return data ? mapMessage(data as MessageRow) : null
  }

  async addMessage(input: MessageInput): Promise<Message> {
    const threadId = input.threadId ?? (await this.resolveThreadId(input))

    const { data, error } = await this.client
      .from('outreach_messages')
      .insert({
        thread_id: threadId,
        creator_id: input.creatorId ?? null,
        campaign_id: input.campaignId ?? null,
        direction: input.direction,
        from_address: input.fromAddress ?? null,
        to_address: input.toAddress ?? null,
        subject: input.subject,
        body: input.body,
        sent_at: input.sentAt,
        received_at: input.receivedAt,
        source: input.source ?? null,
        import_batch_id: input.importBatchId ?? null,
        message_hash: input.messageHash ?? null,
        match_status: input.matchStatus ?? 'unmatched',
        is_duplicate: false,
      })
      .select('*')
      .single()

    if (error || !data) throwSupabaseError(error ?? { message: 'insert failed' })
    return mapMessage(data as MessageRow)
  }

  async deleteThread(threadId: string): Promise<void> {
    const { data: msgs } = await this.client.from('outreach_messages').select('id').eq('thread_id', threadId)
    const ids = (msgs ?? []).map((r) => r.id)
    if (ids.length > 0) {
      const { error: candErr } = await this.client.from('outreach_classifications').delete().in('message_id', ids)
      if (candErr) throwSupabaseError(candErr)
    }
    const { error: msgErr } = await this.client.from('outreach_messages').delete().eq('thread_id', threadId)
    if (msgErr) throwSupabaseError(msgErr)
    const { error: thrErr } = await this.client.from('outreach_threads').delete().eq('id', threadId)
    if (thrErr) throwSupabaseError(thrErr)
  }

  async setThreadArchived(threadId: string, archived: boolean): Promise<void> {
    const { error } = await this.client
      .from('outreach_threads')
      .update({ archived_at: archived ? new Date().toISOString() : null })
      .eq('id', threadId)
    if (error) throwSupabaseError(error)
  }

  async setThreadManualCategory(threadId: string, category: string | null): Promise<void> {
    const { error } = await this.client
      .from('outreach_threads')
      .update({ manual_category: category })
      .eq('id', threadId)
    if (error) throwSupabaseError(error)
  }

  async setThreadGoal(threadId: string, goal: string | null): Promise<void> {
    const { error } = await this.client
      .from('outreach_threads')
      .update({ goal })
      .eq('id', threadId)
    if (error) throwSupabaseError(error)
  }

  async listCreatorMemory(creatorId: CreatorId): Promise<CreatorMemory[]> {
    const { data, error } = await this.client
      .from('creator_memory')
      .select('*')
      .eq('creator_id', creatorId)
      .order('updated_at', { ascending: false })
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => ({
      id: String(r.id),
      creatorId: r.creator_id != null ? String(r.creator_id) : null,
      threadId: r.thread_id != null ? String(r.thread_id) : null,
      kind: r.kind,
      note: r.note,
      source: r.source,
      createdAt: r.created_at ?? undefined,
      updatedAt: r.updated_at ?? undefined,
    }))
  }

  async addCreatorMemory(input: CreatorMemoryInput): Promise<CreatorMemory> {
    const { data, error } = await this.client
      .from('creator_memory')
      .insert({
        creator_id: input.creatorId ?? null,
        thread_id: input.threadId ?? null,
        kind: input.kind,
        note: input.note,
        source: input.source ?? 'manual',
      })
      .select('*')
      .single()
    if (error) throwSupabaseError(error)
    return {
      id: String(data.id),
      creatorId: data.creator_id != null ? String(data.creator_id) : null,
      threadId: data.thread_id != null ? String(data.thread_id) : null,
      kind: data.kind,
      note: data.note,
      source: data.source,
      createdAt: data.created_at ?? undefined,
      updatedAt: data.updated_at ?? undefined,
    }
  }

  async getReplyTemplates(): Promise<ReplyTemplateMap> {
    // Load saved templates from the DB, grouped by category.
    const { data, error } = await this.client
      .from('outreach_reply_templates')
      .select('id,category,name,subject,body,attachments')
      .order('created_at', { ascending: true })
    if (error) throwSupabaseError(error)

    const savedByCat: Record<string, ReplyTemplate[]> = {}
    for (const r of data ?? []) {
      const cat = String(r.category ?? '')
      ;(savedByCat[cat] ??= []).push({
        id: r.id ? String(r.id) : undefined,
        category: cat,
        name: String(r.name ?? ''),
        subject: String(r.subject ?? ''),
        body: String(r.body ?? ''),
        attachments: Array.isArray(r.attachments) ? (r.attachments as TemplateAttachment[]) : [],
      })
    }

    // Seed default folders ONLY when a category has no saved rows yet. Once a
    // folder has saved templates we show exactly those — so editing a template
    // updates it instead of stacking a seed copy on top (which made saving a
    // template look like it created a brand-new duplicate).
    const result: ReplyTemplateMap = {}
    for (const cat of Object.keys(DEFAULT_TEMPLATE_FOLDERS)) {
      result[cat] =
        savedByCat[cat]?.length
          ? savedByCat[cat]
          : DEFAULT_TEMPLATE_FOLDERS[cat as ReplyTemplateCategory].map((t: ReplyTemplate) => ({ ...t }))
      delete savedByCat[cat]
    }
    // Any categories present in the DB but not in the default folder map.
    for (const cat of Object.keys(savedByCat)) result[cat] = savedByCat[cat]
    return result
  }

  async saveReplyTemplates(templates: ReplyTemplateMap): Promise<void> {
    const rows: Array<{
      category: string
      name: string
      subject: string
      body: string
      attachments: TemplateAttachment[]
    }> = []
    for (const [category, list] of Object.entries(templates)) {
      for (const t of list ?? []) {
        rows.push({
          category,
          name: t.name || '',
          subject: t.subject,
          body: t.body,
          attachments: Array.isArray(t.attachments) ? t.attachments : [],
        })
      }
    }
    const { error } = await this.client
      .from('outreach_reply_templates')
      .upsert(rows, { onConflict: 'owner_id,category,name' })
    if (error) throwSupabaseError(error)
  }

  /** All saved templates straight from the DB (no default-folder fallback). */
  async listSavedReplyTemplates(): Promise<ReplyTemplate[]> {
    const { data, error } = await this.client
      .from('outreach_reply_templates')
      .select('id,category,name,subject,body,attachments')
      .order('created_at', { ascending: true })
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapReplyTemplateRow(r))
  }

  async createReplyTemplate(input: {
    category?: string
    name: string
    subject: string
    body: string
  }): Promise<ReplyTemplate> {
    const { data, error } = await this.client
      .from('outreach_reply_templates')
      .insert({
        category: input.category || 'custom',
        name: input.name.trim(),
        subject: input.subject,
        body: input.body,
        attachments: [],
      })
      .select('id,category,name,subject,body,attachments')
      .single()
    if (error) throwSupabaseError(error)
    return mapReplyTemplateRow(data)
  }

  async updateReplyTemplate(
    id: string,
    patch: Partial<Pick<ReplyTemplate, 'category' | 'name' | 'subject' | 'body'>>,
  ): Promise<ReplyTemplate> {
    const col: Record<string, unknown> = {}
    if (patch.category !== undefined) col.category = patch.category
    if (patch.name !== undefined) col.name = patch.name.trim()
    if (patch.subject !== undefined) col.subject = patch.subject
    if (patch.body !== undefined) col.body = patch.body
    const { data, error } = await this.client
      .from('outreach_reply_templates')
      .update(col)
      .eq('id', id)
      .select('id,category,name,subject,body,attachments')
      .single()
    if (error) throwSupabaseError(error)
    return mapReplyTemplateRow(data)
  }

  async deleteReplyTemplate(id: string): Promise<void> {
    const { error } = await this.client.from('outreach_reply_templates').delete().eq('id', id)
    if (error) throwSupabaseError(error)
  }

  private async resolveThreadId(input: MessageInput): Promise<string> {
    const subject = input.subject ?? ''
    let q = this.client.from('outreach_threads').select('id,subject')
    if (input.creatorId) q = q.eq('creator_id', input.creatorId)
    else q = q.is('creator_id', null)
    const { data } = await q.order('updated_at', { ascending: false }).limit(100)
    const match = (data ?? []).find(
      (t: any) => String(t.subject ?? '').toLowerCase() === subject.toLowerCase(),
    )
    if (match) return String((match as any).id)

    const { data: created, error } = await this.client
      .from('outreach_threads')
      .insert({
        creator_id: input.creatorId ?? null,
        campaign_id: input.campaignId ?? null,
        subject,
      })
      .select('id')
      .single()
    if (error || !created) throwSupabaseError(error ?? { message: 'thread insert failed' })
    return String((created as any).id)
  }

  // -- Classifications -------------------------------------------------------

  async listCandidates(filter?: CandidateFilter): Promise<ClassificationCandidate[]> {
    let q = this.client.from('outreach_classifications').select('*')
    if (filter?.decision) q = q.eq('decision', filter.decision)
    if (filter?.workflow) q = q.eq('workflow', filter.workflow)
    if (filter?.messageId) q = q.eq('message_id', filter.messageId)
    const { data, error } = await q.order('created_at', { ascending: false }).limit(500)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapCandidate(r as CandidateRow))
  }

  async addClassificationCandidates(
    messageId: string,
    drafts: ClassificationDraft[],
  ): Promise<ClassificationCandidate[]> {
    if (!drafts.length) return []
    const rows = drafts.map((d) => ({
      message_id: messageId,
      workflow: d.workflow ?? null,
      proposed_status: d.proposedStatus ?? d.intent ?? 'needs_review',
      actor: d.actor,
      evidence_text: d.evidenceText ?? null,
      confidence: d.confidence,
      reason: d.reason ?? d.explanation ?? null,
      decision: 'pending' as const,
    }))
    const { data, error } = await this.client.from('outreach_classifications').insert(rows).select('*')
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapCandidate(r as CandidateRow))
  }

  async decideCandidate(
    candidateId: string,
    decision: 'confirmed' | 'rejected',
    opts?: { correctedStatus?: string; reason?: string },
  ): Promise<void> {
    const { data: cand, error } = await this.client
      .from('outreach_classifications')
      .select('*')
      .eq('id', candidateId)
      .maybeSingle()
    if (error) throwSupabaseError(error)
    if (!cand) throw new Error(`Candidate ${candidateId} not found`)
    const c = cand as CandidateRow

    if (decision === 'confirmed') {
      const status = opts?.correctedStatus ?? c.proposed_status
      if (!status) throw new Error('Cannot confirm a candidate that has no proposed status')
      if (!c.workflow) throw new Error('Cannot confirm a candidate that has no workflow')

      const { data: msg, error: msgErr } = await this.client
        .from('outreach_messages')
        .select('id,thread_id,creator_id')
        .eq('id', c.message_id)
        .maybeSingle()
      if (msgErr) throwSupabaseError(msgErr)
      if (!msg) throw new Error(`Message ${c.message_id} not found`)
      const m = msg as { id: number; thread_id: number; creator_id: number | null }

      const wf = await this.ensureWorkflow(idOrNull(m.creator_id), null, c.workflow)
      const hasEvidence = Boolean(c.evidence_text)

      await this.recordStatusEvent({
        creatorId: idOrNull(m.creator_id) ?? undefined,
        threadId: String(m.thread_id),
        workflowId: wf.id,
        workflow: c.workflow,
        status: status as WorkflowStage,
        actor: c.actor,
        source: hasEvidence ? 'email' : 'manual',
        evidenceMessageId: hasEvidence ? String(m.id) : undefined,
        evidenceQuote: hasEvidence ? c.evidence_text! : undefined,
        manualReason: hasEvidence
          ? undefined
          : opts?.reason ?? 'Confirmed by user without an email quote',
      })
    }

    const { error: upErr } = await this.client
      .from('outreach_classifications')
      .update({
        decision,
        decided_at: new Date().toISOString(),
        decided_by: 'alex',
      })
      .eq('id', candidateId)
    if (upErr) throwSupabaseError(upErr)
  }

  // -- Workflows -------------------------------------------------------------

  async listWorkflows(creatorId?: CreatorId): Promise<Workflow[]> {
    let q = this.client.from('outreach_workflows').select('*')
    if (creatorId) q = q.eq('creator_id', creatorId)
    const { data, error } = await q.order('id', { ascending: false }).limit(500)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapWorkflow(r as WorkflowRow))
  }

  async ensureWorkflow(
    creatorId: CreatorId | null,
    campaignId: string | null,
    type: WorkflowType,
  ): Promise<Workflow> {
    let q = this.client.from('outreach_workflows').select('*').eq('type', type)
    q = creatorId ? q.eq('creator_id', creatorId) : q.is('creator_id', null)
    q = campaignId ? q.eq('campaign_id', campaignId) : q.is('campaign_id', null)
    const { data: found, error } = await q.limit(1).maybeSingle()
    if (error) throwSupabaseError(error)
    if (found) return mapWorkflow(found as WorkflowRow)

    const { data, error: insErr } = await this.client
      .from('outreach_workflows')
      .insert({ creator_id: creatorId, campaign_id: campaignId, type })
      .select('*')
      .single()
    if (insErr || !data) throwSupabaseError(insErr ?? { message: 'workflow insert failed' })
    return mapWorkflow(data as WorkflowRow)
  }

  // -- Status events ---------------------------------------------------------

  async listStatusEvents(filter?: StatusEventFilter): Promise<StatusEvent[]> {
    let q = this.client.from('outreach_status_events').select('*')
    if (filter?.creatorId) q = q.eq('creator_id', filter.creatorId)
    if (filter?.workflowId) q = q.eq('workflow_id', filter.workflowId)
    if (filter?.workflow) q = q.eq('workflow', filter.workflow)
    const { data, error } = await q.order('confirmed_at', { ascending: false }).limit(500)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapStatusEvent(r as StatusEventRow))
  }

  async recordStatusEvent(input: StatusEventInput): Promise<StatusEvent> {
    // Resolve the workflow FK. Manual advances (e.g. dragging a Sample/Paid
    // stage forward) don't always carry an existing workflow row. If the id is
    // missing/blank, ensure a workflow exists for (creator, type) rather than
    // sending an empty string into the bigint column — which Postgres rejects
    // with `invalid input syntax for type bigint: ""`.
    let workflowId = input.workflowId
    if (!workflowId && input.workflow) {
      const wf = await this.ensureWorkflow(input.creatorId ?? null, null, input.workflow)
      workflowId = wf.id
    }
    if (!workflowId) throw new Error('workflowId is required to record a status event')

    const { data, error } = await this.client
      .from('outreach_status_events')
      .insert({
        creator_id: input.creatorId ?? null,
        thread_id: input.threadId || null,
        workflow_id: workflowId,
        workflow: input.workflow,
        status: input.status,
        actor: input.actor,
        source: input.source,
        evidence_message_id: input.evidenceMessageId ?? null,
        evidence_quote: input.evidenceQuote ?? null,
        manual_reason: input.manualReason ?? null,
        manual_notes: input.manualNotes ?? null,
        prior_status: input.priorStatus ?? null,
        correction_of_id: input.correctionOfId ?? null,
      })
      .select('*')
      .single()
    if (error || !data) throwSupabaseError(error ?? { message: 'status event insert failed' })
    return mapStatusEvent(data as StatusEventRow)
  }

  // -- Event track (Fase A, reads-only) --------------------------------------

  async listUnconsumedEvents(filter?: CreatorEventFilter): Promise<CreatorEventRecord[]> {
    let q = this.client.from('outreach_creator_events').select('*')
    if (filter?.creator) q = q.eq('creator', filter.creator)
    if (filter?.consumed !== undefined) q = q.eq('consumed_by_outbox', filter.consumed)
    if (filter?.kind) q = q.eq('kind', filter.kind)
    const limit = filter?.limit ?? 200
    const { data, error } = await q.order('data_date', { ascending: false }).limit(Math.max(1, Math.min(500, limit)))
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapCreatorEvent(r as CreatorEventRow))
  }

  async listCreatorMonthly(filter?: CreatorMonthlyFilter): Promise<CreatorMonthlyStats[]> {
    let q = this.client.from('outreach_creator_monthly').select('*')
    if (filter?.creator) q = q.eq('creator', filter.creator)
    if (filter?.month) q = q.eq('month', filter.month)
    const limit = filter?.limit ?? 500
    const { data, error } = await q.order('month', { ascending: false }).limit(Math.max(1, Math.min(1000, limit)))
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapCreatorMonthly(r as CreatorMonthlyRow))
  }

  // -- Follow-up tasks -------------------------------------------------------

  async listFollowupTasks(filter?: FollowupTaskFilter): Promise<FollowupTask[]> {
    let q = this.client.from('outreach_followup_tasks').select('*')
    if (filter?.creatorId) q = q.eq('creator_id', filter.creatorId)
    if (filter?.status) q = q.eq('status', filter.status)
    const { data, error } = await q.order('created_at', { ascending: false }).limit(500)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapTask(r as TaskRow))
  }

  async createFollowupTask(input: FollowupTaskInput): Promise<FollowupTask> {
    const { data, error } = await this.client
      .from('outreach_followup_tasks')
      .insert({
        creator_id: input.creatorId ?? null,
        thread_id: input.threadId ?? null,
        campaign_id: input.campaignId ?? null,
        status: input.status ?? 'open',
        due_at: input.dueAt ?? null,
        note: input.note ?? null,
        suggested_at: input.status === 'suggested' ? new Date().toISOString() : null,
      })
      .select('*')
      .single()
    if (error || !data) throwSupabaseError(error ?? { message: 'task insert failed' })
    return mapTask(data as TaskRow)
  }

  async updateFollowupTask(
    id: string,
    patch: Partial<Pick<FollowupTask, 'status' | 'dueAt' | 'note'>>,
  ): Promise<FollowupTask> {
    const update: Record<string, unknown> = {}
    if (patch.status !== undefined) {
      update.status = patch.status
      update.completed_at = patch.status === 'completed' ? new Date().toISOString() : null
      update.dismissed_at = patch.status === 'dismissed' ? new Date().toISOString() : null
    }
    if (patch.dueAt !== undefined) update.due_at = patch.dueAt
    if (patch.note !== undefined) update.note = patch.note

    const { data, error } = await this.client
      .from('outreach_followup_tasks')
      .update(update)
      .eq('id', id)
      .select('*')
      .single()
    if (error || !data) throwSupabaseError(error ?? { message: 'task update failed' })
    return mapTask(data as TaskRow)
  }

  // -- Campaigns -------------------------------------------------------------

  async listCampaigns(): Promise<CampaignContext[]> {
    const { data, error } = await this.client
      .from('outreach_campaigns')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapCampaign(r as CampaignRow))
  }

  async getCampaign(id: string): Promise<CampaignContext | null> {
    const { data, error } = await this.client.from('outreach_campaigns').select('*').eq('id', id).maybeSingle()
    if (error) throwSupabaseError(error)
    return data ? mapCampaign(data as CampaignRow) : null
  }

  async createCampaign(input: Omit<CampaignContext, 'id' | 'createdAt' | 'updatedAt' | 'products'>): Promise<CampaignContext> {
    const { data, error } = await this.client
      .from('outreach_campaigns')
      .insert({
        name: input.name,
        brand: input.brand || null,
        status: input.status,
        offer: input.offer || null,
        commission_note: input.commissionNote || null,
        live_required: input.liveRequired,
        cta_phrase: input.ctaPhrase || null,
        notes: input.notes || null,
        campaign_type: input.campaignType,
        starts_at: input.startsAt || null,
        ends_at: input.endsAt || null,
        keywords: input.keywords ?? [],
        color: input.color || null,
        products: [],
      })
      .select('*')
      .single()
    if (error) throwSupabaseError(error)
    return mapCampaign(data as CampaignRow)
  }

  async updateCampaign(id: string, patch: Partial<Omit<CampaignContext, 'id' | 'createdAt' | 'updatedAt' | 'products'>>): Promise<CampaignContext> {
    const update: Record<string, unknown> = {}
    if (patch.name !== undefined) update.name = patch.name
    if (patch.brand !== undefined) update.brand = patch.brand || null
    if (patch.status !== undefined) update.status = patch.status
    if (patch.offer !== undefined) update.offer = patch.offer || null
    if (patch.commissionNote !== undefined) update.commission_note = patch.commissionNote || null
    if (patch.liveRequired !== undefined) update.live_required = patch.liveRequired
    if (patch.ctaPhrase !== undefined) update.cta_phrase = patch.ctaPhrase || null
    if (patch.notes !== undefined) update.notes = patch.notes || null
    if (patch.campaignType !== undefined) update.campaign_type = patch.campaignType
    if (patch.startsAt !== undefined) update.starts_at = patch.startsAt || null
    if (patch.endsAt !== undefined) update.ends_at = patch.endsAt || null
    if (patch.keywords !== undefined) update.keywords = patch.keywords ?? []
    if (patch.color !== undefined) update.color = patch.color || null
    update.updated_at = new Date().toISOString()
    const { data, error } = await this.client
      .from('outreach_campaigns')
      .update(update)
      .eq('id', Number(id))
      .select('*')
      .single()
    if (error) throwSupabaseError(error)
    return mapCampaign(data as CampaignRow)
  }

  // -- Import ----------------------------------------------------------------

  async importMessages(input: ImportBatchInput): Promise<ImportBatch> {
    const { data: batch, error: batchErr } = await this.client
      .from('outreach_import_batches')
      .insert({
        filename: input.filename,
        kind: input.kind,
        record_count: input.messages.length,
        status: 'processing',
      })
      .select('*')
      .single()
    if (batchErr || !batch) throwSupabaseError(batchErr ?? { message: 'batch insert failed' })
    const batchRow = batch as BatchRow

    const errors: Array<{ row: number; message: string }> = []
    let inserted = 0
    let duplicates = 0

    for (let i = 0; i < input.messages.length; i++) {
      const m = input.messages[i]
      try {
        if (m.messageHash) {
          const { data: dup } = await this.client
            .from('outreach_messages')
            .select('id')
            .eq('message_hash', m.messageHash)
            .maybeSingle()
          if (dup) {
            duplicates++
            continue
          }
        }
        await this.addMessage({ ...m, importBatchId: String(batchRow.id) })
        inserted++
      } catch (e) {
        errors.push({ row: i + 1, message: e instanceof Error ? e.message : String(e) })
      }
    }

    const status = errors.length ? (inserted ? 'completed' : 'failed') : 'completed'
    const { data: updated, error: upErr } = await this.client
      .from('outreach_import_batches')
      .update({
        record_count: inserted,
        status,
        error_log: errors.length ? errors : null,
      })
      .eq('id', batchRow.id)
      .select('*')
      .single()
    if (upErr) throwSupabaseError(upErr)

    const result = mapBatch((updated ?? batchRow) as BatchRow)
    return { ...result, summary: { inserted, duplicatesSkipped: duplicates, rowErrors: errors.length } }
  }

  async listImportBatches(): Promise<ImportBatch[]> {
    const { data, error } = await this.client
      .from('outreach_import_batches')
      .select('*')
      .order('imported_at', { ascending: false })
      .limit(100)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapBatch(r as BatchRow))
  }

  // -- Analytics -------------------------------------------------------------

  async getAnalytics(filters?: AnalyticsFilters): Promise<AnalyticsReport> {
    // Summary counts come from a read-only SQL view (`v_outreach_analytics_summary`)
    // so we don't pull up to 20k messages + 20k status events into the browser.
    // If the view is missing/unavailable (e.g. before this migration is applied),
    // we fall back to the historical JS aggregation — nothing can break.
    let summary: MetricSummary
    try {
      const { data: v, error: vErr } = await this.client
        .from('v_outreach_analytics_summary')
        .select('*')
        .single()
      if (vErr) throw vErr
      const row = v as {
        emails_sent?: number
        unique_creators_contacted?: number
        replies?: number
        replied_creators_contacted?: number
        interested?: number
        showcase_updated?: number
        product_list_sent?: number
        product_selected?: number
        sample_requested?: number
        sample_approved?: number
        paid_negotiating?: number
        paid_offer_sent?: number
        paid_accepted?: number
        paid_completed?: number
      }
      const n = (x: number | undefined) => Number(x ?? 0)
      const pct = clampedPct
      const contacted = n(row.unique_creators_contacted)
      const repliedCreators = n(row.replied_creators_contacted)
      const productListSent = n(row.product_list_sent)
      const productSelected = n(row.product_selected)
      const sampleRequested = n(row.sample_requested)
      const sampleApproved = n(row.sample_approved)
      const paidOfferSent = n(row.paid_offer_sent)
      const paidAccepted = n(row.paid_accepted)
      const interested = n(row.interested)
      const showcaseUpdated = n(row.showcase_updated)
      const paidNegotiating = n(row.paid_negotiating)
      const paidCompleted = n(row.paid_completed)
      summary = {
        emailsSent: n(row.emails_sent),
        uniqueCreatorsContacted: contacted,
        replies: n(row.replies),
        interested,
        showcaseUpdated,
        productListSent,
        productSelected,
        sampleRequested,
        sampleApproved,
        paidNegotiating,
        paidOfferSent,
        paidAccepted,
        paidCompleted,
        replyRate: pct(repliedCreators, contacted),
        conversionRates: {
          interested: pct(interested, contacted),
          showcaseUpdated: pct(showcaseUpdated, contacted),
          productSelection: pct(productSelected, productListSent),
          sampleRequest: pct(sampleRequested, productSelected),
          sampleApproval: pct(sampleApproved, sampleRequested),
          paidNegotiation: pct(paidNegotiating, contacted),
          paidAcceptance: pct(paidAccepted, paidOfferSent),
          paidCompletion: pct(paidCompleted, paidAccepted),
        } as Record<string, number>,
      }
    } catch {
      // Fallback: replicate the original JS aggregation. Kept so the view is
      // never a hard dependency (e.g. the migration hasn't been applied yet).
      const fallback = await this.getAnalyticsLegacy(filters)
      summary = fallback.summary
      return {
        period: { from: filters?.from, to: filters?.to },
        summary,
        subjects: fallback.subjects,
        sendTime: fallback.sendTime,
      }
    }

    // Subject performance + send-time buckets need per-message rows. These are
    // bounded (latest 10k messages, filtered to the analytic window) rather than
    // unbounded, so the report stays fast as data grows.
    let mq = this.client
      .from('outreach_messages')
      .select('id,thread_id,creator_id,direction,subject,sent_at,received_at,imported_at')
    if (filters?.from) mq = mq.gte('received_at', filters.from)
    if (filters?.to) mq = mq.lte('received_at', filters.to)
    const { data: msgData, error: msgErr } = await mq.limit(10000)
    if (msgErr) throwSupabaseError(msgErr)

    const { data: threadData } = await this.client
      .from('outreach_threads')
      .select('id,subject')
      .limit(5000)
    const threadSubject = new Map<number, string | null>(
      (threadData ?? []).map((t) => [Number((t as any).id), (t as any).subject as string | null]),
    )

    const messages = (msgData ?? []) as Array<{
      id: number
      thread_id: number
      creator_id: number | null
      direction: 'inbound' | 'outbound'
      subject: string | null
      sent_at: string | null
      received_at: string | null
      imported_at: string | null
    }>

    const outbound = messages.filter((m) => m.direction === 'outbound')
    const inbound = messages.filter((m) => m.direction === 'inbound')
    const inboundThreads = new Set(inbound.map((m) => m.thread_id))

    // Clamped at 100% (see clampedPct — data quirk can otherwise show >100%).
    const pct = clampedPct

    // Subject performance: outbound counts + inbound replies in the same thread.
    // Grouped by the thread's real subject (falls back to the message subject
    // when a thread has none), so template-filled outbound subjects like
    // "Your interest in Creator Outreach" don't swallow the real campaigns.
    const normSubject = (s: string) => s.replace(/^(re|fw|fwd)\s*:\s*/i, '').trim() || '(no subject)'
    const subjectMap = new Map<string, { sent: number; replied: number }>()
    for (const m of outbound) {
      const key = normSubject(threadSubject.get(m.thread_id as number) ?? m.subject ?? '(no subject)')
      const row = subjectMap.get(key) ?? { sent: 0, replied: 0 }
      row.sent++
      if (inboundThreads.has(m.thread_id)) row.replied++
      subjectMap.set(key, row)
    }
    const subjects: SubjectPerformanceRow[] = [...subjectMap.entries()]
      .map(([subject, v]) => ({ subject, sent: v.sent, replied: v.replied, replyRate: pct(v.replied, v.sent) }))
      .sort((a, b) => b.sent - a.sent)
      .slice(0, 20)

    // Send-time buckets by weekday+hour in Asia/Jakarta.
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      hour: '2-digit',
      hour12: false,
    })
    const bucketMap = new Map<string, { sent: number; replied: number }>()
    for (const m of outbound) {
      const when = m.sent_at ?? m.received_at ?? m.imported_at
      if (!when) continue
      const parts = fmt.formatToParts(new Date(when))
      const day = parts.find((p) => p.type === 'weekday')?.value ?? '?'
      const hour = parts.find((p) => p.type === 'hour')?.value ?? '??'
      const key = `${day} ${hour}`
      const row = bucketMap.get(key) ?? { sent: 0, replied: 0 }
      row.sent++
      if (inboundThreads.has(m.thread_id)) row.replied++
      bucketMap.set(key, row)
    }
    const sendTime: SendTimeBucket[] = [...bucketMap.entries()]
      .map(([key, v]) => ({ key, sent: v.sent, replied: v.replied, rate: pct(v.replied, v.sent) }))
      .sort((a, b) => b.sent - a.sent)

    return {
      period: { from: filters?.from, to: filters?.to },
      summary,
      subjects,
      sendTime,
    }
  }

  /** Historical JS aggregation for analytics (fallback if the view is missing). */
  private async getAnalyticsLegacy(filters?: AnalyticsFilters): Promise<AnalyticsReport> {
    let mq = this.client
      .from('outreach_messages')
      .select('id,thread_id,creator_id,direction,subject,sent_at,received_at,imported_at')
    if (filters?.from) mq = mq.gte('received_at', filters.from)
    if (filters?.to) mq = mq.lte('received_at', filters.to)
    const { data: msgData, error: msgErr } = await mq.limit(20000)
    if (msgErr) throwSupabaseError(msgErr)

    let eq = this.client.from('outreach_status_events').select('creator_id,workflow,status,confirmed_at')
    if (filters?.workflow) eq = eq.eq('workflow', filters.workflow)
    const { data: evData, error: evErr } = await eq.limit(20000)
    if (evErr) throwSupabaseError(evErr)

    const { data: threadData } = await this.client
      .from('outreach_threads')
      .select('id,subject')
      .limit(5000)
    const threadSubject = new Map<number, string | null>(
      (threadData ?? []).map((t) => [Number((t as any).id), (t as any).subject as string | null]),
    )

    const messages = (msgData ?? []) as Array<{
      id: number
      thread_id: number
      creator_id: number | null
      direction: 'inbound' | 'outbound'
      subject: string | null
      sent_at: string | null
      received_at: string | null
      imported_at: string | null
    }>
    const events = (evData ?? []) as Array<{
      creator_id: number | null
      workflow: WorkflowType
      status: string
      confirmed_at: string
    }>

    const outbound = messages.filter((m) => m.direction === 'outbound')
    const inbound = messages.filter((m) => m.direction === 'inbound')

    const contacted = new Set(outbound.map((m) => m.creator_id).filter((v): v is number => v !== null))
    const repliedCreators = new Set(inbound.map((m) => m.creator_id).filter((v): v is number => v !== null))

    const creatorsWith = (workflow: WorkflowType, status: string) =>
      new Set(
        events
          .filter((e) => e.workflow === workflow && e.status === status && e.creator_id !== null)
          .map((e) => e.creator_id as number),
      )

    const interested = creatorsWith('sample', 'interested')
    const showcaseUpdated = creatorsWith('sample', 'showcase_updated')
    const productListSent = creatorsWith('sample', 'product_list_sent')
    const productSelected = creatorsWith('sample', 'product_selected')
    const sampleRequested = creatorsWith('sample', 'sample_requested')
    const sampleApproved = creatorsWith('sample', 'sample_approved')
    const paidNegotiating = creatorsWith('paid', 'negotiating')
    const paidOfferSent = creatorsWith('paid', 'offer_sent')
    const paidAccepted = creatorsWith('paid', 'accepted')
    const paidCompleted = creatorsWith('paid', 'completed')

    // Clamped at 100% (see clampedPct — data quirk can otherwise show >100%).
    const pct = clampedPct
    const contactedCount = contacted.size

    const summary: MetricSummary = {
      emailsSent: outbound.length,
      uniqueCreatorsContacted: contactedCount,
      replies: inbound.length,
      interested: interested.size,
      showcaseUpdated: showcaseUpdated.size,
      productListSent: productListSent.size,
      productSelected: productSelected.size,
      sampleRequested: sampleRequested.size,
      sampleApproved: sampleApproved.size,
      paidNegotiating: paidNegotiating.size,
      paidOfferSent: paidOfferSent.size,
      paidAccepted: paidAccepted.size,
      paidCompleted: paidCompleted.size,
      replyRate: pct(repliedCreators.size, contactedCount),
      conversionRates: {
        interested: pct(interested.size, contactedCount),
        showcaseUpdated: pct(showcaseUpdated.size, contactedCount),
        productSelection: pct(productSelected.size, productListSent.size),
        sampleRequest: pct(sampleRequested.size, productSelected.size),
        sampleApproval: pct(sampleApproved.size, sampleRequested.size),
        paidNegotiation: pct(paidNegotiating.size, contactedCount),
        paidAcceptance: pct(paidAccepted.size, paidOfferSent.size),
        paidCompletion: pct(paidCompleted.size, paidAccepted.size),
      } as Record<string, number>,
    }

    const inboundThreads = new Set(inbound.map((m) => m.thread_id))
    const normSubject = (s: string) => s.replace(/^(re|fw|fwd)\s*:\s*/i, '').trim() || '(no subject)'
    const subjectMap = new Map<string, { sent: number; replied: number }>()
    for (const m of outbound) {
      const key = normSubject(threadSubject.get(m.thread_id as number) ?? m.subject ?? '(no subject)')
      const row = subjectMap.get(key) ?? { sent: 0, replied: 0 }
      row.sent++
      if (inboundThreads.has(m.thread_id)) row.replied++
      subjectMap.set(key, row)
    }
    const subjects: SubjectPerformanceRow[] = [...subjectMap.entries()]
      .map(([subject, v]) => ({ subject, sent: v.sent, replied: v.replied, replyRate: pct(v.replied, v.sent) }))
      .sort((a, b) => b.sent - a.sent)
      .slice(0, 20)

    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      hour: '2-digit',
      hour12: false,
    })
    const bucketMap = new Map<string, { sent: number; replied: number }>()
    for (const m of outbound) {
      const when = m.sent_at ?? m.received_at ?? m.imported_at
      if (!when) continue
      const parts = fmt.formatToParts(new Date(when))
      const day = parts.find((p) => p.type === 'weekday')?.value ?? '?'
      const hour = parts.find((p) => p.type === 'hour')?.value ?? '??'
      const key = `${day} ${hour}`
      const row = bucketMap.get(key) ?? { sent: 0, replied: 0 }
      row.sent++
      if (inboundThreads.has(m.thread_id)) row.replied++
      bucketMap.set(key, row)
    }
    const sendTime: SendTimeBucket[] = [...bucketMap.entries()]
      .map(([key, v]) => ({ key, sent: v.sent, replied: v.replied, rate: pct(v.replied, v.sent) }))
      .sort((a, b) => b.sent - a.sent)

    return {
      period: { from: filters?.from, to: filters?.to },
      summary,
      subjects,
      sendTime,
    }
  }

  async getDashboardMetrics(): Promise<DashboardMetrics> {
    const { data, error } = await this.client.rpc('get_dashboard_metrics')
    if (error) throwSupabaseError(error)
    if (!data) return { followups: 0 }
    const d = data as { followups?: number; followUpStages?: { 1?: number; 2?: number; 3?: number; 4?: number } }
    const stages = d.followUpStages
    return {
      followups: Number(d.followups ?? 0),
      followUpStages: stages
        ? { 1: Number(stages[1] ?? 0), 2: Number(stages[2] ?? 0), 3: Number(stages[3] ?? 0), 4: Number(stages[4] ?? 0) }
        : undefined,
    }
  }

  async listFollowupDueThreadIds(): Promise<string[]> {
    const { data, error } = await this.client.rpc('get_followup_due_threads')
    if (error) throwSupabaseError(error)
    return (data ?? []).map(String)
  }

  // -- Outbox -------------------------------------------------------------------------------------------------------------------------

  async listOutbox(filter?: { status?: OutboxStatus; limit?: number; offset?: number }): Promise<OutboxItem[]> {
    let q = this.client.from('outreach_outbox').select('*')
    if (filter?.status) q = q.eq('status', filter.status)
    const limit = filter?.limit ?? 200
    const offset = filter?.offset ?? 0
    const { data, error } = await q.order('created_at', { ascending: false }).range(offset, offset + limit - 1)
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapOutboxRow(r as OutboxRow))
  }

  async createOutboxDraft(input: OutboxInput): Promise<OutboxItem> {
    // Dedup: skip if there's already an active (not terminal) queued reply for
    // the same thread + recipient + subject. Prevents accidental double-sends
    // from piling up rows in the outbox (which eats DB and can double-send).
    if (input.threadId) {
      const { data: existing, error: dupErr } = await this.client
        .from('outreach_outbox')
        .select('*')
        .eq('thread_id', Number(input.threadId))
        .eq('to_address', input.toAddress.trim())
        .eq('subject', input.subject.trim())
        .eq('body', input.body.trim())
        .in('status', ['draft', 'approved', 'sending'])
        .limit(1)
      if (dupErr) throwSupabaseError(dupErr)
      if (existing && existing.length > 0) {
        return mapOutboxRow(existing[0] as OutboxRow)
      }
    }
    const insertPayload = {
      thread_id: input.threadId ? Number(input.threadId) : null,
      creator_id: input.creatorId ? Number(input.creatorId) : null,
      campaign_id: input.campaignId ? Number(input.campaignId) : null,
      in_reply_to_message_id: input.inReplyToMessageId ? Number(input.inReplyToMessageId) : null,
      reply_to_outlook_id: input.replyToOutlookId?.trim() || null,
      to_address: input.toAddress.trim(),
      cc_address: input.ccAddress?.trim() || null,
      subject: input.subject.trim(),
      body: input.body,
      status: input.status === 'approved' ? 'approved' : 'draft',
      scheduled_at: input.scheduledAt || null,
      approved_at: input.status === 'approved' ? new Date().toISOString() : null,
      idempotency_key: input.idempotencyKey?.trim() || null,
      attachment_url: input.attachment?.url ?? null,
      attachment_name: input.attachment?.name ?? null,
      attachment_mime: input.attachment?.mime ?? null,
      attachments: input.attachments ?? [],
      priority: input.priority ?? 0,
    }
    const { data, error } = await this.client
      .from('outreach_outbox')
      .insert(insertPayload)
      .select('*')
      .single()
    if (error) {
      // The outbox row's FK to creators_mirror fails when the linked creator is
      // stale/missing from the mirror. Retry once without the creator link — the
      // reply still goes to the right address, and the thread keeps its creator
      // ref. (Mirrors the composer + bulk fallbacks.)
      const msg = String(error?.message ?? error)
      if (msg.includes('is not present in table') || (msg.includes('foreign key') && msg.includes('creator_id'))) {
        const retry = await this.client
          .from('outreach_outbox')
          .insert({ ...insertPayload, creator_id: null })
          .select('*')
          .single()
        if (retry.error) throwSupabaseError(retry.error)
        return mapOutboxRow(retry.data as OutboxRow)
      }
      throwSupabaseError(error)
    }
    return mapOutboxRow(data as OutboxRow)
  }

  async findPendingReply(input: { threadId?: string; toAddress: string; subject: string; body: string }): Promise<OutboxItem | null> {
    let q = this.client
      .from('outreach_outbox')
      .select('*')
      .eq('to_address', input.toAddress.trim())
      .eq('subject', input.subject.trim())
      .eq('body', input.body.trim())
      .in('status', ['draft', 'approved', 'sending'])
      .limit(1)
    if (input.threadId) q = q.eq('thread_id', Number(input.threadId))
    const { data, error } = await q
    if (error) throwSupabaseError(error)
    if (!data || data.length === 0) return null
    return mapOutboxRow(data[0] as OutboxRow)
  }

  async approveOutbox(id: string): Promise<OutboxItem> {
    const { data, error } = await this.client
      .from('outreach_outbox')
      .update({ status: 'approved', approved_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single()
    if (error) throwSupabaseError(error)
    return mapOutboxRow(data as OutboxRow)
  }

  async cancelOutbox(id: string): Promise<OutboxItem> {
    const { data, error } = await this.client
      .from('outreach_outbox')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single()
    if (error) throwSupabaseError(error)
    return mapOutboxRow(data as OutboxRow)
  }

  async requeueStaleOutbox(ageMinutes = 15): Promise<number> {
    const { data, error } = await this.client.rpc('requeue_stale_outbox', {
      p_age_minutes: ageMinutes,
    })
    if (error) throwSupabaseError(error)
    return Number(data) || 0
  }

  async retryFailedOutbox(limit = 100): Promise<number> {
    const { data, error } = await this.client.rpc('retry_failed_outbox', {
      p_limit: limit,
    })
    if (error) throwSupabaseError(error)
    return Number(data) || 0
  }

  /** Recent sent replies (newest first) — used to personalize AI drafts. */
  async listReplyHistory(limit = 50): Promise<ReplyHistoryEntry[]> {
    const { data, error } = await this.client
      .from('outreach_reply_history')
      .select('*')
      .order('sent_at', { ascending: false })
      .limit(Math.max(1, Math.min(500, limit)))
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapReplyHistoryRow(r as ReplyHistoryRow))
  }

  async listIngestLog(limit = 100): Promise<IngestLogEntry[]> {
    const { data, error } = await this.client
      .from('outreach_ingest_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(Math.max(1, Math.min(500, limit)))
    if (error) throwSupabaseError(error)
    return (data ?? []).map((r) => mapIngestLogRow(r as IngestLogRow))
  }
}

// ---------------------------------------------------------------------------
// Ingest log row mapping
// ---------------------------------------------------------------------------

interface IngestLogRow {
  id: number
  created_at: string
  direction: string | null
  from_email: string | null
  to_email: string | null
  subject: string | null
  body_len: number | null
  outcome: string
  reason: string | null
  match_status: string | null
  creator_id: number | null
  thread_id: number | null
  message_id: number | null
  detail: string | null
}

function mapIngestLogRow(r: IngestLogRow): IngestLogEntry {
  return {
    id: String(r.id),
    createdAt: r.created_at,
    direction: r.direction,
    fromEmail: r.from_email,
    toEmail: r.to_email,
    subject: r.subject,
    bodyLen: r.body_len,
    outcome: r.outcome,
    reason: r.reason,
    matchStatus: r.match_status,
    creatorId: r.creator_id != null ? String(r.creator_id) : null,
    threadId: r.thread_id != null ? String(r.thread_id) : null,
    messageId: r.message_id != null ? String(r.message_id) : null,
    detail: r.detail,
  }
}

// ---------------------------------------------------------------------------
// Event-track row mapping
// ---------------------------------------------------------------------------

interface CreatorEventRow {
  id: number
  creator: string | null
  kind: string | null
  month: string | null
  data_date: string | null
  value: number | null
  date_basis: string | null
  evidence: unknown | null
  consumed_by_outbox: boolean | null
  created_at: string | null
}

function mapCreatorEvent(r: CreatorEventRow): CreatorEventRecord {
  const kind = r.kind === 'showcase' || r.kind === 'gmv' || r.kind === 'posting' ? r.kind : 'gmv'
  return {
    id: String(r.id),
    creator: r.creator ?? '',
    kind,
    month: r.month ?? null,
    dataDate: r.data_date ?? null,
    value: r.value,
    dateBasis: r.date_basis ?? null,
    evidence: r.evidence ?? undefined,
    consumed: !!r.consumed_by_outbox,
    createdAt: iso(r.created_at),
  }
}

interface CreatorMonthlyRow {
  id: number
  creator: string | null
  month: string | null
  gmv: number | null
  video_gmv: number | null
  live_gmv: number | null
  videos: number | null
  live_streams: number | null
  showcase_products: number | null
  orders: number | null
  followers: number | null
  snapshot_date: string | null
}

function mapCreatorMonthly(r: CreatorMonthlyRow): CreatorMonthlyStats {
  return {
    creator: r.creator ?? '',
    month: r.month ?? '',
    gmv: num(r.gmv),
    videoGmv: num(r.video_gmv),
    liveGmv: num(r.live_gmv),
    videos: num(r.videos),
    liveStreams: num(r.live_streams),
    showcaseProducts: num(r.showcase_products),
    orders: num(r.orders),
    followers: num(r.followers),
    snapshotDate: r.snapshot_date ?? null,
  }
}

// ---------------------------------------------------------------------------
// Outbox row mapping
// ---------------------------------------------------------------------------

interface OutboxRow {
  id: number
  thread_id: number | null
  creator_id: number | null
  campaign_id: number | null
  in_reply_to_message_id: number | null
  reply_to_outlook_id: string | null
  to_address: string
  cc_address: string | null
  subject: string
  body: string
  status: OutboxStatus
  scheduled_at: string | null
  approved_at: string | null
  claimed_at: string | null
  sent_at: string | null
  attempts: number
  provider_message_id: string | null
  last_error: string | null
  created_at: string
  updated_at: string
  attachment_url: string | null
  attachment_name: string | null
  attachment_mime: string | null
  attachments?: Array<{ name: string; mime: string; url: string }> | null
}

function mapOutboxRow(r: OutboxRow): OutboxItem {
  return {
    id: String(r.id),
    threadId: idOrNull(r.thread_id),
    creatorId: idOrNull(r.creator_id),
    campaignId: r.campaign_id === null ? null : String(r.campaign_id),
    inReplyToMessageId: r.in_reply_to_message_id === null ? null : String(r.in_reply_to_message_id),
    replyToOutlookId: r.reply_to_outlook_id ?? null,
    toAddress: r.to_address,
    ccAddress: r.cc_address ?? null,
    subject: r.subject,
    body: r.body,
    status: r.status,
    scheduledAt: r.scheduled_at ?? null,
    approvedAt: r.approved_at ?? null,
    claimedAt: r.claimed_at ?? null,
    sentAt: r.sent_at ?? null,
    attempts: r.attempts,
    providerMessageId: r.provider_message_id ?? null,
    lastError: r.last_error ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    attachment: r.attachment_url
      ? { name: r.attachment_name ?? 'image', mime: r.attachment_mime ?? 'image/png', url: r.attachment_url }
      : null,
    attachments: Array.isArray(r.attachments) ? (r.attachments as Array<{ name: string; mime: string; url: string }>) : undefined,
  }
}

interface ReplyHistoryRow {
  id: number
  thread_id: number | null
  creator_id: number | null
  category?: string | null
  subject?: string | null
  body: string
  thread_subject?: string | null
  sent_at?: string | null
}

function mapReplyHistoryRow(r: ReplyHistoryRow): ReplyHistoryEntry {
  return {
    id: String(r.id),
    threadId: idOrNull(r.thread_id),
    creatorId: idOrNull(r.creator_id),
    category: r.category ?? null,
    subject: r.subject ?? null,
    body: r.body,
    threadSubject: r.thread_subject ?? null,
    sentAt: r.sent_at ?? null,
  }
}
