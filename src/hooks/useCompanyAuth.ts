import { useCallback, useEffect, useState } from 'react'

export type CompanyAuthState =
  | { status: 'loading' }
  | { status: 'disabled' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: { id: string; name: string; email?: string | null }; csrfToken: string; companyReaderConfigured: boolean; graphConfigured?: boolean; graphConnected?: boolean; graphSendEnabled?: boolean }
  | { status: 'error'; message: string }

export async function loadCompanyAuth(signal?: AbortSignal): Promise<CompanyAuthState> {
  const configResponse = await fetch('/api/auth/config', { credentials: 'same-origin', cache: 'no-store', signal })
  // The frontend-only development server has no Rust auth routes.
  if (import.meta.env.DEV && configResponse.status === 404) return { status: 'disabled' }
  if (!configResponse.ok) throw new Error('Status login perusahaan belum bisa diperiksa. Coba muat ulang.')
  const config: unknown = await configResponse.json()
  if (!config || typeof config !== 'object' || !('configured' in config) || typeof config.configured !== 'boolean') {
    throw new Error('Status login perusahaan tidak valid. Coba muat ulang.')
  }
  if (!config.configured) return { status: 'disabled' }
  const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store', signal })
  if (response.status === 401) return { status: 'signed-out' }
  if (!response.ok) throw new Error('Sesi Microsoft belum bisa diperiksa. Coba muat ulang.')
  const data = await response.json()
  if (typeof data?.user?.id !== 'string' || typeof data?.user?.name !== 'string' || typeof data?.csrfToken !== 'string') {
    throw new Error('Sesi Microsoft tidak valid. Silakan masuk kembali.')
  }
  return { status: 'signed-in', user: data.user, csrfToken: data.csrfToken, companyReaderConfigured: data.companyReaderConfigured === true, ...(data.graphConfigured === true ? { graphConfigured: true, graphConnected: data.graphConnected === true, graphSendEnabled: data.graphSendEnabled === true } : {}) }
}

export function useCompanyAuth() {
  const [state, setState] = useState<CompanyAuthState>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    let generation = 0
    const load = async () => {
      const current = ++generation
      try {
        const next = await loadCompanyAuth(controller.signal)
        if (!controller.signal.aborted && current === generation) setState(next)
      } catch (error) {
        if (!controller.signal.aborted && current === generation) setState({ status: 'error', message: error instanceof Error ? error.message : 'Login belum bisa diperiksa.' })
      }
    }
    void load()
    const onFocus = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onFocus)
    return () => { controller.abort(); document.removeEventListener('visibilitychange', onFocus) }
  }, [])

  const signOut = useCallback(async () => {
    if (state.status !== 'signed-in') return
    const response = await fetch('/api/auth/logout', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'x-csrf-token': state.csrfToken },
    })
    if (!response.ok && response.status !== 401) throw new Error('Belum berhasil keluar. Coba lagi.')
    window.location.replace('/')
  }, [state])

  return { state, signOut }
}
