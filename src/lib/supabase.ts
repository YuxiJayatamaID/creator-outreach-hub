/**
 * Supabase client factory for Creator Outreach Hub.
 *
 * Uses the publishable/anon key only. Never import a service-role key here.
 *
 * The client is created lazily: `getSupabaseClient()` throws a clear error if
 * the required environment variables are missing. Crucially, nothing throws at
 * module-import time, so the app can mount and surface a ConnectionError screen
 * instead of crashing to a blank page. The client is created once and cached.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createBackendFetch } from './backendFetch'

let cachedClient: SupabaseClient | null = null

function requireEnv(name: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_ANON_KEY'): string {
  const value = import.meta.env[name]
  if (!value) {
    throw new Error(
      `Missing environment variable "${name}". ` +
        `Copy .env.example to .env and set both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.`,
    )
  }
  return value
}

/** Create (once) and return the Supabase client. Throws if env vars are missing. */
export function getSupabaseClient(): SupabaseClient {
  if (!cachedClient) {
    const url = requireEnv('VITE_SUPABASE_URL')
    cachedClient = createClient(
      url,
      requireEnv('VITE_SUPABASE_ANON_KEY'),
      { global: { fetch: createBackendFetch(url, import.meta.env.VITE_BACKEND_PATH) } },
    )
  }
  return cachedClient
}

export type { Session, User } from '@supabase/supabase-js'
