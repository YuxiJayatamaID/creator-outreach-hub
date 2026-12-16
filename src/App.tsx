import { Heart } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { Shell } from './dashboard/Shell'
import type { PageKey } from './dashboard/Sidebar'
import { useRoute } from './lib/route'
import { LoginGate } from './components/auth/LoginGate'
import { Splash } from './components/auth/Splash'
import { ConnectionError } from './components/auth/ConnectionError'
import { useSupabaseAuth } from './hooks/useSupabaseAuth'
import { getOutreachService, setOutreachService } from './services/outreach.service'
import { SupabaseRepository } from './services/repositories/SupabaseRepository'
import { MockRepository } from './services/repositories/MockRepository'
import { getSupabaseClient } from './lib/supabase'
import { useCompanyAuth } from './hooks/useCompanyAuth'
import { CompanyWelcome, MicrosoftLoginGate } from './components/auth/MicrosoftLoginGate'

// Page-level code-splitting: each dashboard page is its own chunk, so only the
// active page's JS is downloaded and parsed. This keeps initial load light.
const OverviewPage = lazy(() => import('./dashboard/OverviewPage').then((m) => ({ default: m.OverviewPage })))
const InboxThreeCol = lazy(() => import('./dashboard/InboxThreeCol').then((m) => ({ default: m.InboxThreeCol })))
const CampaignPage = lazy(() => import('./dashboard/CampaignPage').then((m) => ({ default: m.CampaignPage })))
const AdminPage = lazy(() => import('./dashboard/AdminPage').then((m) => ({ default: m.AdminPage })))
const EmailTemplatePage = lazy(() => import('./dashboard/emailtemplate/EmailTemplatePage').then((m) => ({ default: m.EmailTemplatePage })))
const CompanyInbox = lazy(() => import('./dashboard/CompanyInbox').then(m => ({ default: m.CompanyInbox })))
const OutlookInbox = lazy(() => import('./dashboard/OutlookInbox').then(m => ({ default: m.OutlookInbox })))

const PAGE_FALLBACK = <div className="flex flex-1 items-center justify-center p-10 text-sm text-gray-400">Loading…</div>

const SUPABASE_CONFIGURED = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY,
)

function DashboardRouter({ active, onNavigate }: { active: PageKey; onNavigate: (k: PageKey) => void }) {
  let page: ReactNode
  switch (active) {
    case 'overview':
      page = <OverviewPage onNavigate={(k) => onNavigate(k as PageKey)} />
      break
    case 'inbox':
    case 'workspace':
      page = <InboxThreeCol />
      break
    case 'campaigns':
      page = <CampaignPage />
      break
    case 'emailtemplate':
      page = <EmailTemplatePage />
      break
    case 'admin':
      page = <AdminPage />
      break
    default:
      page = <CampaignPage />
  }
  return <Suspense fallback={PAGE_FALLBACK}>{page}</Suspense>
}

/**
 * Supabase-backed app. This is the pre-existing auth flow unchanged: without
 * a session you get the LoginGate; after auth the service is swapped to
 * SupabaseRepository synchronously before children mount.
 */
function SupabaseApp() {
  const { active, navigate } = useRoute()
  const { state, signIn, signOut } = useSupabaseAuth()

  if (state.status === 'loading') {
    return <Splash />
  }
  if (state.status === 'error') {
    return <ConnectionError message={state.message} />
  }
  if (state.status === 'unauthenticated') {
    return <LoginGate signIn={signIn} />
  }

  if (!(getOutreachService() instanceof SupabaseRepository)) {
    setOutreachService(new SupabaseRepository(getSupabaseClient()))
  }

  return (
    <Shell active={active} onNavigate={navigate} onLogout={signOut}>
      <DashboardRouter active={active} onNavigate={navigate} />
    </Shell>
  )
}

/** Local development app — no Supabase required. Uses the mock repository. */
function LocalDemoApp() {
  const { active, navigate } = useRoute()

  if (!(getOutreachService() instanceof MockRepository)) {
    setOutreachService(new MockRepository())
  }

  return (
    <Shell active={active} onNavigate={navigate}>
      <div className="flex min-h-0 flex-1 flex-col gap-5 pb-2">
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] font-medium text-amber-800">
          Local development mode. Data is stored in this browser only (MockRepository). Not production.
        </div>
        <DashboardRouter active={active} onNavigate={navigate} />
      </div>
    </Shell>
  )
}

/** Entry screen when Supabase env vars are missing. */
function LocalEntry() {
  const enter = () => {
    try {
      localStorage.setItem('coh.localMode', '1')
    } catch {
      // storage unavailable
    }
    window.location.reload()
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f7f8] p-4">
      <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-8 text-center">
        <h1 className="text-xl font-semibold text-gray-900">Creator Hub</h1>
        <p className="mt-1 flex items-center justify-center gap-1 text-sm font-medium text-gray-500">
          for TikTok Shop · built with <Heart className="h-3.5 w-3.5 fill-current" /> by Alex
        </p>
        <p className="mt-3 text-[13px] leading-relaxed text-gray-500">
          Supabase isn't configured (missing VITE_SUPABASE_URL). You can open the app in local development mode using the
          mock repository — no real data is used, and test data is clearly labeled.
        </p>
        <button
          onClick={enter}
          className="mt-6 w-full rounded-lg bg-[#1352BF] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#0F4299]"
        >
          Enter local development mode
        </button>
      </div>
    </div>
  )
}

function LegacyApp() {
  if (!SUPABASE_CONFIGURED) {
    let localMode = false
    try {
      localMode = localStorage.getItem('coh.localMode') === '1'
    } catch {
      localMode = false
    }
    return localMode ? <LocalDemoApp /> : <LocalEntry />
  }
  return <SupabaseApp />
}

export default function App() {
  const { state, signOut } = useCompanyAuth()
  if (state.status === 'loading') return <Splash />
  if (state.status === 'error') return <ConnectionError message={state.message} />
  if (state.status === 'signed-out') return <MicrosoftLoginGate />
  if (state.status === 'signed-in' && state.graphConfigured) return <Suspense fallback={<Splash />}><OutlookInbox key={state.user.id} state={state} signOut={signOut} /></Suspense>
  if (state.status === 'signed-in') return state.companyReaderConfigured
    ? <Suspense fallback={<Splash />}><CompanyInbox key={state.user.id} state={state} signOut={signOut} /></Suspense>
    : <CompanyWelcome state={state} signOut={signOut} />
  return <LegacyApp />
}
