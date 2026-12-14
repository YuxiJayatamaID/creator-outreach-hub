import { CalendarDays, LogOut, Menu, Settings } from 'lucide-react'

export function Header({
  onLogout,
  onOpenAdmin,
  onOpenNav,
}: {
  onLogout?: () => void
  onOpenAdmin?: () => void
  onOpenNav?: () => void
}) {
  return (
    <header className="flex items-center justify-between gap-3 pb-2 pt-4">
      <div className="flex min-w-0 items-center gap-2.5">
        {onOpenNav && (
          <button
            onClick={onOpenNav}
            aria-label="Open navigation"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-gray-600 transition hover:bg-gray-200/60 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        {/* Below desktop the sidebar is hidden, so the bar carries the product name. */}
        <div className="min-w-0 lg:hidden">
          <p className="truncate text-[13px] font-medium text-gray-700">Creator Outreach Hub</p>
          <p className="truncate text-xs text-gray-400">TikTok Shop — US</p>
        </div>

        {/* From desktop up, the sidebar already carries the brand — show the reporting scope instead. */}
        <div className="hidden items-center gap-2.5 lg:flex">
          <span className="text-xs font-medium text-gray-400">Date range</span>
          <div className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[13px] font-medium text-gray-600">
            <CalendarDays className="h-4 w-4 text-gray-400" />
            All time
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {/* Compact range chip on tablet (desktop shows it on the left). */}
        <div className="mr-1 hidden items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[13px] font-medium text-gray-600 sm:flex lg:hidden">
          <CalendarDays className="h-4 w-4 text-gray-400" />
          All time
        </div>

        {/* Admin */}
        {onOpenAdmin && (
          <button
            onClick={onOpenAdmin}
            title="Admin / backend"
            aria-label="Admin / backend"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-200/60 hover:text-gray-800"
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        )}

        {/* Logout */}
        {onLogout && (
          <button
            onClick={onLogout}
            title="Log out"
            aria-label="Log out"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-200/60 hover:text-red-600"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        )}

        {/* Avatar */}
        <div
          className="ml-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#1352BF] text-sm font-semibold text-white"
          title="Alex"
        >
          H
        </div>
      </div>
    </header>
  )
}
