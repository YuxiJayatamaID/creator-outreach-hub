/**
 * MockRepository — implementation of `OutreachService` for local development
 * and testing. Not a real database; never used for production analytics.
 *
 * Local persistence: state is persisted to `localStorage` (browser) so that
 * imported messages and review decisions survive a page refresh during local
 * testing. This is local development persistence, NOT production persistence.
 *
 * Behaviors:
 *  - Thread resolution: messages are grouped into threads by creator + base subject.
 *  - Duplicate detection via a content fingerprint (messageHash).
 *  - Sample and Paid workflows are kept independent.
 *  - Classification approvals only happen through `decideCandidate` (explicit).
 */
import type {
  AnalyticsFilters,
  AnalyticsReport,
  CampaignContext,
  CandidateFilter,
  DashboardMetrics,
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
  OutboxInput,
  OutboxItem,
  OutboxStatus,
  OutreachService,
  ReplyHistoryEntry,
  ReplyTemplate,
  StatusEvent,
  StatusEventFilter,
  StatusEventInput,
  Thread,
  ThreadFilter,
  Workflow,
  WorkflowType,
  ReplyTemplateMap,
} from '../../types/outreach'
import { baseSubject, messageHashOf, normalizeEmail } from '../../lib/email'
import { dueFollowUpStage } from '../../lib/followUpCadence'
import { clampedPct } from '../../lib/metricRate'
import { DEFAULT_TEMPLATE_FOLDERS } from '../../dashboard/data'

const STORAGE_KEY = 'coh.mock.state.v1'

/** Minimal input used for thread lookup/creation. */
interface ThreadKeyInput {
  creatorId: CreatorId | null
  campaignId: string | null
  subject: string
  lastMessageAt: string
}

interface PersistedState {
  seq: number
  creators: CreatorRecord[]
  campaigns: CampaignContext[]
  workflows: Workflow[]
  threads: Thread[]
  messages: Message[]
  candidates: ClassificationCandidate[]
  statusEvents: StatusEvent[]
  tasks: FollowupTask[]
  batches: ImportBatch[]
  outbox: OutboxItem[]
  templates: ReplyTemplateMap
  memory: CreatorMemory[]
  ingestLog?: IngestLogEntry[]
  /** Event-track data (Fase A): monthly stats + observed milestone events. */
  creatorMonthly?: CreatorMonthlyStats[]
  creatorEvents?: CreatorEventRecord[]
  /** Hidden creators (Delete = soft/restorable; Block = permanent). */
  suppressions?: CreatorSuppression[]
}

function nowIso(): string {
  return new Date().toISOString()
}

function canPersist(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function loadState(): PersistedState | null {
  if (!canPersist()) return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as PersistedState
    if (typeof data.seq !== 'number' || !Array.isArray(data.messages)) return null
    return data
  } catch {
    return null
  }
}

/** Seed creator records (read-only mirror of Creator Data Finder). */
const seedCreators: CreatorRecord[] = [
  { id: 'creator-1', email: 'alice@example.com', normalizedEmail: 'alice@example.com', tiktokLink: '@alice.tok', category: 'standard', followers: 45200 },
  { id: 'creator-2', email: 'bob@example.com', normalizedEmail: 'bob@example.com', tiktokLink: '@bob.tok', category: 'standard', followers: 12300 },
  { id: 'creator-3', email: 'cara@example.com', normalizedEmail: 'cara@example.com', tiktokLink: '@cara.tok', category: 'paid', followers: 189000 },
  { id: 'creator-4', email: 'mark@example.com', normalizedEmail: 'mark@example.com', tiktokLink: '@markgang', category: 'paid', followers: 64000 },
]

const seedCampaigns: CampaignContext[] = [
  {
    id: 'campaign-1',
    name: 'Summer Drop 2026',
    brand: 'Acme Beauty',
    status: 'active',
    offer: 'Up to 3 free products',
    commissionNote: '20% commission',
    liveRequired: false,
    ctaPhrase: 'Reply YES UPDATED',
    campaignType: 'one_off',
    startsAt: '2026-08-01T00:00:00.000Z',
    endsAt: '2026-09-30T00:00:00.000Z',
    keywords: ['summer drop', 'summerdrop'],
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    products: [
      { id: 'cp-1', campaignId: 'campaign-1', name: 'Hydrating Serum', price: 24, sortOrder: 0 },
      { id: 'cp-2', campaignId: 'campaign-1', name: 'Lip Oil', price: 12, sortOrder: 1 },
    ],
  },
]

const seedWorkflows: Workflow[] = [
  { id: 'workflow-s1', creatorId: 'creator-1', campaignId: 'campaign-1', type: 'sample', createdAt: '2026-09-10T00:00:00.000Z', updatedAt: '2026-09-12T00:00:00.000Z' },
  { id: 'workflow-p1', creatorId: 'creator-1', campaignId: 'campaign-1', type: 'paid', createdAt: '2026-09-11T00:00:00.000Z', updatedAt: '2026-09-11T00:00:00.000Z' },
  { id: 'workflow-s2', creatorId: 'creator-2', campaignId: null, type: 'sample', createdAt: '2026-09-14T00:00:00.000Z', updatedAt: '2026-09-15T00:00:00.000Z' },
]

const seedThreads: Thread[] = [
  { id: 'thread-1', creatorId: 'creator-1', campaignId: 'campaign-1', subject: 'Collaboration inquiry', createdAt: '2026-09-10T00:00:00.000Z', updatedAt: '2026-09-12T00:00:00.000Z', lastMessageAt: '2026-09-12T00:00:00.000Z' },
  { id: 'thread-2', creatorId: 'creator-2', campaignId: null, subject: 'Hi there', createdAt: '2026-09-14T00:00:00.000Z', updatedAt: '2026-09-15T00:00:00.000Z', lastMessageAt: '2026-09-15T00:00:00.000Z' },
  { id: 'thread-3', creatorId: 'creator-3', campaignId: null, subject: 'Paid Collaboration Opportunity', createdAt: '2026-09-16T00:00:00.000Z', updatedAt: '2026-09-18T09:00:00.000Z', lastMessageAt: '2026-09-18T09:00:00.000Z' },
  { id: 'thread-4', creatorId: 'creator-4', campaignId: null, subject: 'Paid Collab - Terms', createdAt: '2026-09-15T00:00:00.000Z', updatedAt: '2026-09-17T14:00:00.000Z', lastMessageAt: '2026-09-17T14:00:00.000Z' },
]

