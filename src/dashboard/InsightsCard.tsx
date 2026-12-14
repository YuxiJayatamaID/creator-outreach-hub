import { Fragment } from 'react'
import { ChevronDown } from 'lucide-react'
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts'
import { DAYS, HOURS } from './data'
import type { OverviewInsights } from './useOverviewData'

function formatHour(h: number) {
  if (h === 12) return '12 PM'
  if (h > 12) return `${h - 12} PM`
  return `${h} AM`
}

function cellStyle(v: number) {
  const alpha = v === 0 ? 0.05 : 0.1 + (v / 100) * 0.8
  return { backgroundColor: `rgba(14, 156, 124, ${alpha.toFixed(3)})` }
}

function OutreachStrip({ stats }: { stats: OverviewInsights['outreachStats'] }) {
  if (stats.length === 0) return null
  return (
    <div className="grid grid-cols-2 divide-gray-100 overflow-hidden rounded-lg border border-gray-200 sm:grid-cols-4 sm:divide-x">
      {stats.map((s) => (
        <div key={s.label} className="min-w-0 px-4 py-3.5">
          <p className="truncate text-xs font-medium text-gray-500">{s.label}</p>
          <p className="tabular mt-1 text-xl font-semibold tracking-tight text-gray-900">{s.value}</p>
        </div>
      ))}
    </div>
  )
}

function BestTimeBlock({ heatmap }: { heatmap: number[][] | null }) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold tracking-tight text-gray-900">Best time to reach</h3>
        <button className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-50">
          Asia/Jakarta
          <ChevronDown className="h-3 w-3 text-gray-400" />
        </button>
      </div>

      <p className="mt-0.5 text-xs text-gray-500">Best day and hour to message creators, by reply rate.</p>

      {heatmap === null ? (
        <div className="mt-3 rounded-lg border border-dashed border-gray-200 px-4 py-6">
          <p className="text-[13px] text-gray-500">
            Not enough sent mail yet. This map fills in once outbound emails start getting replies.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto">
            <div className="grid min-w-[300px] grid-cols-[auto_repeat(15,1fr)] gap-1">
              <div />
              {HOURS.map((h, i) => (
                <div key={h} className="min-w-6 text-center text-[11px] font-medium text-gray-400">
                  {i % 4 === 0 || i === HOURS.length - 1 ? formatHour(h) : ''}
                </div>
              ))}
              {DAYS.map((day) => (
                <div key={`d-${day}`} className="flex min-w-10 items-center pr-2 text-[11px] font-medium text-gray-500">
                  {day}
                </div>
              ))}
              {heatmap.map((row, r) => (
                <Fragment key={r}>
                  {row.map((v, c) => (
                    <div
                      key={`${r}-${c}`}
                      style={cellStyle(v)}
                      className="h-5 rounded-[3px]"
                      title={`${DAYS[r]} at ${formatHour(HOURS[c])} · ${v}%`}
                    />
                  ))}
                </Fragment>
              ))}
            </div>
          </div>

          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-gray-500">
            Lower
            <span className="h-2.5 w-8 rounded-[2px]" style={{ background: 'rgba(14, 156, 124, 0.15)' }} />
            <span className="h-2.5 w-8 rounded-[2px]" style={{ background: 'rgba(14, 156, 124, 0.9)' }} />
            Higher
          </div>
        </>
      )}
    </div>
  )
}

