import type { Metric } from './data'

const DELTA_TONE: Record<string, string> = {
  up: 'text-emerald-700',
  down: 'text-red-600',
  flat: 'text-gray-400',
}

/**
 * Key metrics strip. `flat` renders as a single borderless strip (no per-tile
 * boxes) so it can sit inside a shared "at a glance" panel; the first two tiles
 * are treated as primary (larger numerals) and the rest secondary.
 */
export function MetricsRow({ metrics, loading, flat }: { metrics: Metric[]; loading?: boolean; flat?: boolean }) {
  if (flat) {
    return (
      <section
        aria-label="Key metrics"
        className="grid grid-cols-1 divide-y divide-gray-100 sm:grid-cols-2 sm:divide-x xl:grid-cols-4"
      >
        {metrics.map((m, i) => {
          const primary = i < 2
          return (
            <div key={m.label} className="min-w-0 px-5 py-4">
              <p className="truncate text-[11px] font-medium uppercase tracking-wide text-gray-400">{m.label}</p>
              <p
                className={`tabular mt-1 truncate font-semibold leading-none tracking-tight text-gray-900 ${
                  primary ? 'text-[24px]' : 'text-lg'
                }`}
              >
                {loading ? <span className="inline-block h-7 w-12 rounded bg-gray-100" /> : m.value}
              </p>
              {m.note && (
                <p className="mt-1.5 truncate text-xs text-gray-400" title={m.note}>
                  {m.note}
                </p>
              )}
              {m.delta && <span className={`mt-2 inline-block text-xs font-medium ${DELTA_TONE[m.deltaTone]}`}>{m.delta}</span>}
            </div>
          )
        })}
      </section>
    )
  }

  return (
    <section
      aria-label="Key metrics"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-gray-200 bg-gray-100 lg:grid-cols-4"
    >
      {metrics.map((m) => (
        <div key={m.label} className="min-w-0 bg-white px-4 py-4 sm:px-6 sm:py-5">
          <p className="truncate text-sm font-medium text-gray-500">{m.label}</p>
          <p className="tabular mt-1.5 truncate text-[26px] font-semibold leading-none tracking-tight text-gray-900">
            {loading ? <span className="inline-block h-7 w-12 rounded bg-gray-100" /> : m.value}
          </p>
          {m.note && (
            <p className="mt-1.5 truncate text-[11px] font-medium text-gray-400" title={m.note}>
              {m.note}
            </p>
          )}
          <div className="mt-2 flex items-center gap-2">
            {m.delta ? (
              <span className={`text-xs font-medium ${DELTA_TONE[m.deltaTone]}`}>{m.delta}</span>
            ) : null}
            <span className="text-xs text-gray-400">all time</span>
          </div>
        </div>
      ))}
    </section>
  )
}
