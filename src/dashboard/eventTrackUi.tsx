import type { PerfSignal } from '../lib/eventTrack'
import { CHIP_LABEL } from '../lib/useeStatus'
import type { PerfContactState } from '../lib/perfState'
import { recommendNextStep } from '../lib/perfSuggest'

/**
 * eventTrackUi — read-only performance overlay for the production Inbox.
 * Rendered only when VITE_SHOW_EVENT_TRACK=1 (staging). Numbers come from the
 * read-only usee API — never invented.
 */

const PERF_TONE: Record<string, string> = {
  gmv: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  posting: 'bg-sky-50 text-sky-700 border-sky-200',
  showcase: 'bg-violet-50 text-violet-700 border-violet-200',
  not_started: 'bg-gray-50 text-gray-500 border-gray-200',
}

const fmtMoney = (n: number) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 })

/** Small badges for an inbox row (GMV / Posting / Showcase + GMV amount). */
export function PerfBadges({ perf }: { perf?: PerfSignal }) {
  if (!perf) return null
  return (
    <span className="mt-0.5 inline-flex flex-wrap items-center gap-1">
      <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${PERF_TONE[perf.chip]}`}>
        {CHIP_LABEL[perf.chip]}
      </span>
      {perf.gmv > 0 && (
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
          {fmtMoney(perf.gmv)} GMV
        </span>
      )}
    </span>
  )
}

/** Full performance card for the detail panel. */
export function PerfCard({ perf, contactState }: { perf: PerfSignal; contactState?: PerfContactState }) {
  const stat = (label: string, value: string) => (
    <div>
      <div className="text-[11px] font-bold text-gray-900">{value}</div>
      <div className="text-[10px] font-medium text-gray-400">{label}</div>
    </div>
  )
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        <span className="text-[11px] font-bold uppercase tracking-wide text-gray-400">Performance (usee, read-only)</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${PERF_TONE[perf.chip]}`}>
          {CHIP_LABEL[perf.chip]}
        </span>
        <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
          {stat('GMV', fmtMoney(perf.gmv))}
          {stat('Orders', String(perf.orders))}
          {stat('Posting (videos)', String(perf.videos))}
          {stat('Live streams', String(perf.liveStreams))}
          {stat('Showcase products', String(perf.showcaseProducts))}
        </div>
      </div>
      <PerfSuggestion perf={perf} contactState={contactState} />
    </div>
  )
}

/** "AI proposes — humans approve": a subtle next-step hint from the live stage. */
function PerfSuggestion({ perf, contactState }: { perf: PerfSignal; contactState?: PerfContactState }) {
  const s = recommendNextStep(perf.chip, contactState ?? 'not_contacted')
  if (!s) return null
  return (
    <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-gray-50 px-2.5 py-2">
      <span className="rounded-full bg-[#1352BF] px-1.5 py-0.5 text-[10px] font-bold text-white">{s.badge}</span>
      <div className="min-w-0 text-xs text-gray-600">
        <span className="font-medium text-gray-700">{s.copy}</span>
        <span className="text-gray-400"> · {s.reason}</span>
      </div>
    </div>
  )
}
