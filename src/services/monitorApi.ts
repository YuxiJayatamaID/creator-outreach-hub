/**
 * Client for the Creator Sample Monitor API (read-only, repo
 * `creator-sample-monitor`). The frontend calls `GET /api/v1/sample-requests`
 * with the user's Supabase access token; the monitor service forwards it to
 * PostgREST so RLS keeps everything scoped to the signed-in user.
 *
 * The endpoint resolves to:
 *  - `/api/v1/sample-requests` (same-origin reverse proxy) by default, or
 *  - `VITE_SAMPLE_MONITOR_API` + `/sample-requests` when set (e.g. a local
 *    staging server http://localhost:3001/api/v1).
 */

export interface MonitorSampleRequest {
  id: string
  matched_creator_id: number
  creator_handle: string
  product_id: string | null
  product_name: string | null
  campaign_id: string | null
  campaign_name: string | null
  status: string
  requested_at: string | null
  source_request_id: string | null
  source: string
  ingested_at: string | null
}

export type MonitorCoverageMode =
  | 'api_delta'
  | 'api_full_scan'
  | 'table_page_cap'
  | 'manual_upload'
  | 'not_configured'

export type MonitorSyncState = 'not_configured' | 'running' | 'succeeded' | 'failed' | 'blocked'

export interface MonitorSourceFreshness {
  source: string
  state: MonitorSyncState
  coverage_mode: MonitorCoverageMode
  last_attempt_at: string | null
  last_success_at: string | null
  age_seconds: number | null
  is_stale: boolean
  coverage: {
    mode: MonitorCoverageMode
    start: string | null
    end: string | null
    pages_scanned: number | null
    requests_scanned: number | null
    matched_requests: number | null
  } | null
  error_code: string | null
}

export interface MonitorFreshness {
  stale_after_seconds: number
  sources: MonitorSourceFreshness[]
}

export interface MonitorResponse {
  data: MonitorSampleRequest[]
  page: { limit: number; next_cursor: string | null }
  freshness: MonitorFreshness
}

export const IS_SUPABASE_CONFIGURED = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY,
)

export function getMonitorApiEndpoint(): string {
  const base = (import.meta.env.VITE_SAMPLE_MONITOR_API as string | undefined || '').replace(/\/+$/, '')
  return base ? `${base}/sample-requests` : '/api/v1/sample-requests'
}

/** Fetch one page of sample requests for the current user. */
export async function fetchSampleRequests(token: string, limit = 50): Promise<MonitorResponse> {
  const url = new URL(getMonitorApiEndpoint(), window.location.origin)
  url.searchParams.set('limit', String(limit))

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  })

  if (res.status === 401) throw new Error('Sesi Supabase tidak valid — harap masuk ulang.')
  if (res.status === 403) throw new Error('Origin browser tidak diizinkan oleh API monitor.')
  if (res.status === 503) throw new Error('API monitor belum dikonfigurasi (not_configured).')
  if (res.status === 502) throw new Error('Layanan data monitor sedang tidak tersedia.')
  if (!res.ok) throw new Error(`Gagal memuat requested samples (HTTP ${res.status}).`)

  return (await res.json()) as MonitorResponse
}
