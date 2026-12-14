import { useEffect, useState } from 'react'
import { ArrowLeft, Loader2, RefreshCw, Users } from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import { CreatorDetailPanel } from '../components/CreatorDetailPanel'
import type { CampaignContext, CreatorRecord, StatusEvent, Workflow } from '../types/outreach'

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; creators: CreatorRecord[] }
  | { status: 'error'; message: string }

type DetailState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; record: CreatorRecord | null; workflows: Workflow[]; statusEvents: StatusEvent[] }
  | { status: 'error' }

export function CreatorsPage() {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailState>({ status: 'idle' })
  const [campaigns, setCampaigns] = useState<CampaignContext[]>([])

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })

    ;(async () => {
      try {
        const creators = await getOutreachService().resolveCreators({ limit: 500 })
        if (active) setState({ status: 'ready', creators })
      } catch (err) {
        if (active) {
          setState({
            status: 'error',
            message: err instanceof Error ? err.message : 'Failed to load creators.',
          })
        }
      }
    })()

    return () => {
      active = false
    }
  }, [reloadKey])

  const openCreator = async (id: string) => {
    setSelectedId(id)
    setDetail({ status: 'loading' })
    try {
      const [record, workflows, events, camps] = await Promise.all([
        getOutreachService().getCreator(id),
        getOutreachService().listWorkflows(id),
        getOutreachService().listStatusEvents(),
        getOutreachService().listCampaigns(),
      ])
      setCampaigns(camps)
      setDetail({
        status: 'ready',
        record,
        workflows,
        statusEvents: events.filter((e) => e.creatorId === id),
      })
    } catch {
      setDetail({ status: 'error' })
    }
  }

  const closeDetail = () => {
    setSelectedId(null)
    setDetail({ status: 'idle' })
  }

  if (state.status === 'loading') {
    return (
      <div className="flex h-full min-h-[40vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-[#1352BF]" />
        <p className="text-sm font-semibold text-gray-500">Loading creators…</p>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="flex h-full min-h-[40vh] items-center justify-center">
        <div className="w-full max-w-md rounded-2xl border border-red-100 bg-white p-8 text-center shadow-card">
          <h2 className="text-lg font-bold text-gray-800">Couldn’t load creators</h2>
          <p className="mt-2 text-sm text-gray-600">{state.message}</p>
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#1352BF] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0F4299]"
          >
            <RefreshCw className="h-4 w-4" /> Retry
          </button>
        </div>
      </div>
    )
  }

  const { creators } = state

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-gray-900">Creators</h2>
          <p className="text-sm font-medium text-gray-500">
            {creators.length} creator{creators.length === 1 ? '' : 's'} from Creator Data Finder
          </p>
        </div>
        <button
          onClick={() => setReloadKey((k) => k + 1)}
          className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50"
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {creators.length === 0 ? (
        <div className="flex h-full min-h-[35vh] items-center justify-center rounded-2xl border border-gray-100 bg-white">
          <div className="text-center">
            <Users className="mx-auto h-8 w-8 text-gray-300" />
            <p className="mt-3 text-sm font-semibold text-gray-600">No creators match your filter yet.</p>
            <p className="mt-1 text-sm text-gray-500">New creators added in Creator Data Finder will appear here.</p>
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Creators table */}
          <div className="min-h-0 lg:col-span-8">
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-card">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
                    <th className="px-4 py-3 font-bold">Creator</th>
                    <th className="px-4 py-3 font-bold">Email</th>
                    <th className="px-4 py-3 font-bold">TikTok</th>
                    <th className="px-4 py-3 text-right font-bold">Followers</th>
                  </tr>
                </thead>
                <tbody>
                  {creators.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => void openCreator(c.id)}
                      className={`cursor-pointer border-b border-gray-50 transition last:border-0 ${
                        selectedId === c.id ? 'bg-[#EAF1FF]' : 'hover:bg-gray-50'
                      }`}
                    >
                      <td className="px-4 py-3 font-semibold text-gray-800">
                        <span className="text-gray-400">#{c.id}</span>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{c.email ?? '—'}</td>
                      <td className="px-4 py-3 text-gray-700">
                        {c.tiktokLink ? <span className="font-semibold text-[#1352BF]">{c.tiktokLink}</span> : '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-700">
                        {c.followers != null ? c.followers.toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detail panel */}
          {selectedId && (
            <div className="lg:col-span-4">
              <div className="mb-2 flex items-center justify-between lg:hidden">
                <button
                  onClick={closeDetail}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back
                </button>
              </div>

              {detail.status === 'loading' && (
                <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-200 bg-white py-12 text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#1352BF]" /> Loading detail…
                </div>
              )}

              {detail.status === 'ready' && (
                <div className="detail-panel-enter">
                  <CreatorDetailPanel
                    record={detail.record}
                    workflows={detail.workflows}
                    statusEvents={detail.statusEvents}
                    campaigns={campaigns}
                  />
                </div>
              )}

              {detail.status === 'error' && (
                <div className="rounded-2xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
                  Could not load creator detail.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
