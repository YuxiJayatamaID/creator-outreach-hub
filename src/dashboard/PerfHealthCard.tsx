import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { fetchPerfRows, startPerfPolling, subscribePerf, type PerfSignal } from '../lib/eventTrack'
import { getUseeLastSyncedAt } from '../lib/useeBridge'

const fmtMoney = (n: number) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 })

interface PerfOverview {
  activeKol: number
  gmvCreators: number
  gmvThis: number
  gmvPrev: number
  videosThis: number
  videosPrev: number
  funnel: { chip: string; count: number }[]
  top: PerfSignal[]
}

function compute(rows: PerfSignal[]): PerfOverview {
  let gmvThis = 0
  let gmvPrev = 0
  let videosThis = 0
  let videosPrev = 0
  const funnelCounts = new Map<string, number>()
  for (const s of rows) {
    gmvThis += s.gmv
    gmvPrev += s.prevGmv || 0
    videosThis += s.videos
    videosPrev += s.prevVideos || 0
    funnelCounts.set(s.chip, (funnelCounts.get(s.chip) || 0) + 1)
  }
  const order = ['not_started', 'showcase', 'posting', 'gmv']
  const funnel = order
    .filter((chip) => (funnelCounts.get(chip) || 0) > 0)
    .map((chip) => ({ chip, count: funnelCounts.get(chip) || 0 }))
  const top = [...rows].sort((a, b) => b.gmv - a.gmv).slice(0, 5)
  return {
    activeKol: rows.length,
    gmvCreators: rows.filter((r) => r.gmv > 0).length,
    gmvThis,
    gmvPrev,
    videosThis,
    videosPrev,
    funnel,
    top,
  }
}

/** Month-over-month delta — plain text, colour says good/bad, window named in words. */
function MomDelta({ now, prev }: { now: number; prev: number }) {
  if (prev <= 0) {
    return now > 0 ? <span className="text-sm text-gray-400">new this month</span> : null
  }
  const diff = now - prev
  const pct = Math.round((diff / prev) * 100)
  const down = diff < 0
  return (
    <span className="text-sm">
      <span className={down ? 'text-red-600' : 'text-emerald-700'}>
        {down ? '▼' : '▲'} {Math.abs(pct)}%
      </span>
      <span className="text-gray-400"> vs last mo</span>
    </span>
  )
}

// One-hue funnel ramp (brand blue family) — data in the product's hue, not a rainbow.
const FUNNEL_BAR: Record<string, string> = {
  not_started: 'bg-gray-200',
  showcase: 'bg-blue-200',
  posting: 'bg-blue-400',
  gmv: 'bg-[#1352BF]',
}

const FUNNEL_LABEL: Record<string, string> = {
  not_started: 'Not started',
  showcase: 'Showcase',
  posting: 'Posting',
  gmv: 'GMV',
}

function Kpi({ label, value, pill, money }: { label: string; value: string; pill?: React.ReactNode; money?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-sm text-gray-500">{label}</div>
      <div
        className={`mt-1.5 text-2xl font-semibold leading-none tracking-tight tabular-nums ${
          money ? 'text-[#1352BF]' : 'text-gray-900'
        }`}
      >
        {value}
      </div>
      {pill ? <div className="mt-2">{pill}</div> : null}
    </div>
  )
}

/**
 * Creator performance. Reads LIVE USEE data (the same poll+subscribe path the
 * Performance page uses), seeded instantly from the bundled snapshot so the UI
 * never waits on the slow live edge call. When `flat` is set the outer box
 * chrome is omitted so it can sit inside a shared panel.
 */
export function PerfHealthCard({ flat }: { flat?: boolean }) {
  const [data, setData] = useState<PerfOverview | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    // Idempotent: only one timer runs across all consumers.
    startPerfPolling()
    const apply = () => {
      void fetchPerfRows().then((rows) => {
        if (!active) return
        setData(compute(rows))
        setLastSyncedAt(getUseeLastSyncedAt())
      })
    }
    apply()
    const unsub = subscribePerf(apply)
    return () => {
      active = false
      unsub()
    }
  }, [])

  const shell = flat ? 'px-6 py-5' : 'rounded-2xl bg-white p-6 ring-1 ring-gray-200/80'

  if (!data) {
    return (
      <div className={shell}>
        <div className="text-sm text-gray-400">Loading creator performance…</div>
      </div>
    )
  }

  const funnelTotal = data.funnel.reduce((sum, f) => sum + f.count, 0) || 1

  return (
    <div className={shell}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Creator performance</h2>
          <p className="mt-0.5 text-sm text-gray-400">
            USEE · this month vs last
            {lastSyncedAt ? (
              <span className="text-emerald-600">
                {' '}· synced{' '}
                {new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            ) : (
              <span> · syncing…</span>
            )}
          </p>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold leading-none tracking-tight text-gray-900 tabular-nums">
            {data.activeKol}
          </span>
          <span className="text-sm text-gray-500">Active KOLs</span>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
        <Kpi label="GMV-creators" value={String(data.gmvCreators)} pill={<span className="text-sm text-gray-400">this month</span>} />
        <Kpi label="GMV" value={fmtMoney(data.gmvThis)} money pill={<MomDelta now={data.gmvThis} prev={data.gmvPrev} />} />
        <Kpi label="Videos" value={String(data.videosThis)} pill={<MomDelta now={data.videosThis} prev={data.videosPrev} />} />
        <Kpi label="Last month GMV" value={fmtMoney(data.gmvPrev)} pill={<span className="text-sm text-gray-400">reference point</span>} />
      </div>

      <button
        type="button"
        onClick={() => setShowDetails((v) => !v)}
        aria-expanded={showDetails}
        className="mt-5 flex w-full items-center justify-between gap-2 border-t border-gray-100 pt-4 text-left"
      >
        <span className="text-sm text-gray-500">
          Funnel & top creators
          {data.funnel.length > 0 && (
            <span className="ml-2 text-gray-400">
              · {data.funnel.map((f) => `${f.count} ${FUNNEL_LABEL[f.chip]}`).join(' · ')}
            </span>
          )}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${showDetails ? 'rotate-180' : ''}`} />
      </button>

      {showDetails && (
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div>
            <div className="text-sm text-gray-500">Growth funnel</div>
            <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
              {data.funnel.map((f) => (
                <div
                  key={f.chip}
                  className={FUNNEL_BAR[f.chip]}
                  style={{ width: `${(f.count / funnelTotal) * 100}%` }}
                />
              ))}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
              {data.funnel.map((f) => (
                <span key={f.chip} className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                  <span className={`h-2 w-2 rounded-full ${FUNNEL_BAR[f.chip]}`} />
                  <span className="font-medium text-gray-700">{f.count}</span>
                  {FUNNEL_LABEL[f.chip]}
                </span>
              ))}
            </div>
          </div>

          {data.top.length > 0 && (
            <div>
              <div className="text-sm text-gray-500">Top GMV creators</div>
              <div className="mt-3 divide-y divide-gray-50">
                {data.top.map((s) => (
                  <div key={s.handle} className="flex items-center justify-between py-1.5 text-sm">
                    <span className="truncate font-medium text-gray-700">@{s.handle}</span>
                    <span className="shrink-0 text-gray-400">
                      <span className="font-semibold text-gray-900">{fmtMoney(s.gmv)}</span>
                      {s.prevGmv ? <span className="ml-1.5 text-xs">· {fmtMoney(s.prevGmv)} last</span> : null}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
