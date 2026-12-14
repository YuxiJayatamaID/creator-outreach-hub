/**
 * PipelineTracker — a single-line status control for a creator.
 *
 * Renders creator stats + the Sample track inline in one calm row: neutral stat
 * chips, a quiet stage dropdown, and an inline AI-suggestion chip that is
 * confirmable (never auto-applied). Changing the dropdown moves the creator
 * there manually.
 */
import type { ClassificationCandidate, StatusEvent, Workflow, WorkflowStage } from '../types/outreach'
import { SAMPLE_STAGES } from '../types/outreach'
import { ArrowUpRight, Check, ChevronDown, DollarSign, Package, Sparkles } from 'lucide-react'

const STAGE_LABELS: Record<string, string> = {
  interested: 'Interested',
  showcase_updated: 'Showcase updated',
  product_list_sent: 'List sent',
  product_selected: 'Selected',
  sample_requested: 'Requested',
  sample_approved: 'Approved',
}

function label(stage?: string): string {
  return STAGE_LABELS[stage ?? ''] ?? stage ?? '—'
}

function fmtNum(v?: number | null): string {
  if (v == null) return '—'
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  return String(v)
}

export interface PipelineStats {
  revenue?: number | null
  itemSold?: number | null
  tiktokLink?: string | null
  campaign?: string | null
  source?: string | null
}

const chip =
  'inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-0.5 text-xs font-medium text-gray-600'

export function PipelineTracker({
  workflows,
  statusEvents,
  suggestions,
  stats,
  onAdvance,
  onConfirmSuggestion,
}: {
  workflows: Workflow[]
  statusEvents: StatusEvent[]
  suggestions: ClassificationCandidate[]
  stats?: PipelineStats
  onAdvance: (args: { status: WorkflowStage; workflowId?: string; priorStatus?: WorkflowStage }) => void | Promise<void>
  onConfirmSuggestion: (candidateId: string) => void | Promise<void>
}) {
  const wf = workflows.find((w) => w.type === 'sample')
  const latest = statusEvents.find((e) => e.workflow === 'sample')
  const current = latest?.status as WorkflowStage | undefined

  const suggestion = suggestions.find((s) => s.workflow === 'sample' && s.proposedStatus && s.decision === 'pending')

  const hasStats = !!(stats && (stats.revenue != null || stats.itemSold != null || stats.tiktokLink || stats.campaign || stats.source))

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-gray-100 bg-white px-5 py-2.5">
      {hasStats && (
        <div className="flex flex-wrap items-center gap-1.5">
          {stats!.revenue != null && (
            <span className={chip}>
              <DollarSign className="h-3 w-3 text-gray-400" />
              {fmtNum(stats!.revenue)}
            </span>
          )}
          {stats!.itemSold != null && (
            <span className={chip}>
              <Package className="h-3 w-3 text-gray-400" />
              {fmtNum(stats!.itemSold)} sold
            </span>
          )}
          {stats!.tiktokLink && (
            <a href={stats!.tiktokLink} target="_blank" rel="noreferrer" className={`${chip} transition hover:bg-gray-50`}>
              TikTok
              <ArrowUpRight className="h-3 w-3 text-gray-400" />
            </a>
          )}
          {stats!.campaign && <span className={chip}>Campaign: {stats!.campaign}</span>}
          {stats!.source && <span className={chip}>Source: {stats!.source}</span>}
        </div>
      )}

      {hasStats && <span className="h-4 w-px bg-gray-200" />}

      {/* Sample track dropdown */}
      <div className="inline-flex items-center gap-2">
        <span className="text-xs font-medium text-gray-500">Sample</span>

        <span className="relative inline-flex items-center">
          <select
            value={current ?? ''}
            onChange={(e) => {
              const status = e.target.value as WorkflowStage
              if (!status || status === current) return
              void onAdvance({ status, workflowId: wf?.id, priorStatus: current })
            }}
            className="cursor-pointer appearance-none rounded-lg border border-gray-200 bg-white py-1 pl-2.5 pr-6 text-xs font-medium text-gray-700 outline-none transition hover:bg-gray-50 focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
            title="Current stage — choose to move the creator"
          >
            <option value="" disabled>
              {current ? label(current) : 'Not started'}
            </option>
            {SAMPLE_STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {label(stage)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-gray-400" />
        </span>
      </div>

      {suggestion && (
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE6FA] bg-[#EAF1FF] py-0.5 pl-2 pr-1">
          <Sparkles className="h-3 w-3 text-[#0F4299]" />
          <span className="text-xs font-medium text-[#0A2A6B]">→ {label(suggestion.proposedStatus)}</span>
          <button
            onClick={() => void onConfirmSuggestion(suggestion.id)}
            className="inline-flex items-center gap-0.5 rounded-md bg-[#1352BF] px-2 py-0.5 text-xs font-semibold text-white transition hover:bg-[#0F4299]"
          >
            <Check className="h-3 w-3" /> Confirm
          </button>
        </span>
      )}
    </div>
  )
}
