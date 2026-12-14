import { Loader2 } from 'lucide-react'

export function Splash() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f7f8]">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-[#1352BF]" />
        <p className="text-sm font-medium text-gray-500">Loading…</p>
      </div>
    </div>
  )
}
