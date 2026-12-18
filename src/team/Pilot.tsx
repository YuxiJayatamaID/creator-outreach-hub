import { useState, useEffect } from 'react'
import { useCompanyAuth, type CompanyAuthState } from '../hooks/useCompanyAuth'
import { listOutlookMessages, type OutlookMessage } from '../services/outlookGraph'
import { Hub } from './Hub'
import { threadsFromMail } from './mail'
import { empty, setup, type Workspace } from './model'
import { latest, type Thread } from './queue'
import { currentText } from './workflow'

export type PilotAccess = {
  hasMore: () => boolean
  older: () => Promise<Thread[]>
  providers: Record<string, string[]>
  save: (next: Workspace) => Promise<void>
  generate: (t: Thread, w: Workspace) => Promise<string>
  classify: (t: Thread, w: Workspace) => Promise<string[]>
  logout: () => void
}
type Session = Extract<CompanyAuthState, { status: 'signed-in' }>
type Profile = Pick<Workspace, 'config' | 'versions' | 'campaigns' | 'onboarded'>
async function api(path: string, session: Session, value?: unknown, signal?: AbortSignal) {
  const response = await fetch('/api/' + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
    ...(value
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-csrf-token': session.csrfToken },
          body: JSON.stringify(value),
        }
      : {}),
  })
  if (!response.ok) throw Error('Pilot request failed')
  return response.json()
}
export function Pilot() {
  const { state, signOut } = useCompanyAuth()
  if (
    state.status === 'signed-in' &&
    state.graphConnected &&
    !state.graphSendEnabled &&
    state.companyReaderConfigured &&
    state.user.email
  )
    return <Reader key={state.user.id} session={state} logout={signOut} />
  return (
    <div className="auth">
      <h1>Creator Outreach Hub</h1>
      {state.status === 'loading' ? (
        'Checking access…'
      ) : state.status === 'signed-out' ? (
        <a className="soft" href="/api/auth/microsoft">
          Sign in with Microsoft
        </a>
      ) : (
        <p>Read-only pilot unavailable. Check Entra, your assigned mailbox and the sending lock.</p>
      )}
    </div>
  )
}
function Reader({ session, logout }: { session: Session; logout: () => void }) {
  const [data, set] = useState<{ initial: Workspace; access: PilotAccess }>()
  const [error, fail] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    const { signal } = abort
    async function read() {
      const health = await api('health', session, undefined, signal)
      if (health.readOnly !== true || health.outlookSendEnabled !== false || !health.outlookGraphConfigured)
        throw Error()
      const profile = await api('team/profile', session, undefined, signal)
      const stored: Partial<Profile> = profile.settings || {}
      const since = Date.now() - setup(stored.config || {}).history * 86400000
      const messages: OutlookMessage[] = []
      const pages = new Map<string, string | undefined>([
        ['inbox', undefined],
        ['sentitems', undefined],
      ])
      async function older() {
        const batch = await Promise.all(
          [...pages].map(async ([folder, cursor]) => ({
            folder,
            page: await listOutlookMessages(folder, '', cursor, signal),
          })),
        )
        for (const { folder, page } of batch) {
          const recent = page.messages.filter((m) => Date.parse(m.at) >= since)
          messages.push(...recent)
          if (page.nextCursor && recent.length === page.messages.length) pages.set(folder, page.nextCursor)
          else pages.delete(folder)
        }
        return threadsFromMail(messages, session.user.email!)
      }
      let revision = profile.revision
      const access: PilotAccess = {
        older,
        hasMore: () => !!pages.size,
        providers: profile.providers || {},
        logout,
        async save({ config, versions, campaigns, onboarded }) {
          revision = (
            await api('team/profile', session, {
              revision,
              settings: { config, versions, campaigns, onboarded },
            })
          ).revision
        },
        async classify(t, w) {
          const s = setup(w.config)
          const campaign = w.campaigns.find((c) => c.name === t.campaign)
          if (!campaign || !latest(t).inbound) throw Error()
          const result = await api('team/suggest', session, {
            classify: true,
            provider: s.provider,
            model: s.model,
            labels: s.rules.filter((x) => x.enabled).map((x) => x.label),
            message: currentText(latest(t).text).slice(0, 3000),
            campaign: { name: campaign.name, product: campaign.product },
            tone: '',
            length: '',
            instructions: '',
          })
          if (!Array.isArray(result.labels)) throw Error()
          return [...new Set<string>(result.labels)]
        },
        async generate(t, w) {
          const s = setup(w.config)
          const campaign = w.campaigns.find((c) => c.name === t.campaign)
          if (!campaign || !latest(t).inbound) throw Error()
          const result = await api('team/suggest', session, {
            provider: s.provider,
            model: s.model,
            message: currentText(latest(t).text).slice(0, 3000),
            campaign,
            instructions: s.instructions,
            tone: s.tone,
            length: s.length,
          })
          if (!result.draft?.trim()) throw Error()
          return result.draft
        },
      }
      set({
        initial: {
          ...empty(),
          config: stored.config || { name: session.user.name },
          versions: stored.versions || [],
          onboarded: !!stored.onboarded,
          campaigns: stored.campaigns || [],
          threads: await older(),
        },
        access,
      })
    }
    read().catch(() => {
      if (!signal.aborted) {
        set(undefined)
        fail(true)
      }
    })
    return () => abort.abort()
  }, [session, logout])
  return data ? (
    <Hub {...data} />
  ) : (
    <div className="auth">
      {error
        ? 'Pilot is locked or unavailable. Verify the isolated database and mailbox permissions.'
        : 'Loading your conversations…'}
      <button onClick={logout}>Sign out</button>
    </div>
  )
}
