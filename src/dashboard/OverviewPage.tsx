import { useState } from 'react'
import { Inbox } from 'lucide-react'
import { TodoList } from './TodoList'
import { ReportModal } from './ReportModal'
import { InsightsCard } from './InsightsCard'
import { PerfHealthCard } from './PerfHealthCard'
import { useOverviewData } from './useOverviewData'

function MetricSkeleton() {
  return <span className="inline-block h-7 w-14 rounded bg-gray-100" />
}

export function OverviewPage({ onNavigate }: { onNavigate: (k: string) => void }) {
  const { loading, error, metrics, inbox, insights } = useOverviewData()
  const [reportOpen, setReportOpen] = useState(false)

  const reviewCount = inbox.filter((i) => i.needsReview).length
  const pending = inbox.length

  // Lead actions come first; the rest (Replies, Samples, Collaborations) are secondary.
  const followups = metrics.find((m) => m.label === 'Follow-ups')
  const secondary = metrics.filter((m) => m.label !== 'Follow-ups')

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          Could not load live data: {error}
        </div>
      )}

      {/* Title row — noun, one finding, one primary action. */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Overview</h1>
          <p className="mt-1 text-sm text-gray-500">
            {pending > 0
              ? `${pending} ${pending === 1 ? 'conversation needs' : 'conversations need'} a decision${reviewCount > 0 ? ` · ${reviewCount} awaiting AI review` : ''}.`
              : 'Your daily creator outreach at a glance.'}
          </p>
        </div>
        <button
          onClick={() => onNavigate('inbox')}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#1352BF] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0F4299] active:scale-[0.99]"
        >
          <Inbox className="h-4 w-4" />
          Open Inbox
        </button>
      </div>

      {/* One flat surface, hairline-divided — no card borders or shadows. */}
      <section aria-label="At a glance" className="overflow-hidden rounded-2xl bg-white ring-1 ring-gray-200/80">
        {/* Lead action strip — the screen's question answered first. */}
        <div className="grid grid-cols-1 divide-y divide-gray-100 sm:grid-cols-2 sm:divide-y-0 sm:divide-x">
          <div className="min-w-0 px-6 py-6">
            <p className="text-sm text-gray-500">Needs a decision</p>
            <p className="mt-2 text-4xl font-semibold leading-none tracking-tight text-gray-900 tabular-nums">
              {loading ? <MetricSkeleton /> : String(pending)}
            </p>
            <p className="mt-2.5 text-sm text-gray-400">
              {reviewCount > 0 ? `${reviewCount} awaiting AI review` : 'Nothing flagged for review'}
            </p>
          </div>
          <div className="min-w-0 px-6 py-6">
            <p className="text-sm text-gray-500">Follow-ups due</p>
            <p className="mt-2 text-4xl font-semibold leading-none tracking-tight text-gray-900 tabular-nums">
              {loading || !followups ? <MetricSkeleton /> : followups.value}
            </p>
            <p className="mt-2.5 text-sm text-gray-400">{followups?.note}</p>
          </div>
        </div>

        {/* Secondary strip */}
        <div className="grid grid-cols-1 divide-y divide-gray-100 border-t border-gray-100 sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
          {secondary.map((m) => (
            <div key={m.label} className="min-w-0 px-6 py-4">
              <p className="text-sm text-gray-500">{m.label}</p>
              <p className="mt-1.5 text-2xl font-semibold leading-none text-gray-900 tabular-nums">
                {loading ? <MetricSkeleton /> : m.value}
              </p>
              {m.note && <p className="mt-1.5 text-xs text-gray-400">{m.note}</p>}
            </div>
          ))}
        </div>

        {/* Live USEE performance */}
        <div className="border-t border-gray-100">
          <PerfHealthCard flat />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Today Checklist — full-height column */}
        <div className="flex min-h-0 flex-col lg:min-h-[440px]">
          <div className="min-h-0 flex-1">
            <TodoList onNavigate={onNavigate} onReport={() => setReportOpen(true)} />
          </div>
        </div>

        {/* Insight — merged card */}
        <div className="min-w-0">
          <InsightsCard insights={insights} />
        </div>
      </div>

      {reportOpen && <ReportModal open={reportOpen} onClose={() => setReportOpen(false)} />}
    </div>
  )
}
