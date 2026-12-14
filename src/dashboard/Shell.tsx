import { useState, type ReactNode } from 'react'
import { Sidebar, type PageKey } from './Sidebar'
import { Header } from './Header'

export function Shell({
  active,
  onNavigate,
  onLogout,
  children,
}: {
  active: PageKey
  onNavigate: (k: PageKey) => void
  onLogout?: () => void
  children: ReactNode
}) {
  const [navOpen, setNavOpen] = useState(false)

  // Inbox & workspace are full-bleed work surfaces: no horizontal gutters so
  // the 3-column layout reaches the screen edges (also saves width in
  // split-screen mode). Other pages keep their content padding.
  const fullBleed = active === 'inbox' || active === 'workspace'

  return (
    <div className="app-canvas flex h-screen w-full overflow-hidden text-gray-900">
      {/* Sidebar — static from desktop up (width managed by Sidebar for collapse) */}
      <div className="hidden shrink-0 lg:flex">
        <Sidebar active={active} onNavigate={onNavigate} />
      </div>

      {/* Sidebar — full-height sheet below desktop */}
      {navOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-gray-900/40"
            onClick={() => setNavOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl">
            <Sidebar
              active={active}
              onNavigate={(k) => {
                onNavigate(k)
                setNavOpen(false)
              }}
              onClose={() => setNavOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className={fullBleed ? 'px-3 pt-2' : 'px-5 pt-4 sm:px-6 lg:px-10 lg:pt-5'}>
          <Header
            onLogout={onLogout}
            onOpenAdmin={() => onNavigate('admin')}
            onOpenNav={() => setNavOpen(true)}
          />
        </div>
        <main
          className={
            fullBleed
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'flex flex-1 flex-col overflow-y-auto px-5 pb-5 sm:px-6 lg:px-10 lg:pb-6'
          }
        >
          {children}
        </main>
      </div>
    </div>
  )
}
