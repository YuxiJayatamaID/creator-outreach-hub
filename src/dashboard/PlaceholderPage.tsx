import { LayoutDashboard } from 'lucide-react'

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="flex h-full min-h-[50vh] items-center justify-center">
      <div className="rounded-2xl border border-slate-100 bg-white/80 px-10 py-14 text-center shadow-card backdrop-blur">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
          <LayoutDashboard className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-bold text-slate-800">{title}</h2>
        <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
          This module is part of the Creator Outreach Hub roadmap and will be surfaced here.
        </p>
      </div>
    </div>
  )
}
