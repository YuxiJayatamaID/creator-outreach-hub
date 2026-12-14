// Mock dataset — synthetic, clearly fake. Never treated as real data.
// Generated deterministically (seeded) to exercise journey, timeline, and
// analytics features. Shape follows src/types/index.ts.

import type {
  Campaign,
  Classification,
  Creator,
  CreatorCampaign,
  CreatorEvent,
  Deal,
  FollowupQueueItem,
  JourneyStage,
  Message,
  SampleEvent,
  Sequence,
  Suppression,
  TemplateVersion,
  Thread,
  TimelineEvent,
  IdentityResolution,
  ImportBatch,
  AuditEntry,
  TeamMember,
} from '../types'

// ---------------------------------------------------------------- Seeded RNG
let seed = 20261001
function rand(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}
function randInt(min: number, max: number): number {
  return Math.floor(rand() * (max - min + 1)) + min
}
function pick<T>(arr: T[]): T {
  return arr[randInt(0, arr.length - 1)]
}
// Day offset from 2026-10-01 UTC; hour 0-23.
function at(dayOffset: number, hour: number): string {
  const ms = Date.UTC(2026, 9, 1 + dayOffset, hour)
  return new Date(ms).toISOString()
}

// ---------------------------------------------------------------- Static reference data
export const mockCampaigns: Campaign[] = [
  {
    id: 101, name: 'Fall Glow Launch', brand: 'Demo Skincare', offer: '3 free products for Showcase', ctaPhrase: 'YES UPDATED',
    startDate: '2026-09-20', endDate: '2026-10-31', priority: 'high', status: 'active', totalSent: 240, replied: 84,
    commission: '15% on TikTok Shop sales', sampleEligibility: 'Up to 3 free products',
    description: 'Skincare glow-up launch. Creators add featured products to Showcase, reply YES UPDATED.',
    products: [
      { name: 'Glow Serum', price: 32 }, { name: 'Hydra Cream', price: 28 }, { name: 'Vitamin C Booster', price: 24 },
      { name: 'Lip Set', price: 18 }, { name: 'Body Lotion', price: 22 },
    ],
  },
  {
    id: 102, name: 'Fitness Series', brand: 'Demo Active', offer: 'Commission 15%', ctaPhrase: 'Interested',
    startDate: '2026-10-01', endDate: '2026-11-15', priority: 'normal', status: 'active', totalSent: 160, replied: 41,
    commission: '15% commission flat', sampleEligibility: '1 sample product + affiliate link',
    description: 'Athleisure + fitness accessories. Commission-based collab.',
    products: [
      { name: 'Yoga Mat Pro', price: 45 }, { name: 'Resistance Bands', price: 20 }, { name: 'Water Bottle 1L', price: 16 },
    ],
  },
  {
    id: 103, name: 'Tech Drop', brand: 'Demo Electronics', offer: 'Review unit + commission', ctaPhrase: 'YES UPDATED',
    startDate: '2026-09-01', endDate: '2026-10-20', priority: 'low', status: 'ended', totalSent: 95, replied: 22,
    commission: '12% + review unit', sampleEligibility: '1 review unit per creator',
    description: 'Electronics review campaign (ended).',
    products: [
      { name: 'Earbuds Pro', price: 79 }, { name: 'Smart Watch S2', price: 129 }, { name: 'Phone Stand', price: 25 },
    ],
  },
]

export const mockSequences: Sequence[] = [
  { id: 8, campaignId: 101, name: 'Fall Glow follow-up', maxAttempts: 2, active: true },
  { id: 9, campaignId: 102, name: 'Fitness Series follow-up', maxAttempts: 1, active: true },
]

export const mockSuppressions: Suppression[] = [
  { id: 10001, creatorId: null, campaignId: null, normalizedEmail: 'noreply@example.com', reason: 'unsubscribe', effectiveUntil: '2027-10-12' },
  { id: 10002, creatorId: 6, campaignId: null, reason: 'do_not_contact', note: 'Asked to be removed.' },
]

