import { RotateCw } from 'lucide-react'
import { useSampleRequests } from './useSampleRequests'
import { IS_SUPABASE_CONFIGURED, type MonitorSourceFreshness } from '../services/monitorApi'

const DEV_PREVIEW = !IS_SUPABASE_CONFIGURED && Boolean(import.meta.env.VITE_SAMPLE_MONITOR_API)
const ENABLED = IS_SUPABASE_CONFIGURED || DEV_PREVIEW
const MAX_ROWS = 4

function relativeTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const diff = Math.max(0, Date.now() - then)
  const mins = Math.round(diff / 60_000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days}d`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase()
  let cls = 'bg-gray-100 text-gray-600'
  if (s.includes('pend') || s.includes('wait')) cls = 'bg-amber-50 text-amber-700'
  else if (s.includes('approv') || s.includes('accept')) cls = 'bg-emerald-50 text-emerald-700'
  else if (s.includes('reject') || s.includes('declin')) cls = 'bg-red-50 text-red-600'
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[10px] font-semibold ${cls}`}>
      {status}
    </span>
  )
}

const COVERAGE_LABEL: Record<string, string> = {
  api_delta: 'delta live',
  api_full_scan: 'pindai penuh',
  table_page_cap: 'parsial (dibatasi halaman)',
  manual_upload: 'preview/impor manual',
  not_configured: 'belum dikonfigurasi',
}

function coverOf(src: MonitorSourceFreshness | undefined): { tone: keyof typeof TONE_TEXT; title: string; note: string } {
  if (!src) return { tone: 'gray', title: 'Status tidak diketahui', note: 'Belum ada informasi sinkronisasi.' }
  switch (src.state) {
    case 'not_configured':
      return { tone: 'amber', title: 'Sync belum dikonfigurasi', note: 'Hanya menampilkan data yang sudah cocok/diimpor.' }
    case 'blocked':
      return { tone: 'red', title: 'Terblokir', note: src.error_code ? `Kode: ${src.error_code}.` : 'Proses berhenti karena pembatasan akses.' }
    case 'failed':
      return { tone: 'red', title: 'Gagal', note: src.error_code ? `Kode: ${src.error_code}.` : 'Percobaan terakhir tidak berhasil.' }
    case 'running':
      return { tone: 'blue', title: 'Sedang sinkronisasi', note: 'Data sedang diperbarui.' }
    default:
      if (src.is_stale) return { tone: 'amber', title: 'Data basi (stale)', note: 'Hasil mungkin belum lengkap.' }
      return { tone: 'green', title: 'Terhubung', note: `Cakupan: ${COVERAGE_LABEL[src.coverage_mode] ?? src.coverage_mode}.` }
  }
}

const TONE_TEXT = {
  green: 'text-emerald-700',
  amber: 'text-amber-700',
  red: 'text-red-600',
  blue: 'text-blue-700',
  gray: 'text-gray-500',
}

const DOT_CLS = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  blue: 'bg-blue-500',
  gray: 'bg-gray-400',
}

export function RequestedSamplePanel() {
  const { loading, error, data, reload } = useSampleRequests(ENABLED)
  const src = data?.freshness.sources[0]
  const cover = coverOf(src)
  const rows = data?.data ?? []
  const shown = rows.slice(0, MAX_ROWS)
  const hidden = rows.length - shown.length

  return (
    <section aria-label="Request Sample" className="rounded-lg border border-gray-200 bg-white px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-[13px] font-semibold text-gray-900">Request Sample</h2>
          {!loading && (
            <span className="rounded-full bg-purple-50 px-1.5 py-px text-[10px] font-semibold text-purple-700">
              {rows.length}
            </span>
          )}
          {DEV_PREVIEW && (
            <span className="rounded-full bg-gray-100 px-1.5 py-px text-[10px] font-medium text-gray-500">
              preview
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1 rounded-md text-[11px] font-medium text-gray-500 transition hover:text-gray-800 disabled:opacity-40"
        >
          <RotateCw className="h-3 w-3" /> Refresh
        </button>
      </div>

      <div className="mt-2">
        {!ENABLED ? (
          <p className="text-[11px] leading-relaxed text-gray-500">
            Monitor nonaktif (Supabase belum dikonfigurasi). Butuh API monitor + migrasi.
          </p>
        ) : loading ? (
          <div className="space-y-1.5">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="h-6 animate-pulse rounded bg-gray-100" />
            ))}
          </div>
        ) : error ? (
          <p className="text-[11px] font-medium text-red-600">Tidak bisa memuat: {error}</p>
        ) : shown.length === 0 ? (
          <p className="py-1 text-[11px] text-gray-500">Belum ada sample request yang cocok.</p>
        ) : (
          <>
            <ul className="divide-y divide-gray-50">
              {shown.map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-semibold text-gray-900">@{r.creator_handle}</span>
                    {(r.product_name || r.campaign_name) && (
                      <span className="ml-1.5 text-[11px] text-gray-500">
                        {r.product_name || r.product_id || ''}
                        {r.campaign_name ? ` · ${r.campaign_name}` : ''}
                      </span>
                    )}
                  </div>
                  <StatusBadge status={r.status} />
                  <span className="w-11 shrink-0 text-right text-[10px] text-gray-400">
                    {relativeTime(r.requested_at)}
                  </span>
                </li>
              ))}
            </ul>
            {hidden > 0 && (
              <p className="pt-1.5 text-[11px] text-gray-400">…dan {hidden} lainnya</p>
            )}
          </>
        )}

        {!loading && !error && ENABLED && (
          <p className={`mt-2 flex items-center gap-1.5 text-[11px] font-medium ${TONE_TEXT[cover.tone]}`}>
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLS[cover.tone]}`} />
            <span className="font-semibold">{cover.title}.</span> {cover.note}
          </p>
        )}
      </div>
    </section>
  )
}
