/**
 * Supabase authentication state hook.
 *
 * Reconciles the initial session (restore after refresh), live auth changes,
 * and sign-in / sign-out actions. Exposes a discriminated union so the App can
 * render loading / unauthenticated / error / authenticated states distinctly.
 *
 * The Supabase client is obtained via the lazy `getSupabaseClient()`. If the
 * required env vars are missing, the client factory throws; we catch that and
 * surface a clear error state (the App renders ConnectionError).
 */
import { useCallback, useEffect, useState } from 'react'
import { getSupabaseClient } from '../lib/supabase'
import type { SupabaseClient, User } from '@supabase/supabase-js'

export type AuthState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; user: User }
  | { status: 'error'; message: string }

export function useSupabaseAuth() {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  useEffect(() => {
    let active = true

    let supabase: SupabaseClient
    try {
      supabase = getSupabaseClient()
    } catch (err) {
      if (!active) return
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Supabase is not configured.',
      })
      return
    }

    ;(async () => {
      try {
        const { data, error } = await supabase.auth.getSession()
        if (!active) return
        if (error) throw error
        if (data.session?.user) {
          setState({ status: 'authenticated', user: data.session.user })
        } else {
          setState({ status: 'unauthenticated' })
        }
      } catch (err) {
        if (!active) return
        setState({
          status: 'error',
          message: err instanceof Error ? err.message : 'Failed to restore your session.',
        })
      }
    })()

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return
      if (session?.user) {
        setState({ status: 'authenticated', user: session.user })
      } else {
        setState({ status: 'unauthenticated' })
      }
    })

    return () => {
      active = false
      subscription.subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw new Error(error.message)
  }, [])

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient()
    const { error } = await supabase.auth.signOut()
    if (error) throw new Error(error.message)
  }, [])

  return { state, signIn, signOut }
}
