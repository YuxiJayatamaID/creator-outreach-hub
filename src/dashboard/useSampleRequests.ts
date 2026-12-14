import { useCallback, useEffect, useState } from 'react'
import { getSupabaseClient } from '../lib/supabase'
import { fetchSampleRequests, IS_SUPABASE_CONFIGURED, type MonitorResponse } from '../services/monitorApi'

export interface SampleRequestsState {
  loading: boolean
  error: string | null
  data: MonitorResponse | null
  reload: () => void
}

/**
 * Load requested samples from the monitor API.
 *
 * - Production (Supabase configured): uses the real session JWT.
 * - Local dev preview (Supabase NOT configured + VITE_SAMPLE_MONITOR_API set):
 *   hits the mock monitor with a throwaway token. This branch can never run in
 *   production because production always has Supabase configured.
 * - Otherwise it stays idle instead of failing.
 */
export function useSampleRequests(enabled = true): SampleRequestsState {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Omit<SampleRequestsState, 'reload'>>({
    loading: true,
    error: null,
    data: null,
  })
  const reload = useCallback(() => setAttempt((a) => a + 1), [])

  useEffect(() => {
    if (!enabled) {
      setState({ loading: false, error: null, data: null })
      return
    }

    let cancelled = false
    setState((prev) => ({ ...prev, loading: true, error: null }))

    ;(async () => {
      try {
        let token = ''
        if (IS_SUPABASE_CONFIGURED) {
          const supabase = getSupabaseClient()
          const { data: sessionData } = await supabase.auth.getSession()
          token = sessionData?.session?.access_token ?? ''
          if (!token) {
            if (!cancelled) setState({ loading: false, error: 'Tidak ada sesi aktif.', data: null })
            return
          }
        } else {
          // Local dev preview against the mock monitor (LOCAL_MOCK=1). The mock
          // only checks the token is present; never reachable in production.
          token = 'dev-preview-token'
        }
        const data = await fetchSampleRequests(token)
        if (!cancelled) setState({ loading: false, error: null, data })
      } catch (err) {
        if (!cancelled) {
          setState({ loading: false, error: err instanceof Error ? err.message : String(err), data: null })
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [enabled, attempt])

  return { ...state, reload }
}
