import { useEffect, useState } from 'react'
import { Megaphone, Plus, Save, Pencil, X } from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import type { CampaignContext, CampaignType } from '../types/outreach'
import { AutoGrowTextarea } from './AutoGrowTextarea'

const STATUS_BADGE: Record<CampaignContext['status'], string> = {
  draft: 'bg-gray-100 text-gray-600',
  active: 'bg-[#EAF1FF] text-[#0A2A6B]',
  ended: 'bg-gray-100 text-gray-500',
}

const TYPE_LABEL: Record<CampaignType, string> = {
  one_off: 'One-off',
  recurring: 'Recurring',
}

const emptyForm = {
  name: '',
  brand: '',
  status: 'draft' as CampaignContext['status'],
  offer: '',
  commissionNote: '',
  liveRequired: false,
  ctaPhrase: '',
  notes: '',
  campaignType: 'one_off' as CampaignType,
  startsAt: '',
  endsAt: '',
  keywords: '',
  color: '',
}

export function CampaignPage() {
  const [campaigns, setCampaigns] = useState<CampaignContext[]>([])
  const [loaded, setLoaded] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [editing, setEditing] = useState<CampaignContext | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState(emptyForm)

  const load = () => getOutreachService().listCampaigns().then(setCampaigns).catch(() => setMsg('Could not load campaigns.'))

  useEffect(() => {
    let alive = true
    getOutreachService()
      .listCampaigns()
      .then((cs) => {
        if (alive) {
          setCampaigns(cs)
          setLoaded(true)
        }
      })
      .catch(() => {
        if (alive) setMsg('Could not load campaigns.')
      })
    return () => {
      alive = false
    }
  }, [])

  const resetForm = () => {
    setForm(emptyForm)
    setEditing(null)
    setCreating(false)
  }

  const startEdit = (c: CampaignContext) => {
    setEditing(c)
    setCreating(false)
    setForm({
      name: c.name,
      brand: c.brand ?? '',
      status: c.status,
      offer: c.offer ?? '',
      commissionNote: c.commissionNote ?? '',
      liveRequired: c.liveRequired,
      ctaPhrase: c.ctaPhrase ?? '',
      notes: c.notes ?? '',
      campaignType: c.campaignType,
      startsAt: c.startsAt ?? '',
      endsAt: c.endsAt ?? '',
      keywords: (c.keywords ?? []).join(', '),
      color: c.color ?? '',
    })
  }

  const save = async () => {
    if (!form.name.trim()) {
      setMsg('Campaign name is required.')
      return
    }
    const payload = {
      name: form.name.trim(),
      brand: form.brand.trim() || undefined,
      status: form.status,
      offer: form.offer.trim() || undefined,
      commissionNote: form.commissionNote.trim() || undefined,
      liveRequired: form.liveRequired,
      ctaPhrase: form.ctaPhrase.trim() || undefined,
      notes: form.notes.trim() || undefined,
      campaignType: form.campaignType,
      startsAt: form.startsAt || null,
      endsAt: form.endsAt || null,
      keywords: form.keywords.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean),
      color: form.color.trim() || undefined,
    }
    try {
      if (editing) {
        await getOutreachService().updateCampaign(editing.id, payload)
        setMsg('Campaign updated.')
      } else {
        await getOutreachService().createCampaign(payload)
        setMsg('Campaign created.')
      }
      resetForm()
      await load()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not save campaign.')
    }
  }

  const input =
    'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15'
  const label = 'block text-xs font-medium text-gray-500'

  return (
    <div className="flex min-h-0 flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Campaign</h1>
          <p className="mt-1 text-sm text-gray-500">Campaign flows for creator outreach.</p>
        </div>
        {!creating && !editing && (
          <button
            onClick={() => {
              setCreating(true)
              setMsg(null)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-2 text-[13px] font-medium text-white transition hover:bg-gray-700"
          >
            <Plus className="h-4 w-4" /> New campaign
          </button>
        )}
      </div>

      {msg && <div className="rounded-lg border border-[#B8CCF0] bg-[#EAF1FF] px-4 py-2.5 text-sm font-medium text-[#0A2A6B]">{msg}</div>}

      {(creating || editing) && (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">{editing ? 'Edit campaign' : 'New campaign'}</h2>
            <button onClick={resetForm} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={label}>Name *</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Black Friday 2026" className={`mt-1 ${input}`} />
            </div>
            <div>
              <label className={label}>Brand</label>
              <input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Medicube" className={`mt-1 ${input}`} />
            </div>
            <div>
              <label className={label}>Type</label>
              <select value={form.campaignType} onChange={(e) => setForm({ ...form, campaignType: e.target.value as CampaignType })} className={`mt-1 ${input}`}>
                <option value="one_off">One-off (fixed period)</option>
                <option value="recurring">Recurring (always-on)</option>
              </select>
            </div>
            <div>
              <label className={label}>Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as CampaignContext['status'] })} className={`mt-1 ${input}`}>
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="ended">Ended</option>
              </select>
            </div>
            {form.campaignType === 'one_off' && (
              <>
                <div>
                  <label className={label}>Starts</label>
                  <input type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className={`mt-1 ${input}`} />
                </div>
                <div>
                  <label className={label}>Ends</label>
                  <input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className={`mt-1 ${input}`} />
                </div>
              </>
            )}
            <div>
              <label className={label}>Offer</label>
              <input value={form.offer} onChange={(e) => setForm({ ...form, offer: e.target.value })} placeholder="Free product + 34% commission" className={`mt-1 ${input}`} />
            </div>
            <div>
              <label className={label}>Commission note</label>
              <input value={form.commissionNote} onChange={(e) => setForm({ ...form, commissionNote: e.target.value })} placeholder="Up to 34%, LIVE programs" className={`mt-1 ${input}`} />
            </div>
            <div>
              <label className={label}>CTA phrase</label>
              <input value={form.ctaPhrase} onChange={(e) => setForm({ ...form, ctaPhrase: e.target.value })} placeholder="Add these to your Showcase" className={`mt-1 ${input}`} />
            </div>
            <div>
              <label className={label}>Color (badge)</label>
              <input value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} placeholder="#1352BF" className={`mt-1 ${input}`} />
            </div>
            <div className="sm:col-span-2">
              <label className={label}>Classifier keywords (comma separated — matched in email text to auto-link threads)</label>
              <input value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} placeholder="black friday, blackfriday, bfcm" className={`mt-1 ${input}`} />
            </div>
            <div className="sm:col-span-2">
              <label className={label}>Notes</label>
              <AutoGrowTextarea value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} className={`mt-1 ${input}`} />
            </div>
            <div className="flex items-center justify-between sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={form.liveRequired} onChange={(e) => setForm({ ...form, liveRequired: e.target.checked })} className="h-4 w-4 rounded border-gray-300" />
                Live required
              </label>
              <button onClick={save} className="inline-flex items-center gap-1.5 rounded-lg bg-[#1352BF] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-[#0A2A6B]">
                <Save className="h-4 w-4" /> {editing ? 'Save changes' : 'Create campaign'}
              </button>
            </div>
          </div>
        </div>
      )}

      {!creating && !editing && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {campaigns.length === 0 && loaded && (
            <div className="md:col-span-2 flex flex-1 items-center justify-center rounded-xl border border-dashed border-gray-300 bg-white px-8 py-14 text-center">
              <div>
                <Megaphone className="mx-auto mb-3 h-7 w-7 text-gray-300" />
                <h2 className="text-base font-semibold tracking-tight text-gray-900">No campaigns yet</h2>
                <p className="mx-auto mt-1.5 max-w-xs text-[13px] leading-relaxed text-gray-500">
                  Create your first campaign (Black Friday, Reward, etc.) to start auto-linking threads and reporting per campaign.
                </p>
              </div>
            </div>
          )}
          {campaigns.map((c) => (
            <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-semibold text-gray-900">{c.name}</span>
                    {c.color && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />}
                    <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE[c.status]}`}>{c.status}</span>
                  </div>
                  {c.brand && <p className="mt-0.5 text-xs text-gray-500">{c.brand}</p>}
                </div>
                <button onClick={() => startEdit(c)} title="Edit campaign" className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700">
                  <Pencil className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 space-y-1 text-[13px] text-gray-600">
                <p><span className="font-medium text-gray-500">Type:</span> {TYPE_LABEL[c.campaignType]}</p>
                {c.campaignType === 'one_off' && c.startsAt && (
                  <p><span className="font-medium text-gray-500">Period:</span> {c.startsAt?.slice(0, 10)} → {c.endsAt?.slice(0, 10) ?? '…'}</p>
                )}
                {c.offer && <p><span className="font-medium text-gray-500">Offer:</span> {c.offer}</p>}
                {c.commissionNote && <p><span className="font-medium text-gray-500">Commission:</span> {c.commissionNote}</p>}
                {c.keywords.length > 0 && (
                  <p className="flex flex-wrap items-center gap-1">
                    <span className="font-medium text-gray-500">Keywords:</span>
                    {c.keywords.map((k) => (
                      <span key={k} className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600">{k}</span>
                    ))}
                  </p>
                )}
                {c.notes && <p className="text-gray-500">{c.notes}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
