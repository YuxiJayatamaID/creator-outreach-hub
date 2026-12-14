import type { OverviewInboxItem } from './useOverviewData'

type CatKey = 'needs_reply' | 'follow_up' | 'showcase' | 'samples' | 'paid'

const CATS: { key: CatKey; label: string; color: string }[] = [
  { key: 'needs_reply', label: 'Needs reply', color: 'bg-rose-400' },
  { key: 'follow_up', label: 'Follow-up', color: 'bg-amber-400' },
  { key: 'showcase', label: 'Showcase', color: 'bg-sky-400' },
  { key: 'samples', label: 'Samples', color: 'bg-[#1352BF]' },
  { key: 'paid', label: 'Paid', color: 'bg-emerald-400' },
]

/** Normalize the raw category to the set shown in the Inbox (Deal folds into Paid). */
function normalize(cat?: string): CatKey {
  if (cat === 'deal') return 'paid'
  return (cat === 'needs_reply' || cat === 'follow_up' || cat === 'showcase' || cat === 'samples' || cat === 'paid'
    ? cat
    : 'needs_reply') as CatKey
}

export function InboxSummary({ items }: { items: OverviewInboxItem[] }) {
  const total = items.length
  const review = items.filter((i) => i.needsReview).length
  const counts = new Map<CatKey, number>(CATS.map((c) => [c.key, 0]))
  for (const it of items) counts.set(normalize(it.category), (counts.get(normalize(it.category)) ?? 0) + 1)

  const pending = [...counts.entries()].reduce((s, [, n]) => s + n, 0)

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold tracking-tight text-gray-900">Inbox at a glance</h3>
        <span className="text-xs font-medium text-gray-500">
          {total} {total === 1 ? 'conversation' : 'conversations'}
        </span>
      </div>

      {total === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-gray-200 px-4 py-6 text-center">
          <p className="text-[13px] text-gray-500">No inbox messages yet.</p>
        </div>
      ) : (
        <>
          {/* Shared stacked bar */}
          <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
            {CATS.map((c) => {
              const n = counts.get(c.key) ?? 0
              if (n === 0) return null
              return <div key={c.key} className={`${c.color} h-full`} style={{ width: `${(n / pending) * 100}%` }} />
            })}
          </div>

          {/* Legend + counts */}
          <ul className="mt-3 space-y-2">
            {CATS.map((c) => {
              const n = counts.get(c.key) ?? 0
              return (
                <li key={c.key} className="flex items-center gap-2.5 text-[13px]">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${c.color}`} />
                  <span className="font-medium text-gray-600">{c.label}</span>
                  <span className="tabular ml-auto font-semibold text-gray-800">{n}</span>
                </li>
              )
            })}
          </ul>

          {review > 0 && (
            <div className="mt-3 flex items-center justify-between rounded-lg bg-[#EAF1FF] px-3 py-2 text-xs font-semibold text-[#0A2A6B]">
              <span>Awaiting AI decision</span>
              <span className="tabular">{review}</span>
            </div>
          )}
        </>
      )}
    </section>
  )
}
