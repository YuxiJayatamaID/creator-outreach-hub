import { Check, CircleDot, DollarSign, ExternalLink, History, Package, Sparkles, Users } from 'lucide-react'
import type { CampaignContext, CreatorRecord, StatusEvent, Workflow, WorkflowStage, WorkflowType } from '../types/outreach'

/**
 * CreatorDetailPanel — the "RIGHT detail panel" from the revamp reference.
 *
 * Renders, for one creator:
 *   - Profile (avatar gradient, name, email, TikTok, followers, revenue)
 *   - Track status as SEPARATE pills (sample vs paid — never one blended status)
 *   - Append-only status timeline (system events, newest first; never edited)
 *   - Campaign context (only what is present in data — never invented)
 *
 * Pure presentational component: it never writes, confirms, or mutates.
 */

const WORKFLOW_LABEL: Record<WorkflowType, string> = {
  sample: 'Sample',
  paid: 'Paid',
}

const STAGE_LABELS: Record<string, string> = {
  interested: 'Interested',
  showcase_updated: 'Showcase updated',
  product_list_sent: 'List sent',
  product_selected: 'Selected',
  sample_requested: 'Requested',
  sample_approved: 'Approved',
  not_started: 'Not started',
  negotiating: 'Negotiating',
  offer_sent: 'Offer sent',
  accepted: 'Accepted',
  completed: 'Completed',
  declined: 'Declined',
}

function stageLabel(stage?: WorkflowStage | string): string {
  if (!stage) return 'Not started'
  return STAGE_LABELS[stage] ?? stage
}

const WORKFLOW_DOT: Record<WorkflowType, string> = {
  sample: 'bg-[#1352BF]',
  paid: 'bg-[#7C3AED]',
}

function fmtNum(v?: number | null): string {
  if (v == null) return '—'
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  return String(v)
}

function displayName(record: CreatorRecord | null): string {
  if (record?.email) {
    const local = record.email.split('@')[0]
    if (local) return local.replace(/[._\d]+/g, ' ').trim() || `#${record.id}`
  }
  return record ? `#${record.id}` : '—'
}

function fmtDate(iso?: string): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

export interface CreatorDetailPanelProps {
  record: CreatorRecord | null
  workflows: Workflow[]
  statusEvents: StatusEvent[]
  campaigns?: CampaignContext[]
}

const chip = 'inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-medium text-gray-600'

function TrackRow({ type, stage }: { type: WorkflowType; stage?: WorkflowStage }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`h-2 w-2 shrink-0 rounded-full ${WORKFLOW_DOT[type]}`} />
      <span className="w-12 shrink-0 text-xs font-medium text-gray-500">{WORKFLOW_LABEL[type]}</span>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF1FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#0A2A6B]">
        <CircleDot className="h-3 w-3 text-[#1352BF]" />
        {stageLabel(stage)}
      </span>
    </div>
  )
}

