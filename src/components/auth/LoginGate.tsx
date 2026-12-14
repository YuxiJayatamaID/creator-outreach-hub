import { Heart } from 'lucide-react'
import { useState, type FormEvent } from 'react'

export function LoginGate({
  signIn,
}: {
  signIn: (email: string, password: string) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await signIn(email.trim(), password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f7f8] px-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm rounded-xl border border-gray-200 bg-white p-8"
      >
        <img
          src="/favicon.svg"
          alt="Creator Hub"
          className="mx-auto mb-4 h-14 w-14"
        />
        <h1 className="text-xl font-semibold tracking-tight text-gray-900">Creator Hub</h1>
        <p className="mt-1 flex items-center gap-1 text-sm font-medium text-gray-500">
          for TikTok Shop · built with <Heart className="h-3.5 w-3.5 fill-current" /> by Alex
        </p>
        <p className="mt-3 text-sm text-gray-500">Sign in to continue.</p>

        <label className="mt-6 block text-sm font-medium text-gray-700">Email</label>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
        />

        <label className="mt-4 block text-sm font-medium text-gray-700">Password</label>
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
        />

        {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="mt-6 w-full rounded-lg bg-[#1352BF] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0F4299] disabled:opacity-60"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