export const mockTemplates: TemplateVersion[] = [
  { id: 11001, campaignId: 101, internalName: 'fall-glow-outreach', version: 1, subject: 'Fall Glow Launch Showcase', body: 'Add these products and reply YES UPDATED.', ctaPhrase: 'YES UPDATED', createdAt: '2026-09-18' },
  { id: 11002, campaignId: 101, internalName: 'fall-glow-outreach', version: 2, subject: 'Glow this Fall with Demo', body: 'Hi! Add product links and reply YES UPDATED.', ctaPhrase: 'YES UPDATED', createdAt: '2026-10-05' },
  { id: 11003, campaignId: null, internalName: 'welcome-generic', version: 1, subject: 'Welcome to Demo', body: 'Thanks for joining!', createdAt: '2026-08-01' },
]

export const mockImportBatches: ImportBatch[] = [
  { id: 12001, filename: 'sent_fall_glow.csv', recordCount: 240, importedAt: '2026-10-02T09:00:00Z', status: 'completed' },
  { id: 12002, filename: 'replies_oct.csv', recordCount: 85, importedAt: '2026-10-13T10:00:00Z', status: 'completed' },
]

export const mockResolutions: IdentityResolution[] = [
  { id: 13001, email: 'aria@example.com', status: 'auto_matched', resolvedCreatorId: 1 },
  { id: 13002, email: 'unknown@example.com', status: 'unresolved' },
]

export const mockAudit: AuditEntry[] = [
  { id: 14001, tableName: 'outreach_creator_campaigns', recordId: '1', action: 'insert', newValue: { creatorId: 1 }, changedBy: 'alex', createdAt: '2026-10-02T09:00:00Z' },
]

export const mockTeam: TeamMember[] = [
  { userId: 'u-alex', displayName: 'Alex', addedAt: '2026-09-01' },
]

// ---------------------------------------------------------------- Journey model
interface StepDef {
  stage: JourneyStage
  msgs: { dir: 'in' | 'out'; cls?: string }[]
}

const STEPS: StepDef[] = [
  { stage: 'outreach_sent', msgs: [{ dir: 'out' }] },
  { stage: 'showcase_updated', msgs: [{ dir: 'in', cls: 'showcase_updated' }] },
  { stage: 'product_list_sent', msgs: [{ dir: 'out' }] },
  { stage: 'product_selected', msgs: [{ dir: 'in', cls: 'product_selected' }] },
  { stage: 'sample_flow', msgs: [{ dir: 'in', cls: 'sample_request' }, { dir: 'out' }] },
  { stage: 'paid_negotiating', msgs: [{ dir: 'in', cls: 'negotiation' }] },
  { stage: 'deal_accepted', msgs: [{ dir: 'in', cls: 'deal_accepted' }] },
]

const SUBJECTS = [
  { s: 'Demo Fall Glow — join our Showcase', base: 0.06 },
  { s: 'Fitness Series — Interested?', base: 0.18 },
  { s: 'Tech Drop — review offer', base: 0.22 },
  { s: 'New brand collab — exclusive slots', base: 0.4 },
  { s: 'Last call: Showcase update', base: 0.12 },
]

const PRODUCTS = ['Glow Serum', 'Hydra Cream', 'Vitamin C Booster', 'Lip Set', 'Body Lotion']

function bodyForCls(cls: string | undefined, products: string[]): string {
  switch (cls) {
    case 'showcase_updated': return 'Yes, I have added the products to my Showcase.'
    case 'product_selected': return `I would like ${products.join(' and ')} please.`
    case 'sample_request': return 'Please send me the sample request form.'
    case 'negotiation': return 'Can we discuss the terms? I am open to a paid collaboration.'
    case 'deal_accepted': return 'Accept the terms — see the agreed details.'
    default: return "Thanks for the note — I'd like to know more."
  }
}
function summaryForCls(cls: string | undefined): string {
  switch (cls) {
    case 'showcase_updated': return 'Creator confirmed Showcase updated.'
    case 'product_selected': return 'Creator selected products.'
    case 'sample_request': return 'Creator requested sample information.'
    case 'negotiation': return 'Creator opened negotiation.'
    case 'deal_accepted': return 'Creator accepted the deal.'
    default: return 'Creator interested, wants more info.'
  }
}
function intentForCls(cls: string | undefined): string {
  switch (cls) {
    case 'showcase_updated': return 'interested'
    case 'product_selected': return 'interested'
    case 'sample_request': return 'interested'
    case 'negotiation': return 'interested'
    case 'deal_accepted': return 'interested'
    default: return 'interested'
  }
}
function categoryForCls(cls: string | undefined): string {
  return cls ?? 'interested_needs_info'
}
function stageForCls(cls: string | undefined): string {
  switch (cls) {
    case 'showcase_updated': return 'showcase_updated'
    case 'product_selected': return 'product_selected'
    case 'sample_request': return 'sample_request'
    case 'negotiation': return 'negotiation'
    case 'deal_accepted': return 'deal_accepted'
    default: return 'interested_needs_info'
  }
}