export function CreatorDetailPanel({ record, workflows, statusEvents, campaigns }: CreatorDetailPanelProps) {
  const wfSample = workflows.find((w) => w.type === 'sample')
  const wfPaid = workflows.find((w) => w.type === 'paid')

  // Newest status per workflow type (append-only → just take the latest record).
  const latestOf = (workflowId?: string, type?: WorkflowType): WorkflowStage | undefined =>
    [...statusEvents]
      .filter((e) => (workflowId ? e.workflowId === workflowId : e.workflow === type))
      .sort((a, b) => (a.confirmedAt > b.confirmedAt ? -1 : 1))[0]?.status

  const sampleStage = latestOf(wfSample?.id, 'sample') ?? statusEvents.find((e) => e.workflow === 'sample')?.status
  const paidStage = latestOf(wfPaid?.id, 'paid') ?? statusEvents.find((e) => e.workflow === 'paid')?.status

  const timeline = [...statusEvents].sort((a, b) => (a.confirmedAt > b.confirmedAt ? -1 : 1))
  const campaignName = (campaignId: string | null): string | undefined =>
    campaignId ? campaigns?.find((c) => c.id === campaignId)?.name : undefined

  const sampleCampaign = campaignName(wfSample?.campaignId ?? null)
  const paidCampaign = campaignName(wfPaid?.campaignId ?? null)
  const hasCampaignContext = Boolean(sampleCampaign || paidCampaign || record?.category === 'paid')

  return (
    <div className="flex flex-col gap-3">
      {/* Profile */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2E6BD8] to-[#0A2A6B] text-base font-bold text-white shadow-md">
            {displayName(record)[0]?.toUpperCase() ?? '?'}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900">{displayName(record)}</p>
            <p className="truncate text-xs text-gray-500">{record?.email ?? 'no email'}</p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {record?.followers != null && (
            <span className={chip}>
              <Users className="h-3 w-3 text-gray-400" />
              {fmtNum(record.followers)} followers
            </span>
          )}
          {record?.tiktokLink ? (
            <a href={record.tiktokLink} target="_blank" rel="noreferrer" className={`${chip} transition hover:bg-gray-100`}>
              TikTok
              <ExternalLink className="h-3 w-3 text-gray-400" />
            </a>
          ) : null}
          {record?.category === 'paid' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#6D28D9]">
              <Sparkles className="h-3 w-3" /> Paid
            </span>
          )}
        </div>
      </div>

      {/* Track status — sample & paid kept fully separate */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-card">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-400">Status</h3>
        <div className="mt-2.5 space-y-2">
          <TrackRow type="sample" stage={sampleStage} />
          <TrackRow type="paid" stage={paidStage} />
        </div>

        {hasCampaignContext && (
          <div className="mt-3 border-t border-gray-100 pt-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-400">
              <Package className="h-3 w-3" /> Campaign
            </div>
            <div className="mt-1.5 space-y-1">
              {sampleCampaign && (
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-gray-700">
                  <DollarSign className="h-3.5 w-3.5 text-gray-400" /> Sample · {sampleCampaign}
                </div>
              )}
              {paidCampaign && (
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-gray-700">
                  <DollarSign className="h-3.5 w-3.5 text-gray-400" /> Paid · {paidCampaign}
                </div>
              )}
              {!sampleCampaign && !paidCampaign && (
                <div className="text-xs text-gray-400">No campaign context recorded yet.</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Timeline — append-only system events */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-card">
        <div className="flex items-center gap-1.5">
          <History className="h-3.5 w-3.5 text-gray-400" />
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-400">Timeline</h3>
          <span className="ml-auto text-[10px] font-medium text-gray-400">append-only</span>
        </div>

        {timeline.length === 0 ? (
          <div className="mt-2.5 text-xs text-gray-400">No status events recorded yet.</div>
        ) : (
          <ul className="mt-2.5 space-y-2.5">
            {timeline.slice(0, 8).map((e) => (
              <li key={e.id} className="relative pl-5">
                <span
                  className={`absolute left-0 top-1.5 h-2 w-2 rounded-full ${WORKFLOW_DOT[e.workflow] ?? 'bg-gray-300'}`}
                />
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-semibold text-gray-800">
                    {WORKFLOW_LABEL[e.workflow]} → {stageLabel(e.status)}
                  </span>
                  <span className="ml-auto shrink-0 text-[10px] font-medium text-gray-400">{fmtDate(e.confirmedAt)}</span>
                </div>
                {e.priorStatus && e.priorStatus !== e.status && (
                  <div className="text-[11px] text-gray-500">from {stageLabel(e.priorStatus)}</div>
                )}
                {e.evidenceQuote && (
                  <p className="mt-0.5 text-[11px] italic leading-relaxed text-gray-500">“{e.evidenceQuote}”</p>
                )}
                {e.manualReason && <p className="mt-0.5 text-[11px] text-gray-500">{e.manualReason}</p>}
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-gray-400">
                  <Check className="h-3 w-3 text-[#15803D]" />
                  <span>{e.source === 'manual' ? 'manual' : 'email evidence'}</span>
                  <span>· {e.actor}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