function RightColumn({
  subjects,
  donut,
  totalCollabs,
}: {
  subjects: OverviewInsights['subjectHighlights']
  donut: OverviewInsights['donut']
  totalCollabs: number
}) {
  return (
    <div className="flex min-h-0 flex-col gap-5">
      {subjects.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold tracking-tight text-gray-900">Top subjects</h3>
          <ul className="mt-2.5 space-y-2.5">
            {subjects.map((h, i) => (
              <li key={h.title} className="flex items-start gap-2.5">
                <span className="tabular mt-0.5 w-4 shrink-0 text-xs font-medium text-gray-400">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium leading-snug text-gray-800">{h.subject}</p>
                  <p className="text-xs text-gray-500">{h.title}</p>
                </div>
                <span className="tabular shrink-0 text-sm font-semibold text-[#1352BF]">{h.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {totalCollabs > 0 && (
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-gray-900">Collaboration</h3>
            <span className="text-xs font-medium text-gray-500">
              {totalCollabs} {totalCollabs === 1 ? 'collab' : 'collabs'}
            </span>
          </div>

          <div className="mt-2.5 flex items-center gap-4">
            <div className="relative h-24 w-24 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donut}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={26}
                    outerRadius={40}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {donut.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value, _name, item) => [`${item?.payload?.count ?? 0} · ${value}%`, '']}
                    contentStyle={{ borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12, fontWeight: 500 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <ul className="w-full space-y-2">
              {donut.map((d) => (
                <li key={d.name} className="flex items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: d.color }} />
                  <span className="truncate text-xs font-medium text-gray-600">{d.name}</span>
                  <span className="tabular ml-auto text-[13px] font-semibold text-gray-800">{d.value}%</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}

function BestTimeInsight({ topWindows }: { topWindows: OverviewInsights['topWindows'] }) {
  const top = topWindows[0]
  if (!top) return null
  return (
    <div className="rounded-lg bg-gray-50 p-4">
      <p className="text-xs font-medium text-gray-500">Best time insight</p>
      <p className="mt-1 text-[13px] leading-relaxed text-gray-700">
        Your strongest window is <span className="font-semibold text-gray-900">{top.window}</span> with a{' '}
        <span className="font-semibold text-gray-900">{top.rate}</span> reply rate. Run your outreach then for the most responses.
      </p>
    </div>
  )
}

function TopPicks({ topBrand, topProduct }: Pick<OverviewInsights, 'topBrand' | 'topProduct'>) {
  if (!topBrand && !topProduct) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-gray-200 px-4 py-2.5">
      {topBrand && (
        <>
          <span className="text-xs font-medium text-gray-500">Top brand</span>
          <strong className="text-[13px] font-semibold text-gray-800">{topBrand}</strong>
        </>
      )}
      {topBrand && topProduct && <span className="hidden h-4 w-px bg-gray-200 sm:inline-block" />}
      {topProduct && (
        <>
          <span className="text-xs font-medium text-gray-500">Top product</span>
          <strong className="min-w-0 flex-1 truncate text-[13px] font-semibold text-gray-800">{topProduct}</strong>
        </>
      )}
    </div>
  )
}

export function InsightsCard({ insights }: { insights: OverviewInsights }) {
  const hasAnything =
    insights.outreachStats.length > 0 ||
    insights.subjectHighlights.length > 0 ||
    insights.heatmap !== null ||
    insights.totalCollabs > 0

  const hasLeft = insights.outreachStats.length > 0 || insights.heatmap !== null
  const hasRight = insights.subjectHighlights.length > 0 || insights.totalCollabs > 0

  return (
    <section className="flex min-h-0 flex-col rounded-xl border border-gray-200 bg-white p-5">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-gray-900">Insight</h2>
        <p className="mt-0.5 text-xs text-gray-500">Outreach performance, best send times, collaborations.</p>
      </div>

      <div className="mt-4">
        <TopPicks topBrand={insights.topBrand} topProduct={insights.topProduct} />
      </div>

      {!hasAnything ? (
        <div className="mt-4 flex flex-1 items-center justify-center rounded-lg border border-dashed border-gray-200 px-4 py-10 text-center">
          <p className="max-w-xs text-[13px] leading-relaxed text-gray-500">
            Insights fill in as real outreach flows through. Nothing is estimated or simulated.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4">
            <OutreachStrip stats={insights.outreachStats} />
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-5">
            {hasLeft && (
              <div className={hasRight ? 'lg:col-span-3' : 'lg:col-span-5'}>
                <BestTimeBlock heatmap={insights.heatmap} />
              </div>
            )}
            {hasRight && (
              <div className={hasLeft ? 'lg:col-span-2' : 'lg:col-span-5'}>
                <RightColumn
                  subjects={insights.subjectHighlights}
                  donut={insights.donut}
                  totalCollabs={insights.totalCollabs}
                />
              </div>
            )}
          </div>

          <div
            className={`mt-5 grid grid-cols-1 gap-3 ${insights.topWindows.length > 0 ? 'sm:grid-cols-2' : ''}`}
          >
            <BestTimeInsight topWindows={insights.topWindows} />
          </div>
        </>
      )}
    </section>
  )
}