// ---------------------------------------------------------------- Generator
interface GenResult {
  creators: Creator[]
  cc: CreatorCampaign[]
  threads: Thread[]
  messages: Message[]
  classifications: Classification[]
  events: CreatorEvent[]
  samples: SampleEvent[]
  deals: Deal[]
  followups: FollowupQueueItem[]
  journeys: Record<number, JourneyStage>
  timelines: Record<number, TimelineEvent[]>
  creatorNames: Record<number, string>
  companyNames: Record<number, string>
}

function gen(count: number): GenResult {
  let idSeq = 1000
  const nextId = () => idSeq++

  const creators: Creator[] = []
  const cc: CreatorCampaign[] = []
  const threads: Thread[] = []
  const messages: Message[] = []
  const classifications: Classification[] = []
  const events: CreatorEvent[] = []
  const samples: SampleEvent[] = []
  const deals: Deal[] = []
  const followups: FollowupQueueItem[] = []
  const journeys: Record<number, JourneyStage> = {}
  const timelines: Record<number, TimelineEvent[]> = {}
  const creatorNames: Record<number, string> = {}
  const companyNames: Record<number, string> = {}

  for (let i = 0; i < count; i++) {
    const creatorId = 101 + i
    const username = `user${creatorId}`
    const email = `creator${creatorId}@example.com`
    const subj = pick(SUBJECTS)
    const campaignId = pick([101, 102, 103])

    // Workflow depth driven by subject base (reply likelihood).
    let d = 0
    if (rand() < subj.base) d = 1
    if (d === 1 && rand() < 0.8) d = 2
    if (d === 2 && rand() < 0.7) d = 3
    if (d === 3 && rand() < 0.8) d = 4
    if (d === 4 && rand() < 0.4) d = 5
    if (d === 5 && rand() < 0.55) d = 6

    const stage = STEPS[d].stage
    journeys[creatorId] = stage
    creatorNames[creatorId] = username
    companyNames[creatorId] = email

    creators.push({ id: creatorId, email, normalizedEmail: email, tikTokLink: `@${username}`, normalizedTikTok: `@${username}`, recordDate: at(0, 9), category: d >= 5 ? 'paid' : 'standard' })
    cc.push({ id: nextId(), creatorId, campaignId, outreachState: d >= 1 ? 'replied' : 'contacted', ctaState: d >= 1 ? 'completed' : 'pending', conversationState: d >= 1 ? (d >= 3 ? 'open' : 'waiting_alex') : 'waiting_creator', masterdataStatus: d >= 1 ? 'pending' : 'not_required' })

    const tl: TimelineEvent[] = []
    let day = 26 + Math.floor(i / 3)
    let tId = nextId()

    // Walk steps up to depth d.
    for (let s = 0; s <= d; s++) {
      const step = STEPS[s]
      for (const m of step.msgs) {
        const hour = randInt(8, 18)
        const isIn = m.dir === 'in'
        const msgId = nextId()
        const products = m.cls === 'product_selected' ? [pick(PRODUCTS), pick(PRODUCTS)].filter((v, idx, a) => a.indexOf(v) === idx) : []
        messages.push({
          id: msgId,
          threadId: tId,
          creatorId,
          campaignId,
          direction: m.dir === 'in' ? 'inbound' : 'outbound',
          subject: isIn ? `Re: ${subj.s}` : subj.s,
          body: isIn ? bodyForCls(m.cls, products) : `Hi! ${subj.s} — check our offer.`,
          receivedAt: at(day, hour),
          source: isIn ? 'manual-import' : 'batch-reply',
          matchStatus: 'matched',
        })
        tl.push({ kind: isIn ? 'message_in' : 'message_out', at: at(day, hour), summary: isIn ? 'Inbound reply' : `Sent: ${subj.s}`, author: isIn ? 'creator' : 'me' })

        if (isIn && m.cls) {
          const clsId = nextId()
          classifications.push({
            id: clsId,
            messageId: msgId,
            intent: intentForCls(m.cls),
            replyCategory: categoryForCls(m.cls),
            summary: summaryForCls(m.cls),
            ctaStatus: m.cls === 'showcase_updated' ? 'completed' : 'not_completed',
            ctaPhraseDetected: m.cls === 'showcase_updated' ? 'added it' : null,
            sampleIntent: m.cls === 'sample_request' ? 'requested' : 'not_requested',
            sampleStatus: m.cls === 'sample_request' ? 'requested' : 'unknown',
            showcaseStatus: m.cls === 'showcase_updated' ? 'confirmed' : 'not_confirmed',
            whatsAppShared: false,
            paidIntent: m.cls === 'negotiation' || m.cls === 'deal_accepted',
            questions: m.cls === 'product_selected' ? [] : ['Send details.'],
            suggestedNextAction: stageForCls(m.cls),
            conversationState: d >= 3 ? 'waiting_for_alex' : 'open',
            confidence: rand() < 0.2 ? 0.62 : 0.9 + rand() * 0.08,
            model: 'mock',
            promptVersion: 'v0',
            requiresHumanReview: false,
            reviewStatus: 'approved',
          })
          tl.push({ kind: 'classification', at: at(day, hour), summary: `AI: ${summaryForCls(m.cls)}`, author: 'ai' })
        }
        day += 1
      }
      // Journey change event for each reached stage (after applying its msgs).
      tl.push({ kind: 'journey', at: at(day, 9), summary: `Stage: ${step.stage.replace(/_/g, ' ')}`, author: 'ai' })
    }

    events.push({ id: nextId(), creatorId, eventType: stage, occurredAt: at(day, 9), payload: { stage } })
    timelines[creatorId] = tl

    // Sample workflow
    if (d >= 4) {
      samples.push({ id: nextId(), creatorId, eventType: 'sample_request_submitted', occurredAt: at(day - 1, 10) })
      if (d >= 5) samples.push({ id: nextId(), creatorId, eventType: 'sample_approved', occurredAt: at(day, 10) })
    }

    // Paid deals (accepted only when explicit agreement evidence)
    if (d >= 5) {
      const amount = 250 + randInt(0, 5) * 50
      const status = d >= 6 ? 'accepted' : 'negotiating'
      deals.push({
        id: nextId(),
        creatorId,
        status,
        proposedTerms: `$${amount} + 15% commission`,
        acceptedTerms: d >= 6 ? `$${amount} + 15% commission` : undefined,
        deliverables: '2 TikToks + 1 LIVE',
        amount,
        dueDate: '2026-12-10',
        acceptedAt: d >= 6 ? at(day, 11) : undefined,
        completedAt: undefined,
      })
    }

    // Follow-up due for contacted-but-no-reply creators
    if (d === 0) {
      followups.push({ id: nextId(), creatorId, campaignId, sequenceId: campaignId === 101 ? 8 : 9, stepNumber: 1, status: 'candidate', dueAt: at(day + 5, 8), priority: 'normal', eligibilityReason: 'No reply after 3 business days.', lastContactedAt: at(day - 1, 8) })
    }
  }

  return { creators, cc, threads, messages, classifications, events, samples, deals, followups, journeys, timelines, creatorNames, companyNames }
}

const G = gen(35)

export const mockCreators: Creator[] = G.creators
export const mockCreatorCampaigns: CreatorCampaign[] = G.cc
export const mockThreads: Thread[] = G.threads
export const mockMessages: Message[] = G.messages
export const mockClassifications: Classification[] = G.classifications
export const mockCreatorEvents: CreatorEvent[] = G.events
export const mockSampleEvents: SampleEvent[] = G.samples
export const mockDeals: Deal[] = G.deals
export const mockFollowupQueue: FollowupQueueItem[] = G.followups

export const mockJourneyStages: Record<number, JourneyStage> = G.journeys
export const mockTimelines: Record<number, TimelineEvent[]> = G.timelines
export const mockCreatorNames: Record<number, string> = G.creatorNames
export const mockCompanyNames: Record<number, string> = G.companyNames