const seedMessages: Message[] = [
  {
    id: 'msg-1', threadId: 'thread-1', creatorId: 'creator-1', campaignId: 'campaign-1',
    direction: 'inbound', fromAddress: 'alice@example.com', subject: 'Collaboration inquiry',
    body: "Hi! I'm interested in collaborating. I've also updated my showcase with your products.",
    sentAt: '2026-09-11T02:00:00.000Z', receivedAt: '2026-09-11T02:00:00.000Z',
    importedAt: '2026-09-11T02:05:00.000Z', source: 'csv', messageHash: 'h1', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-2', threadId: 'thread-1', creatorId: 'creator-1', campaignId: 'campaign-1',
    direction: 'outbound', fromAddress: 'alex@usee.media', subject: 'Re: Collaboration inquiry',
    body: "Thanks! Here's the list of products for this campaign.",
    sentAt: '2026-09-12T00:00:00.000Z', receivedAt: '2026-09-12T00:00:00.000Z',
    importedAt: '2026-09-12T00:05:00.000Z', source: 'csv', messageHash: 'h2', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-3', threadId: 'thread-2', creatorId: 'creator-2', campaignId: null,
    direction: 'inbound', fromAddress: 'bob@example.com', subject: 'Hi there',
    body: 'Thanks for reaching out.',
    sentAt: '2026-09-15T05:00:00.000Z', receivedAt: '2026-09-15T05:00:00.000Z',
    importedAt: '2026-09-15T05:05:00.000Z', source: 'csv', messageHash: 'h3', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-4', threadId: 'thread-3', creatorId: 'creator-3', campaignId: null,
    direction: 'inbound', fromAddress: 'cara@example.com', subject: 'Paid Collaboration Opportunity',
    body: "Hi Alex! I'd love to join your paid collaboration. What products would I feature, and how does the commission work?",
    sentAt: '2026-09-16T10:00:00.000Z', receivedAt: '2026-09-16T10:00:00.000Z',
    importedAt: '2026-09-16T10:05:00.000Z', source: 'csv', messageHash: 'h4', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-5', threadId: 'thread-3', creatorId: 'creator-3', campaignId: null,
    direction: 'outbound', fromAddress: 'alex@usee.media', subject: 'Re: Paid Collaboration Opportunity',
    body: "Hi dear,\n\nThanks for sharing your rates! Yes, we do have paid opportunities available.\n\nAfter reviewing your TikTok account, I discussed your profile with my manager and the brand team, and we'd love to move forward with you. As the initial step toward our paid collaboration, please add the products below to your TikTok Showcase (these products offer the highest commission rates):\n\n1. Add to your TikTok Shop Showcase:\n\nMedicube Hero #1\n19% + GMV Max\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoA9aZYZcIE\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjMy0rko\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjloBuHn\n\nDr.Melaxin Trending #2\n29% + vouchers + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5EFZQ8Bi\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5IrF29AQ\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5MTnOTen\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5RwaCKBk\n\nD'Alba Piedmont\n29% + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtidFClp9lT\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtiTVCuahnE\n\nOnce added, please reply DONE or send your Showcase link/screenshot. I'll then share the next steps for the paid opportunity.\n\nBest,\nAlex",
    sentAt: '2026-09-16T14:00:00.000Z', receivedAt: '2026-09-16T14:00:00.000Z',
    importedAt: '2026-09-16T14:05:00.000Z', source: 'csv', messageHash: 'h5', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-6', threadId: 'thread-3', creatorId: 'creator-3', campaignId: null,
    direction: 'inbound', fromAddress: 'cara@example.com', subject: 'Re: Paid Collaboration Opportunity',
    body: "Great to hear you want to move forward. I keep WhatsApp for after terms are finalized since it gets a lot of volume, so let's lock details here first. Could you confirm the brand/product to feature, the number of videos you need, and the total compensation based on the rates I sent earlier? Once confirmed, I'll send a short collaboration form and we can continue on WhatsApp.",
    sentAt: '2026-09-17T08:00:00.000Z', receivedAt: '2026-09-17T08:00:00.000Z',
    importedAt: '2026-09-17T08:05:00.000Z', source: 'csv', messageHash: 'h7', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-7', threadId: 'thread-3', creatorId: 'creator-3', campaignId: null,
    direction: 'outbound', fromAddress: 'alex@usee.media', subject: 'Re: Paid Collaboration Opportunity',
    body: "Thanks for getting back! To get everything started, the very first step is adding those products to your TikTok Showcase — that unlocks the rates and the rest. Once that's done I'll share the next steps right away, and we can sort the other details after.",
    sentAt: '2026-09-17T12:00:00.000Z', receivedAt: '2026-09-17T12:00:00.000Z',
    importedAt: '2026-09-17T12:05:00.000Z', source: 'csv', messageHash: 'h8', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-8', threadId: 'thread-3', creatorId: 'creator-3', campaignId: null,
    direction: 'inbound', fromAddress: 'cara@example.com', subject: 'Re: Paid Collaboration Opportunity',
    body: "DONE! I've added all the products to my TikTok Showcase. Here's my link: https://www.tiktok.com/@cara.tok",
    sentAt: '2026-09-18T09:00:00.000Z', receivedAt: '2026-09-18T09:00:00.000Z',
    importedAt: '2026-09-18T09:05:00.000Z', source: 'csv', messageHash: 'h9', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-9', threadId: 'thread-4', creatorId: 'creator-4', campaignId: null,
    direction: 'inbound', fromAddress: 'mark@example.com', subject: 'Paid Collab - Terms',
    body: "Hi Alex! Saw your paid collab program. What's the structure — commission, product exchange, or a flat fee?",
    sentAt: '2026-09-15T09:00:00.000Z', receivedAt: '2026-09-15T09:00:00.000Z',
    importedAt: '2026-09-15T09:05:00.000Z', source: 'csv', messageHash: 'h10', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-10', threadId: 'thread-4', creatorId: 'creator-4', campaignId: null,
    direction: 'outbound', fromAddress: 'alex@usee.media', subject: 'Re: Paid Collab - Terms',
    body: "Hi dear,\n\nThanks for sharing your rates! Yes, we do have paid opportunities available.\n\nAs the initial step toward our paid collaboration, please add the products below to your TikTok Showcase (these products offer the highest commission rates):\n\n1. Add to your TikTok Shop Showcase:\n\nMedicube Hero #1\n19% + GMV Max\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoA9aZYZcIE\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjMy0rko\nhttps://affiliate-us.tiktok.com/api/v1/share/AJoAFjloBuHn\n\nDr.Melaxin Trending #2\n29% + vouchers + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5EFZQ8Bi\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5IrF29AQ\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5MTnOTen\nhttps://affiliate-us.tiktok.com/api/v1/share/AJgq5RwaCKBk\n\nD'Alba Piedmont\n29% + special pricing + paid boost\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtidFClp9lT\nhttps://affiliate-us.tiktok.com/api/v1/share/AJtiTVCuahnE\n\nOnce added, please reply DONE and I'll share the next steps.",
    sentAt: '2026-09-15T13:00:00.000Z', receivedAt: '2026-09-15T13:00:00.000Z',
    importedAt: '2026-09-15T13:05:00.000Z', source: 'csv', messageHash: 'h11', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-11', threadId: 'thread-4', creatorId: 'creator-4', campaignId: null,
    direction: 'inbound', fromAddress: 'mark@example.com', subject: 'Re: Paid Collab - Terms',
    body: "Great to hear you want to move forward. I keep WhatsApp for after terms are finalized since it gets a lot of volume. Could you confirm the brand/product to feature, the number of videos you need, and the total compensation for that count based on the rates I shared earlier? Once confirmed, I'll send a short collaboration form and we continue on WhatsApp.",
    sentAt: '2026-09-16T10:00:00.000Z', receivedAt: '2026-09-16T10:00:00.000Z',
    importedAt: '2026-09-16T10:05:00.000Z', source: 'csv', messageHash: 'h12', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-12', threadId: 'thread-4', creatorId: 'creator-4', campaignId: null,
    direction: 'outbound', fromAddress: 'alex@usee.media', subject: 'Re: Paid Collab - Terms',
    body: "Appreciate the details! While we sort those, the first step is adding the products above to your TikTok Showcase — that gets us moving. Let me know once that's done!",
    sentAt: '2026-09-16T15:00:00.000Z', receivedAt: '2026-09-16T15:00:00.000Z',
    importedAt: '2026-09-16T15:05:00.000Z', source: 'csv', messageHash: 'h13', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-13', threadId: 'thread-4', creatorId: 'creator-4', campaignId: null,
    direction: 'inbound', fromAddress: 'mark@example.com', subject: 'Re: Paid Collab - Terms',
    body: "Sure, happy to move forward. Just to keep it easy, can you confirm the rates you sent earlier and the exact product to feature? I'll add them once I know the numbers.",
    sentAt: '2026-09-17T11:00:00.000Z', receivedAt: '2026-09-17T11:00:00.000Z',
    importedAt: '2026-09-17T11:05:00.000Z', source: 'csv', messageHash: 'h14', matchStatus: 'matched', isDuplicate: false,
  },
  {
    id: 'msg-14', threadId: 'thread-4', creatorId: 'creator-4', campaignId: null,
    direction: 'outbound', fromAddress: 'alex@usee.media', subject: 'Re: Paid Collab - Terms',
    body: "Not interested, thanks. pass this",
    sentAt: '2026-09-17T14:00:00.000Z', receivedAt: '2026-09-17T14:00:00.000Z',
    importedAt: '2026-09-17T14:05:00.000Z', source: 'csv', messageHash: 'h15', matchStatus: 'matched', isDuplicate: false,
  },
]

