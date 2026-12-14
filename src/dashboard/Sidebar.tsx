import { useState } from 'react'
import { FileText, LayoutDashboard, Mail, Megaphone, X } from 'lucide-react'

export type PageKey = 'overview' | 'inbox' | 'campaigns' | 'emailtemplate' | 'admin' | 'workspace'

const NAV: { key: PageKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'workspace', label: 'Inbox', icon: Mail },
  { key: 'campaigns', label: 'Campaign', icon: Megaphone },
  { key: 'emailtemplate', label: 'Email Template', icon: FileText },
]

const EASE = 'ease-[cubic-bezier(.22,1,.36,1)]'

export function Sidebar({
  active,
  onNavigate,
  onClose,
}: {
  active: PageKey
  onNavigate: (k: PageKey) => void
  onClose?: () => void
}) {
  // On desktop (no onClose) the sidebar collapses to an icon rail and expands
  // on hover. In the mobile drawer (onClose set) it always stays full width.
  const expandable = !onClose
  const [hovered, setHovered] = useState(false)
  const expanded = !expandable || hovered
  const width = expandable ? (expanded ? 'w-64' : 'w-[76px]') : 'w-full'

  return (
    <aside
      className={`flex h-full ${width} shrink-0 flex-col border-r border-gray-200 bg-white transition-[width] duration-300 ${EASE} overflow-hidden`}
      onMouseEnter={expandable ? () => setHovered(true) : undefined}
      onMouseLeave={expandable ? () => setHovered(false) : undefined}
    >
      {/* Brand */}
      <div className={`flex items-center px-3 pb-6 pt-7 ${expanded ? 'gap-3' : 'justify-center'}`}>
        <img src="/favicon.svg" alt="" aria-hidden="true" className="h-9 w-9 shrink-0 rounded-xl object-contain" />
        {expanded && (
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold tracking-tight text-gray-900">Creator Outreach Hub</p>
            <p className="truncate text-xs font-medium text-gray-500">by Alex</p>
          </div>
        )}
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close navigation"
            className="ml-auto rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex flex-1 flex-col gap-1 px-3">
        {NAV.map((item) => {
          const Icon = item.icon
          const isActive = active === item.key
          return (
            <button
              key={item.key}
              onClick={() => onNavigate(item.key)}
              title={item.label}
              aria-label={item.label}
              className={`flex items-center rounded-lg transition-colors ${
                expanded ? 'gap-3 px-3 py-2.5' : 'justify-center py-2.5'
              } text-sm font-medium ${
                isActive ? 'bg-gray-100 text-gray-900' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-800'
              }`}
            >
              <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-gray-700' : 'text-gray-400'}`} />
              <span
                className={`truncate transition-all duration-200 ${EASE} ${
                  expanded ? 'max-w-[160px] opacity-100' : 'max-w-0 opacity-0'
                }`}
              >
                {item.label}
              </span>
            </button>
          )
        })}
      </nav>

      {/* Workspace scope */}
      <div className={`mt-4 border-t border-gray-100 px-5 py-4 ${expanded ? '' : 'px-3 text-center'}`}>
        <p className="text-[11px] font-medium text-gray-400">
          {expanded ? 'Workspace' : 'WS'}
        </p>
        {expanded && <p className="mt-0.5 truncate text-[13px] font-medium text-gray-700">TikTok Shop — US</p>}
      </div>
    </aside>
  )
}
