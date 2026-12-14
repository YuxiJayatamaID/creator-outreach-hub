import { useEffect, useState } from 'react'
import { getSupabaseClient } from '../lib/supabase'

/**
 * Derive a short display name for the signed-in user (the owning first person).
 * Prefers `user_metadata.full_name` from the session, then falls back to the
 * email local-part (e.g. "alex@company-example.com" -> "Alex").
 */
export function useCurrentUserName(): string {
  const [name, setName] = useState('')

  useEffect(() => {
    let alive = true

    ;(async () => {
      try {
        const { data } = await getSupabaseClient().auth.getUser()
        if (!alive || !data.user) return
        const meta = data.user.user_metadata as Record<string, unknown> | undefined
        const full = typeof meta?.full_name === 'string' ? (meta.full_name as string).trim() : ''
        const fromFull = full.split(/\s+/)[0] ?? ''
        if (fromFull) {
          setName(fromFull)
          return
        }
        const local = (data.user.email ?? '').split('@')[0] ?? ''
        if (local) {
          const pretty = local
            .replace(/[._-]+/g, ' ')
            .split(/\s+/)
            .filter(Boolean)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ')
          if (pretty) {
            setName(pretty)
            return
          }
        }
        setName('there')
      } catch {
        /* not authenticated / transient — fall back to generic greeting */
      }
    })()

    return () => {
      alive = false
    }
  }, [])

  return name
}