const seedCandidates: ClassificationCandidate[] = [
  {
    id: 'cand-1', messageId: 'msg-1', workflow: 'sample', proposedStatus: 'interested',
    actor: 'creator', evidenceText: "I'm interested in collaborating", confidence: 0.92,
    reason: 'Clear interest', decision: 'confirmed', createdAt: '2026-09-11T02:06:00.000Z',
    decidedAt: '2026-09-11T02:30:00.000Z', decidedBy: 'alex',
    intent: 'Sample interest',
  },
  {
    id: 'cand-2', messageId: 'msg-1', workflow: 'sample', proposedStatus: 'showcase_updated',
    actor: 'creator', evidenceText: 'updated my showcase with your products', confidence: 0.87,
    reason: 'Explicit showcase confirmation', decision: 'pending', createdAt: '2026-09-11T02:06:00.000Z',
    decidedBy: 'alex', intent: 'Showcase updated',
  },
  {
    id: 'cand-3', messageId: 'msg-3', workflow: 'sample', proposedStatus: undefined,
    actor: 'system', evidenceText: undefined, confidence: 0.3,
    reason: 'Generic reply — no clear intent', decision: 'pending', createdAt: '2026-09-15T05:06:00.000Z',
    decidedBy: 'alex', intent: 'Needs review', needsReview: true,
  },
]

const seedStatusEvents: StatusEvent[] = [
  {
    id: 'event-1', creatorId: 'creator-1', threadId: 'thread-1', workflowId: 'workflow-s1',
    workflow: 'sample', status: 'interested', actor: 'creator', source: 'email',
    evidenceMessageId: 'msg-1', evidenceQuote: "I'm interested in collaborating",
    confirmedBy: 'alex', confirmedAt: '2026-09-11T02:30:00.000Z',
  },
]

const seedTasks: FollowupTask[] = [
  {
    id: 'task-1', creatorId: 'creator-1', threadId: 'thread-1', campaignId: 'campaign-1',
    status: 'open', dueAt: '2026-09-16T00:00:00.000Z',
    note: 'Follow up if no reply in 3 business days', createdAt: '2026-09-12T00:01:00.000Z',
  },
]

const seedBatches: ImportBatch[] = [
  { id: 'batch-1', filename: 'gmail-export-2026-09.csv', kind: 'csv', recordCount: 3, status: 'completed', importedAt: '2026-09-11T02:05:00.000Z', summary: { inserted: 3, duplicatesSkipped: 0, rowErrors: 0 } },
]

/** Event-track monthly stats seed (Fase A). Mirrors `outreach_creator_monthly`. */
const seedCreatorMonthly: CreatorMonthlyStats[] = [
  {
    creator: 'giotakeoo_', month: '2026-12-01', gmv: 2182.79, videoGmv: 2182.79,
    liveGmv: 0, videos: 133, liveStreams: 0, showcaseProducts: 0, orders: 40, followers: 210000,
    snapshotDate: '2026-12-01',
  },
  {
    creator: 'savvytexasginger', month: '2026-12-01', gmv: 315.0, videoGmv: 0,
    liveGmv: 315.0, videos: 12, liveStreams: 517, showcaseProducts: 0, orders: 6, followers: 88000,
    snapshotDate: '2026-12-01',
  },
  {
    creator: 'erinsviralfinds', month: '2026-12-01', gmv: 0, videoGmv: 0,
    liveGmv: 0, videos: 4, liveStreams: 0, showcaseProducts: 0, orders: 0, followers: 456000,
    snapshotDate: '2026-12-01',
  },
  {
    creator: 'dea_xxx', month: '2026-12-01', gmv: 0, videoGmv: 0,
    liveGmv: 0, videos: 40, liveStreams: 0, showcaseProducts: 4480, orders: 0, followers: 120000,
    snapshotDate: '2026-12-01',
  },
]

