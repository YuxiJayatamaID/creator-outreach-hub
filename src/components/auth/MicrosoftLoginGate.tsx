import { useState } from 'react'
import type { CompanyAuthState } from '../../hooks/useCompanyAuth'

const errors: Record<string, string> = {
  expired: 'Waktu masuk sudah habis. Silakan coba lagi.',
  invalid_session: 'Sesi masuk tidak cocok. Mulai kembali dari tombol di bawah.',
  cancelled: 'Proses masuk dibatalkan. Kamu bisa mencoba lagi.',
  unavailable: 'Microsoft belum bisa dihubungi. Coba lagi sebentar.',
  failed: 'Login belum berhasil diverifikasi. Silakan coba lagi.',
  outlook_pic_required: 'Outlook langsung memerlukan akun pilot dengan penugasan PIC aktif. Hubungi pengelola jika penugasan perlu diperiksa.',
  outlook_consent_required: 'Izin baca dan kirim Outlook belum lengkap. Minta IT menyetujui izin Microsoft Graph aplikasi ini, lalu masuk kembali.',
  outlook_unavailable: 'Sambungan Outlook belum bisa disiapkan. Coba lagi sebentar.',
}

export function MicrosoftLoginGate() {
  const error = errors[new URLSearchParams(window.location.search).get('login_error') || '']
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f6f7f8] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <img src="/favicon.svg" alt="" className="mb-5 h-14 w-14" />
        <p className="text-sm font-semibold text-[#1352BF]">Creator Outreach Hub</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-gray-900">Masuk dengan akun perusahaan</h1>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">Gunakan akun Microsoft perusahaan untuk melanjutkan.</p>
        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <a href="/api/auth/microsoft" className="mt-6 flex w-full items-center justify-center gap-3 rounded-lg bg-[#1352BF] px-4 py-3 text-sm font-semibold text-white hover:bg-[#0F4299]">
          <span aria-hidden="true" className="grid grid-cols-2 gap-0.5"><i className="h-2.5 w-2.5 bg-[#f35325]" /><i className="h-2.5 w-2.5 bg-[#81bc06]" /><i className="h-2.5 w-2.5 bg-[#05a6f0]" /><i className="h-2.5 w-2.5 bg-[#ffba08]" /></span>
          Masuk dengan Microsoft
        </a>
        <p className="mt-5 text-xs leading-relaxed text-gray-500">Password tetap di halaman Microsoft. Microsoft akan menampilkan izin yang diminta aplikasi. Email hanya dikirim setelah kamu memeriksa draft dan menyetujuinya.</p>
      </div>
    </main>
  )
}

export function CompanyWelcome({ state, signOut }: {
  state: Extract<CompanyAuthState, { status: 'signed-in' }>
  signOut: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const logout = async () => {
    setBusy(true)
    try { await signOut() } catch (error) { setError(error instanceof Error ? error.message : 'Belum berhasil keluar.'); setBusy(false) }
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f6f7f8] px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold text-[#1352BF]">Creator Outreach Hub</p>
        <h1 className="mt-3 text-2xl font-semibold text-gray-900">Login Microsoft berhasil</h1>
        <p className="mt-4 text-base font-medium text-gray-900">{state.user.name}</p>
        {state.user.email && <p className="mt-1 break-all text-sm text-gray-600">{state.user.email}</p>}
        <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
          Data PIC belum tersambung. Inbox dan data perusahaan akan dibuka setelah penugasan akun ini selesai diperiksa.
        </div>
        {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        <button onClick={logout} disabled={busy} className="mt-6 rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">{busy ? 'Sedang keluar…' : 'Keluar dari aplikasi'}</button>
      </div>
    </main>
  )
}
