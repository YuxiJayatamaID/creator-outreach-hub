import { AlertTriangle } from 'lucide-react'

export function ConnectionError({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f7f8] px-4">
      <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-red-50 text-red-500">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-semibold text-gray-900">Connection error</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">{message}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-6 w-full rounded-lg bg-[#1352BF] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0F4299]"
        >
          Retry
        </button>
      </div>
    </div>
  )
}