/** Event-track unconsumed milestone events seed (Fase A). Mirrors `outreach_creator_events`. */
const seedCreatorEvents: CreatorEventRecord[] = [
  {
    id: 'ev-1', creator: 'giotakeoo_', kind: 'gmv', month: '2026-12-01',
    dataDate: '2026-12-01', value: 2182.79, dateBasis: 'monthly', consumed: false,
    evidence: { videoGmv: 2182.79, videos: 133 }, createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'ev-2', creator: 'savvytexasginger', kind: 'gmv', month: '2026-12-01',
    dataDate: '2026-12-01', value: 315.0, dateBasis: 'monthly', consumed: false,
    evidence: { liveGmv: 315.0, liveStreams: 517 }, createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'ev-3', creator: 'erinsviralfinds', kind: 'posting', month: '2026-12-01',
    dataDate: '2026-12-01', value: 4, dateBasis: 'monthly', consumed: false,
    evidence: { videos: 4 }, createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'ev-4', creator: 'dea_xxx', kind: 'showcase', month: '2026-12-01',
    dataDate: '2026-12-01', value: 4480, dateBasis: 'monthly', consumed: false,
    evidence: { showcaseProducts: 4480 }, createdAt: '2026-12-01T00:00:00.000Z',
  },
]

function emptyState(): PersistedState {
  return {
    seq: 1000,
    creators: [],
    campaigns: [],
    workflows: [],
    threads: [],
    messages: [],
    candidates: [],
    statusEvents: [],
    tasks: [],
    batches: [],
    outbox: [],
    templates: JSON.parse(JSON.stringify(DEFAULT_TEMPLATE_FOLDERS)),
    memory: [],
    creatorMonthly: [],
    creatorEvents: [],
    suppressions: [],
  }
}

function seedState(): PersistedState {
  return {
    seq: 1000,
    creators: seedCreators.map((c) => ({ ...c })),
    campaigns: seedCampaigns.map((c) => ({ ...c, products: [...c.products] })),
    workflows: seedWorkflows.map((w) => ({ ...w })),
    threads: seedThreads.map((t) => ({ ...t })),
    messages: seedMessages.map((m) =>
      // Mock inbound mail carries Outlook ids so it is "sendable" like the
      // real Power Automate import — required for in-thread follow-ups.
      m.direction === 'inbound'
        ? {
            ...m,
            outlookMessageId: m.outlookMessageId ?? `mock-msg-${m.id}`,
            outlookEntryId: m.outlookEntryId ?? `mock-entry-${m.id}`,
          }
        : { ...m },
    ),
    candidates: seedCandidates.map((c) => ({ ...c })),
    statusEvents: seedStatusEvents.map((e) => ({ ...e })),
    tasks: seedTasks.map((t) => ({ ...t })),
    batches: seedBatches.map((b) => ({ ...b })),
    outbox: [],
    templates: JSON.parse(JSON.stringify(DEFAULT_TEMPLATE_FOLDERS)),
    memory: [],
    creatorMonthly: seedCreatorMonthly.map((x) => ({ ...x })),
    creatorEvents: seedCreatorEvents.map((x) => ({ ...x })),
    suppressions: [],
  }
}

export class MockRepository implements OutreachService {
  private state: PersistedState

  constructor(seeded = true) {
    // `seeded` is true for the app (demo data). Tests pass false to start empty.
    this.state = seeded ? loadState() ?? seedState() : emptyState()
  }

  private assignId(prefix: string): string {
    this.state.seq += 1
    return `${prefix}-${this.state.seq}`
  }

