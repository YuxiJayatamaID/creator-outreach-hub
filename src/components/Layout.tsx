import type { ReactNode } from 'react'

export type PageKey = 'overview' | 'creators' | 'campaigns' | 'settings'

const NAV: { key: PageKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'creators', label: 'Creators' },
  { key: 'campaigns', label: 'Campaigns' },
  { key: 'settings', label: 'Settings' },
]

export function Layout(props: { active: PageKey; onNavigate: (key: PageKey) => void; children: ReactNode }) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">◆</span> Outreach Hub
        </div>
        <nav className="nav">
          {NAV.map((item) => (
            <button
              key={item.key}
              className={`nav-item ${props.active === item.key ? 'active' : ''}`}
              onClick={() => props.onNavigate(item.key)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot muted">TikTok Shop · US</div>
      </aside>
      <main className="content">{props.children}</main>
    </div>
  )
}