  private persist(): void {
    if (!canPersist()) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state))
    } catch {
      // storage unavailable (private mode / quota) — stay in-memory
    }
  }

  // -- Creators (read-only mirror of Creator Data Finder) ---------------------
  async resolveCreators(query: CreatorQuery): Promise<CreatorRecord[]> {
    let out = this.state.creators
    if (query.search) {
      const q = query.search.toLowerCase()
      out = out.filter(
        (c) =>
          c.email?.toLowerCase().includes(q) ||
          c.normalizedEmail?.toLowerCase().includes(q) ||
          c.tiktokLink?.toLowerCase().includes(q),
      )
    }
    if (query.email) {
      out = out.filter((c) => c.normalizedEmail === normalizeEmail(query.email))
    }
    if (query.limit) out = out.slice(0, query.limit)
    return [...out]
  }

  async getCreator(id: CreatorId): Promise<CreatorRecord | null> {
    return this.state.creators.find((c) => c.id === id) ?? null
  }

  async listAllCreators(): Promise<CreatorRecord[]> {
    return [...this.state.creators]
  }

  // -- Creator suppression (Delete vs Block) --------------------------------
  async listSuppressions(): Promise<CreatorSuppression[]> {
    return [...(this.state.suppressions ?? [])].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    )
  }

  async suppressCreator(input: CreatorSuppressionInput): Promise<CreatorSuppression> {
    const rec: CreatorSuppression = {
      id: this.assignId('sup'),
      mode: input.mode,
      normalizedEmail: input.normalizedEmail,
      normalizedTiktok: input.normalizedTiktok,
      reason: input.reason,
      createdBy: 'alex',
      createdAt: nowIso(),
      restoredAt: null,
    }
    this.state.suppressions = [...(this.state.suppressions ?? []), rec]
    this.persist()
    return { ...rec }
  }

  async restoreSuppression(id: string): Promise<void> {
    const list = this.state.suppressions ?? []
    const row = list.find((s) => s.id === id)
    if (!row) throw new Error(`Suppression ${id} not found`)
    if (row.mode === 'blocked') throw new Error('Blocked creators cannot be restored')
    row.restoredAt = nowIso()
    this.state.suppressions = [...list]
    this.persist()
  }

  // -- Event track (Fase A, reads-only) --------------------------------------

  async listUnconsumedEvents(filter?: CreatorEventFilter): Promise<CreatorEventRecord[]> {
    let out = [...(this.state.creatorEvents ?? [])]
    if (filter?.creator) out = out.filter((e) => e.creator === filter.creator)
    if (filter?.consumed !== undefined) out = out.filter((e) => e.consumed === filter.consumed)
    if (filter?.kind) out = out.filter((e) => e.kind === filter.kind)
    if (filter?.limit) out = out.slice(0, filter.limit)
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async listCreatorMonthly(filter?: CreatorMonthlyFilter): Promise<CreatorMonthlyStats[]> {
    let out = [...(this.state.creatorMonthly ?? [])]
    if (filter?.creator) out = out.filter((m) => m.creator === filter.creator)
    if (filter?.month) out = out.filter((m) => m.month === filter.month)
    if (filter?.limit) out = out.slice(0, filter.limit)
    return out.sort((a, b) => b.month.localeCompare(a.month))
  }

  // -- Threads + messages ----------------------------------------------------
  async listThreads(filter?: ThreadFilter): Promise<Thread[]> {
    let out = [...this.state.threads]
    if (filter?.creatorId) out = out.filter((t) => t.creatorId === filter.creatorId)
    if (filter?.campaignId) out = out.filter((t) => t.campaignId === filter.campaignId)
    return out.sort((a, b) => (b.lastMessageAt ?? b.updatedAt).localeCompare(a.lastMessageAt ?? a.updatedAt))
  }

  async listMessages(filter?: MessageFilter): Promise<Message[]> {
    let out = [...this.state.messages]
    if (filter?.threadId) out = out.filter((m) => m.threadId === filter.threadId)
    if (filter?.creatorId) out = out.filter((m) => m.creatorId === filter.creatorId)
    return out.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
  }

  async getMessage(id: string): Promise<Message | null> {
    return this.state.messages.find((m) => m.id === id) ?? null
  }

  async getThread(id: string): Promise<Thread | null> {
    return this.state.threads.find((t) => t.id === id) ?? null
  }

  async deleteThread(threadId: string): Promise<void> {
    const msgIds = new Set(this.state.messages.filter((m) => m.threadId === threadId).map((m) => m.id))
    this.state.candidates = this.state.candidates.filter((c) => !msgIds.has(c.messageId))
    this.state.messages = this.state.messages.filter((m) => m.threadId !== threadId)
    this.state.threads = this.state.threads.filter((t) => t.id !== threadId)
  }

  async setThreadArchived(threadId: string, archived: boolean): Promise<void> {
    const t = this.state.threads.find((x) => x.id === threadId)
    if (t) t.archivedAt = archived ? nowIso() : null
  }

  async setThreadManualCategory(threadId: string, category: string | null): Promise<void> {
    const t = this.state.threads.find((x) => x.id === threadId)
    if (t) t.manualCategory = category
    this.persist?.()
  }

  async setThreadGoal(threadId: string, goal: string | null): Promise<void> {
    const t = this.state.threads.find((x) => x.id === threadId)
    if (t) t.goal = goal
    this.persist?.()
  }

  async listCreatorMemory(creatorId: CreatorId): Promise<CreatorMemory[]> {
    return this.state.memory
      .filter((m) => m.creatorId === creatorId)
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  }

  async addCreatorMemory(input: CreatorMemoryInput): Promise<CreatorMemory> {
    const id = `mem-${++this.state.seq}`
    const now = nowIso()
    const mem: CreatorMemory = {
      id,
      creatorId: input.creatorId,
      threadId: input.threadId ?? null,
      kind: input.kind,
      note: input.note,
      source: input.source ?? 'manual',
      createdAt: now,
      updatedAt: now,
    }
    this.state.memory.push(mem)
    this.persist?.()
    return mem
  }

  async getReplyTemplates(): Promise<ReplyTemplateMap> {
    return JSON.parse(JSON.stringify(this.state.templates ?? DEFAULT_TEMPLATE_FOLDERS))
  }

  async saveReplyTemplates(templates: ReplyTemplateMap): Promise<void> {
    this.state.templates = JSON.parse(JSON.stringify(templates))
    this.persist?.()
  }

  async listSavedReplyTemplates(): Promise<ReplyTemplate[]> {
    const m = this.state.templates ?? DEFAULT_TEMPLATE_FOLDERS
    return Object.values(m).flat().map((t) => ({ ...t }))
  }

  async createReplyTemplate(input: {
    category?: string
    name: string
    subject: string
    body: string
  }): Promise<ReplyTemplate> {
    const m = JSON.parse(JSON.stringify(this.state.templates ?? DEFAULT_TEMPLATE_FOLDERS)) as ReplyTemplateMap
    const cat = input.category || 'custom'
    const t: ReplyTemplate = {
      id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      category: cat,
      name: input.name.trim(),
      subject: input.subject,
      body: input.body,
      attachments: [],
    }
    ;(m[cat] ??= []).push(t)
    this.state.templates = m
    this.persist?.()
    return { ...t }
  }

  async updateReplyTemplate(
    id: string,
    patch: Partial<Pick<ReplyTemplate, 'category' | 'name' | 'subject' | 'body'>>,
  ): Promise<ReplyTemplate> {
    const m = this.state.templates ?? {}
    for (const list of Object.values(m)) {
      const i = (list ?? []).findIndex((t) => t.id === id)
      if (i >= 0) {
        const merged: ReplyTemplate = {
          ...(list as ReplyTemplate[])[i],
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
          ...(patch.subject !== undefined ? { subject: patch.subject } : {}),
          ...(patch.body !== undefined ? { body: patch.body } : {}),
        }
        ;(list as ReplyTemplate[])[i] = merged
        this.persist?.()
        return { ...merged }
      }
    }
    throw new Error('Template not found')
  }

  async deleteReplyTemplate(id: string): Promise<void> {
    const m = this.state.templates ?? {}
    for (const cat of Object.keys(m)) {
      m[cat] = (m[cat] ?? []).filter((t) => t.id !== id)
      if (m[cat].length === 0) delete m[cat]
    }
    this.persist?.()
  }

  async listReplyHistory(_limit?: number): Promise<ReplyHistoryEntry[]> {
    return []
  }

  async listIngestLog(limit = 100): Promise<IngestLogEntry[]> {
    return (this.state.ingestLog ?? []).slice(0, Math.max(1, Math.min(500, limit)))
  }

  private findExistingThread(message: ThreadKeyInput): Thread | null {
    const key = baseSubject(message.subject).toLowerCase()
    return (
      this.state.threads.find(
        (t) =>
          (t.creatorId ?? null) === (message.creatorId ?? null) &&
          baseSubject(t.subject).toLowerCase() === key,
      ) ?? null
    )
  }

  private ensureThread(message: ThreadKeyInput): string {
    const existing = this.findExistingThread(message)
    if (existing) {
      existing.lastMessageAt = message.lastMessageAt
      existing.updatedAt = nowIso()
      return existing.id
    }
    const thread: Thread = {
      id: this.assignId('thread'),
      creatorId: message.creatorId ?? null,
      campaignId: message.campaignId ?? null,
      subject: message.subject,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      lastMessageAt: message.lastMessageAt,
    }
    this.state.threads.push(thread)
    return thread.id
  }

  /** Build a Message from input, resolving thread + hash + duplicate flag. */
  private buildMessage(input: MessageInput): Message {
    const normalizedFrom = normalizeEmail(input.fromAddress)
    const hash = input.messageHash ?? messageHashOf(normalizedFrom, input.subject, input.body)
    const isDuplicate = this.state.messages.some((m) => m.messageHash === hash)
    const id = this.assignId('msg')
    const message: Message = {
      id,
      threadId: this.ensureThread({
        creatorId: input.creatorId ?? null,
        campaignId: input.campaignId ?? null,
        subject: input.subject,
        lastMessageAt: input.receivedAt,
      }),
      creatorId: input.creatorId ?? null,
      campaignId: input.campaignId ?? null,
      direction: input.direction,
      fromAddress: input.fromAddress,
      toAddress: input.toAddress,
      subject: input.subject,
      body: input.body,
      sentAt: input.sentAt,
      receivedAt: input.receivedAt,
      importedAt: nowIso(),
      source: input.source,
      importBatchId: input.importBatchId,
      messageHash: hash,
      matchStatus: input.matchStatus ?? 'unmatched',
      isDuplicate,
      // Mock inbound mail carries Outlook ids so it is "sendable" like the
      // real Power Automate import — required for in-thread follow-ups.
      outlookMessageId: input.direction === 'inbound' ? (input.outlookMessageId ?? `mock-msg-${id}`) : undefined,
      outlookEntryId: input.direction === 'inbound' ? (input.outlookEntryId ?? `mock-entry-${id}`) : undefined,
    }
    return message
  }

  async addMessage(input: MessageInput): Promise<Message> {
    const message = this.buildMessage(input)
    this.state.messages.push(message)
    this.persist()
    return message
  }

  async importMessages(input: ImportBatchInput): Promise<ImportBatch> {
    const batch: ImportBatch = {
      id: this.assignId('batch'),
      filename: input.filename,
      kind: input.kind,
      recordCount: input.messages.length,
      status: 'completed',
      importedAt: nowIso(),
      summary: { inserted: 0, duplicatesSkipped: 0, rowErrors: 0 },
    }

    let inserted = 0
    let duplicatesSkipped = 0

    for (const m of input.messages) {
      const normalizedFrom = normalizeEmail(m.fromAddress)
      const hash = m.messageHash ?? messageHashOf(normalizedFrom, m.subject, m.body)
      if (this.state.messages.some((x) => x.messageHash === hash)) {
        duplicatesSkipped += 1
        continue
      }
      const message = this.buildMessage({ ...m, importBatchId: batch.id })
      this.state.messages.push(message)
      inserted += 1
    }

    batch.summary = { inserted, duplicatesSkipped, rowErrors: 0 }
    this.state.batches.push(batch)
    this.persist()
    return batch
  }

  async listImportBatches(): Promise<ImportBatch[]> {
    return [...this.state.batches].sort((a, b) => b.importedAt.localeCompare(a.importedAt))
  }

  // -- Classifications ------------------------------------------------------
  async listCandidates(filter?: CandidateFilter): Promise<ClassificationCandidate[]> {
    let out = [...this.state.candidates]
    if (filter?.decision) out = out.filter((c) => c.decision === filter.decision)
    if (filter?.workflow) out = out.filter((c) => c.workflow === filter.workflow)
    if (filter?.messageId) out = out.filter((c) => c.messageId === filter.messageId)
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async addClassificationCandidates(
    messageId: string,
    drafts: ClassificationDraft[],
  ): Promise<ClassificationCandidate[]> {
    const created: ClassificationCandidate[] = []
    // Remove stale pending candidates for the same message so re-running the
    // classifier replaces old proposals rather than accumulating duplicates.
    const pendingSameMessage = new Set(
      this.state.candidates
        .filter((c) => c.messageId === messageId && c.decision === 'pending')
        .map((c) => c.id),
    )
    this.state.candidates = this.state.candidates.filter((c) => !pendingSameMessage.has(c.id))

    for (const d of drafts) {
      const cand: ClassificationCandidate = {
        id: this.assignId('cand'),
        messageId,
        workflow: d.workflow,
        proposedStatus: d.proposedStatus,
        actor: d.actor,
        evidenceText: d.evidenceText,
        confidence: d.confidence,
        reason: d.reason,
        decision: 'pending',
        createdAt: nowIso(),
        decidedBy: 'alex',
        intent: d.intent,
        explanation: d.explanation,
        suggestedNextAction: d.suggestedNextAction,
        questions: d.questions,
        missingInfo: d.missingInfo,
        needsReview: d.needsReview,
      }
      this.state.candidates.push(cand)
      created.push(cand)
    }

    this.persist()
    return created
  }

  async decideCandidate(
    candidateId: string,
    decision: 'confirmed' | 'rejected',
    opts?: { correctedStatus?: string; reason?: string },
  ): Promise<void> {
    const cand = this.state.candidates.find((c) => c.id === candidateId)
    if (!cand) throw new Error(`Candidate not found: ${candidateId}`)

    cand.decision = decision
    cand.decidedAt = nowIso()
    cand.decidedBy = 'alex'
    cand.proposedStatus = (opts?.correctedStatus as ClassificationCandidate['proposedStatus']) ?? cand.proposedStatus
    cand.reason = opts?.reason ?? cand.reason

    // A confirmed proposal with a concrete workflow + status is the ONLY thing
    // that changes a workflow status (explicit human approval).
    if (decision === 'confirmed' && cand.workflow && cand.proposedStatus) {
      const message = this.state.messages.find((m) => m.id === cand.messageId)
      const workflow = await this.ensureWorkflow(
        message?.creatorId ?? null,
        message?.campaignId ?? null,
        cand.workflow,
      )
      const prior = this.state.statusEvents
        .filter((e) => e.workflowId === workflow.id)
        .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))[0]
      const event: StatusEvent = {
        id: this.assignId('event'),
        creatorId: message?.creatorId ?? null,
        threadId: message?.threadId ?? '',
        workflowId: workflow.id,
        workflow: cand.workflow,
        status: cand.proposedStatus,
        actor: 'system',
        source: 'email',
        evidenceMessageId: message?.id,
        evidenceQuote: cand.evidenceText,
        priorStatus: prior?.status,
        confirmedBy: 'alex',
        confirmedAt: nowIso(),
      }
      this.state.statusEvents.push(event)
    }

    this.persist()
  }

  // -- Workflows + status events ----------------------------------------------
  async listWorkflows(creatorId?: CreatorId): Promise<Workflow[]> {
    let out = [...this.state.workflows]
    if (creatorId) out = out.filter((w) => w.creatorId === creatorId)
    return out
  }

  async ensureWorkflow(
    creatorId: CreatorId | null,
    campaignId: string | null,
    type: WorkflowType,
  ): Promise<Workflow> {
    const existing = this.state.workflows.find(
      (w) =>
        (w.creatorId ?? null) === (creatorId ?? null) &&
        (w.campaignId ?? null) === (campaignId ?? null) &&
        w.type === type,
    )
    if (existing) return existing
    const now = nowIso()
    const workflow: Workflow = {
      id: this.assignId('workflow'),
      creatorId: creatorId ?? null,
      campaignId: campaignId ?? null,
      type,
      createdAt: now,
      updatedAt: now,
    }
    this.state.workflows.push(workflow)
    this.persist()
    return workflow
  }

  async listStatusEvents(filter?: StatusEventFilter): Promise<StatusEvent[]> {
    let out = [...this.state.statusEvents]
    if (filter?.creatorId) out = out.filter((e) => e.creatorId === filter.creatorId)
    if (filter?.workflowId) out = out.filter((e) => e.workflowId === filter.workflowId)
    if (filter?.workflow) out = out.filter((e) => e.workflow === filter.workflow)
    return out.sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))
  }

  async recordStatusEvent(input: StatusEventInput): Promise<StatusEvent> {
    if (input.source === 'email' && (!input.evidenceMessageId || !input.evidenceQuote)) {
      throw new Error('Email-based status event requires evidenceMessageId + evidenceQuote')
    }
    if (input.source === 'manual' && !input.manualReason) {
      throw new Error('Manual status event requires manualReason')
    }
    const event: StatusEvent = {
      id: this.assignId('event'),
      creatorId: input.creatorId ?? null,
      threadId: input.threadId,
      workflowId: input.workflowId,
      workflow: input.workflow,
      status: input.status as StatusEvent['status'],
      actor: input.actor,
      source: input.source,
      evidenceMessageId: input.evidenceMessageId,
      evidenceQuote: input.evidenceQuote,
      manualReason: input.manualReason,
      manualNotes: input.manualNotes,
      priorStatus: input.priorStatus as StatusEvent['priorStatus'],
      confirmedBy: 'alex',
      confirmedAt: nowIso(),
      correctionOfId: input.correctionOfId,
    }
    this.state.statusEvents.push(event)
    this.persist()
    return event
  }

  // -- Follow-up tasks ---------------------------------------------------------
  async listFollowupTasks(filter?: FollowupTaskFilter): Promise<FollowupTask[]> {
    let out = [...this.state.tasks]
    if (filter?.creatorId) out = out.filter((t) => t.creatorId === filter.creatorId)
    if (filter?.status) out = out.filter((t) => t.status === filter.status)
    return out
  }

  async createFollowupTask(input: FollowupTaskInput): Promise<FollowupTask> {
    const task: FollowupTask = {
      id: this.assignId('task'),
      creatorId: input.creatorId ?? null,
      threadId: input.threadId,
      campaignId: input.campaignId,
      status: input.status ?? 'open',
      dueAt: input.dueAt,
      note: input.note,
      createdAt: nowIso(),
    }
    this.state.tasks.push(task)
    this.persist()
    return task
  }

  async updateFollowupTask(
    id: string,
    patch: Partial<Pick<FollowupTask, 'status' | 'dueAt' | 'note'>>,
  ): Promise<FollowupTask> {
    const task = this.state.tasks.find((t) => t.id === id)
    if (!task) throw new Error(`Task not found: ${id}`)
    if (patch.status) {
      task.status = patch.status
      if (patch.status === 'completed') task.completedAt = nowIso()
      if (patch.status === 'dismissed') task.dismissedAt = nowIso()
    }
    if (patch.dueAt !== undefined) task.dueAt = patch.dueAt
    if (patch.note !== undefined) task.note = patch.note
    this.persist()
    return task
  }

  // -- Outbox ----------------------------------------------------------------

  async listOutbox(filter?: { status?: OutboxStatus }): Promise<OutboxItem[]> {
    let items = this.state.outbox.map((o) => ({ ...o }))
    if (filter?.status) items = items.filter((o) => o.status === filter.status)
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async createOutboxDraft(input: OutboxInput): Promise<OutboxItem> {
    const now = nowIso()
    const approved = input.status === 'approved'
    const item: OutboxItem = {
      id: this.assignId('outbox'),
      threadId: input.threadId ?? null,
      creatorId: input.creatorId ?? null,
      campaignId: input.campaignId ?? null,
      inReplyToMessageId: input.inReplyToMessageId ?? null,
      replyToOutlookId: null,
      toAddress: input.toAddress.trim(),
      ccAddress: input.ccAddress?.trim() || null,
      subject: input.subject.trim(),
      body: input.body,
      status: approved ? 'approved' : 'draft',
      scheduledAt: input.scheduledAt ?? null,
      approvedAt: approved ? now : null,
      claimedAt: null,
      sentAt: null,
      attempts: 0,
      providerMessageId: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
      attachment: input.attachment ?? null,
    }
    this.state.outbox.push(item)
    this.persist()
    return { ...item }
  }

  async findPendingReply(input: { threadId?: string; toAddress: string; subject: string; body: string }): Promise<OutboxItem | null> {
    const found = this.state.outbox.find(
      (o) =>
        o.status !== 'sent' &&
        o.status !== 'cancelled' &&
        o.status !== 'failed' &&
        o.toAddress === input.toAddress.trim() &&
        o.subject === input.subject.trim() &&
        o.body === input.body.trim() &&
        (!input.threadId || String(o.threadId ?? '') === String(input.threadId)),
    )
    return found ?? null
  }

  async approveOutbox(id: string): Promise<OutboxItem> {
    const item = this.state.outbox.find((o) => o.id === id)
    if (!item) throw new Error(`Outbox item not found: ${id}`)
    item.status = 'approved'
    item.approvedAt = nowIso()
    item.updatedAt = nowIso()
    this.persist()
    return { ...item }
  }

  async cancelOutbox(id: string): Promise<OutboxItem> {
    const item = this.state.outbox.find((o) => o.id === id)
    if (!item) throw new Error(`Outbox item not found: ${id}`)
    item.status = 'cancelled'
    item.updatedAt = nowIso()
    this.persist()
    return { ...item }
  }

  async requeueStaleOutbox(ageMinutes = 15): Promise<number> {
    const cutoff = new Date(Date.now() - ageMinutes * 60_000).toISOString()
    let n = 0
    for (const o of this.state.outbox) {
      if (o.status === 'sending' && o.claimedAt && o.claimedAt < cutoff) {
        o.status = 'approved'
        o.claimedAt = null
        o.updatedAt = nowIso()
        n++
      }
    }
    if (n) this.persist()
    return n
  }

  async retryFailedOutbox(limit = 100): Promise<number> {
    let n = 0
    for (const o of this.state.outbox) {
      if (n >= limit) break
      if (o.status === 'failed') {
        o.status = 'approved'
        o.claimedAt = null
        o.lastError = null
        o.updatedAt = nowIso()
        n++
      }
    }
    if (n) this.persist()
    return n
  }

  // -- Campaigns ----------------------------------------------------------------
  async listCampaigns(): Promise<CampaignContext[]> {
    return this.state.campaigns.map((c) => ({ ...c, products: [...c.products] }))
  }

  async getCampaign(id: string): Promise<CampaignContext | null> {
    const c = this.state.campaigns.find((x) => x.id === id)
    return c ? { ...c, products: [...c.products] } : null
  }

  async createCampaign(input: Omit<CampaignContext, 'id' | 'createdAt' | 'updatedAt' | 'products'>): Promise<CampaignContext> {
    const now = new Date().toISOString()
    const campaign: CampaignContext = {
      ...input,
      id: this.assignId('cmp'),
      createdAt: now,
      updatedAt: now,
      products: [],
    }
    this.state.campaigns = [campaign, ...this.state.campaigns]
    this.persist?.()
    return { ...campaign, products: [] }
  }

  async updateCampaign(id: string, patch: Partial<Omit<CampaignContext, 'id' | 'createdAt' | 'updatedAt' | 'products'>>): Promise<CampaignContext> {
    const idx = this.state.campaigns.findIndex((x) => x.id === id)
    if (idx === -1) throw new Error('Campaign not found')
    const updated: CampaignContext = {
      ...this.state.campaigns[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    this.state.campaigns[idx] = updated
    this.persist?.()
    return { ...updated, products: [...updated.products] }
  }

  // -- Analytics (from in-memory/confirmed data only) ----------------------------
  async getAnalytics(filters?: AnalyticsFilters): Promise<AnalyticsReport> {
    const events = this.state.statusEvents
    const messages = this.state.messages

    // Match production analytics: unique known creators who received outreach,
    // and the subset who replied. Repeated or unsolicited inbound mail is not
    // another contacted creator; unknown (null) ids are not an identity.
    const contactedIds = new Set(messages
      .filter((m) => m.direction === 'outbound' && m.creatorId)
      .map((m) => m.creatorId))
    const repliedContactedIds = new Set(messages
      .filter((m) => m.direction === 'inbound' && m.creatorId && contactedIds.has(m.creatorId))
      .map((m) => m.creatorId))
    const uniqueContacted = contactedIds.size
    const replies = messages.filter((m) => m.direction === 'inbound').length
    const interested = events.filter((e) => e.workflow === 'sample' && e.status === 'interested').length
    const showcaseUpdated = events.filter((e) => e.workflow === 'sample' && e.status === 'showcase_updated').length
    const paidNegotiating = events.filter((e) => e.workflow === 'paid' && e.status === 'negotiating').length

    const replyRate = clampedPct(repliedContactedIds.size, uniqueContacted)

    return {
      period: filters?.from || filters?.to ? { from: filters.from, to: filters.to } : undefined,
      summary: {
        emailsSent: messages.filter((m) => m.direction === 'outbound').length,
        uniqueCreatorsContacted: uniqueContacted,
        replies,
        interested,
        showcaseUpdated,
        productListSent: events.filter((e) => e.status === 'product_list_sent').length,
        productSelected: events.filter((e) => e.status === 'product_selected').length,
        sampleRequested: events.filter((e) => e.status === 'sample_requested').length,
        sampleApproved: events.filter((e) => e.status === 'sample_approved').length,
        paidNegotiating,
        paidOfferSent: events.filter((e) => e.status === 'offer_sent').length,
        paidAccepted: events.filter((e) => e.status === 'accepted').length,
        paidCompleted: events.filter((e) => e.status === 'completed').length,
        replyRate,
        conversionRates: { replyRate },
      },
      subjects: [],
      sendTime: [],
    }
  }

  /** Shared cadence computation used by getDashboardMetrics and listFollowupDueThreadIds. */
  private computeFollowupDue(): { count: number; stageCounts: DashboardMetrics['followUpStages']; dueIds: string[] } {
    const messages = this.state.messages
    const outbox = this.state.outbox

    const byThread = new Map<string, Message[]>()
    for (const m of messages) {
      const arr = byThread.get(m.threadId) ?? []
      arr.push(m)
      byThread.set(m.threadId, arr)
    }

    // In-flight outbox work suppresses a follow-up. `sent` does NOT: a sent
    // reply is already part of the thread history and starts the next stage.
    const engaged = new Set<string>()
    for (const it of outbox) {
      if (it.threadId && (it.status === 'draft' || it.status === 'approved' || it.status === 'sending')) {
        engaged.add(it.threadId)
      }
    }

    const sendable = new Set<string>()
    const protectedThreads = new Set<string>()
    const excluded = new Set(['creator.example.011@example.com', 'creator.example.012@example.com'])
    for (const m of messages) {
      if (m.direction !== 'inbound' || !m.threadId) continue
      if (m.outlookEntryId || m.outlookMessageId) sendable.add(m.threadId)
      if (excluded.has((m.fromAddress || '').toLowerCase())) protectedThreads.add(m.threadId)
    }

    const now = Date.now()
    const at = (m: Message) => new Date(m.receivedAt || m.sentAt).getTime()

    const stageCounts: DashboardMetrics['followUpStages'] = { 1: 0, 2: 0, 3: 0, 4: 0 }
    let count = 0
    const dueIds: string[] = []
    for (const [tid, list] of byThread) {
      const last = [...list].sort((a, b) => at(b) - at(a))[0]
      if (!last || last.direction === 'inbound') continue
      if (!protectedThreads.has(tid)) {
        if (engaged.has(tid)) continue
        if (!sendable.has(tid)) continue
      }

      // The cadence is anchored on the first outbound message after the
      // creator's last reply. A reply resets the silent streak.
      const lastInboundAt = Math.max(
        0,
        ...list.filter((m) => m.direction === 'inbound').map(at).filter((t) => !Number.isNaN(t)),
      )
      const streak = list
        .filter((m) => m.direction === 'outbound')
        .map((m) => ({ m, t: at(m) }))
        .filter(({ t }) => !Number.isNaN(t) && t > lastInboundAt)
        .sort((a, b) => a.t - b.t)
      if (streak.length === 0) continue

      const daysSinceFirst = (now - streak[0].t) / 86_400_000
      const stage = dueFollowUpStage(streak.length, daysSinceFirst)
      // Only never-blasted creators surface as due: a thread with exactly one
      // outbound in the silent streak (stage 1) is the first follow-up still
      // pending. A creator who already received a follow-up ("blasted") is
      // excluded so they stay archived and don't reappear on the daily loop.
      if (stage === 1) {
        count++
        stageCounts[1]++
        dueIds.push(tid)
      }
    }
    return { count, stageCounts, dueIds }
  }

  async getDashboardMetrics(): Promise<DashboardMetrics> {
    const { count, stageCounts } = this.computeFollowupDue()
    return { followups: count, followUpStages: stageCounts }
  }

  async listFollowupDueThreadIds(): Promise<string[]> {
    return this.computeFollowupDue().dueIds
  }
}
