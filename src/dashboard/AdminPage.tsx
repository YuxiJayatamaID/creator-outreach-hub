import { useEffect, useState } from 'react'
import { ChevronDown, Database, FileText, Paperclip, Plus, Save, Trash2 } from 'lucide-react'
import { getOutreachService } from '../services/outreach.service'
import { DEFAULT_TEMPLATE_FOLDERS, TEMPLATE_META, type ReplyTemplateCategory } from './data'
import { ECOSYSTEM_GROUPS } from '../lib/templateEcosystem'
import { uploadTemplateAttachment } from '../lib/template-attachments'
import { IS_STAGING_READONLY } from '../lib/runtimeEnv'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import type { ReplyTemplateMap, ReplyTemplate } from '../types/outreach'

type TabKey = 'templates' | 'training'

export function AdminPage() {
  const readOnly = IS_STAGING_READONLY
  const [tab, setTab] = useState<TabKey>('templates')
  const [templates, setTemplates] = useState<ReplyTemplateMap>({})
  const [loaded, setLoaded] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // Which ecosystem group is expanded in the template list. Only one is open at
  // a time — this is what stops the page from scrolling forever.
  const [openGroup, setOpenGroup] = useState<string | null>(ECOSYSTEM_GROUPS[0]?.key ?? null)

  useEffect(() => {
    let alive = true
    getOutreachService()
      .getReplyTemplates()
      .then((t) => {
        if (!alive) return
        setTemplates(t)
        setLoaded(true)
      })
      .catch(() => {
        if (!alive) return
        // A failing read (e.g. schema drift on the templates table) must never
        // blank the template surface — fall back to the bundled defaults.
        setTemplates(DEFAULT_TEMPLATE_FOLDERS)
        setLoaded(true)
        setMsg('Could not load saved templates — showing default templates.')
      })
    return () => {
      alive = false
    }
  }, [])

  const setField = (cat: ReplyTemplateCategory, idx: number, field: 'name' | 'subject' | 'body', value: string) => {
    setTemplates((prev) => {
      const arr = [...(prev[cat] ?? [])]
      if (!arr[idx]) return prev
      arr[idx] = { ...arr[idx], [field]: value }
      return { ...prev, [cat]: arr }
    })
  }

  const addTemplate = (cat: ReplyTemplateCategory) => {
    setTemplates((prev) => ({
      ...prev,
      [cat]: [...(prev[cat] ?? []), { category: cat, name: 'New template', subject: '', body: '', attachments: [] } as ReplyTemplate],
    }))
  }

  const removeTemplate = (cat: ReplyTemplateCategory, idx: number) => {
    setTemplates((prev) => {
      const arr = [...(prev[cat] ?? [])]
      arr.splice(idx, 1)
      return { ...prev, [cat]: arr }
    })
  }

  const addAttachment = async (cat: ReplyTemplateCategory, idx: number, file: File) => {
    try {
      const list = templates[cat] ?? []
      const existing = Object.values(templates).flat().flatMap((t) => t.attachments ?? [])
      const defaultName = list[idx]?.attachments?.[0]?.name
      const att = await uploadTemplateAttachment(file, { existing, defaultName })
      setTemplates((prev) => {
        const arr = [...(prev[cat] ?? [])]
        if (!arr[idx]) return prev
        arr[idx] = { ...arr[idx], attachments: [...(arr[idx].attachments ?? []), att] }
        return { ...prev, [cat]: arr }
      })
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not upload attachment.')
    }
  }

  const removeAttachment = (cat: ReplyTemplateCategory, idx: number, aidx: number) => {
    setTemplates((prev) => {
      const arr = [...(prev[cat] ?? [])]
      if (!arr[idx]) return prev
      const atts = [...(arr[idx].attachments ?? [])]
      atts.splice(aidx, 1)
      arr[idx] = { ...arr[idx], attachments: atts }
      return { ...prev, [cat]: arr }
    })
  }

  const save = async () => {
    if (readOnly) {
      setMsg('Read-only on staging — edit templates on production.')
      return
    }
    setMsg(null)
    try {
      await getOutreachService().saveReplyTemplates(templates)
      setMsg('Templates saved.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not save templates.')
    }
  }

  return (
    <div className="flex min-h-0 flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Admin</h1>
        <p className="mt-1 text-sm text-gray-500">Reply templates and AI training data.</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          <button
            onClick={() => setTab('templates')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium transition ${
              tab === 'templates' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <FileText className="h-4 w-4" /> Reply templates
          </button>
          <button
            onClick={() => setTab('training')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium transition ${
              tab === 'training' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <Database className="h-4 w-4" /> AI training data
          </button>
        </div>
        {tab === 'templates' && loaded && (
          <button
            onClick={() => void save()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1352BF] px-5 py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#0F4299]"
          >
            <Save className="h-4 w-4" /> Save templates
          </button>
        )}
      </div>

      {msg && (
        <div className="rounded-lg border border-[#B8CCF0] bg-[#EAF1FF] px-4 py-2.5 text-sm font-medium text-[#0A2A6B]">{msg}</div>
      )}

      {tab === 'templates' && (
        <fieldset disabled={readOnly} className="flex flex-col gap-3 border-0 p-0 m-0">
          {ECOSYSTEM_GROUPS.map((group) => {
            const open = openGroup === group.key
            const count = group.categories.reduce((n, cat) => n + (templates[cat]?.length ?? 0), 0)
            return (
              <div key={group.key} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                <button
                  type="button"
                  onClick={() => setOpenGroup(open ? null : group.key)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-gray-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-gray-900">{group.label}</span>
                    <span className="block truncate text-[12px] text-gray-500">{group.description}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600">
                    {count} template{count === 1 ? '' : 's'}
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <div className="flex flex-col gap-4 border-t border-gray-100 p-4">
                {group.categories.map((cat) => {
                  const list = templates[cat] ?? []
                  return (
                    <div key={cat} className="rounded-xl border border-gray-200 bg-white p-5">
                      <div className="flex items-center justify-between gap-3">
                        <span className={`inline-block rounded-md px-2.5 py-1 text-[11px] font-medium ${TEMPLATE_META[cat].badge}`}>
                          {TEMPLATE_META[cat].label}
                        </span>
                        <button
                          onClick={() => addTemplate(cat)}
                          className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add template
                        </button>
                      </div>

                      {list.length === 0 && <p className="mt-3 text-[13px] text-gray-500">No templates yet — add one.</p>}

                      <div className="mt-3 space-y-3">
                        {list.map((tpl, idx) => (
                          <div key={idx} className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                            <div className="flex items-center gap-2">
                              <input
                                value={tpl.name}
                                onChange={(e) => setField(cat, idx, 'name', e.target.value)}
                                placeholder="Template name"
                                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[13px] font-medium text-gray-800 outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                              />
                              <button
                                onClick={() => removeTemplate(cat, idx)}
                                title="Delete template"
                                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>

                            <label className="mt-3 block text-xs font-medium text-gray-500">Subject</label>
                            <input
                              value={tpl.subject}
                              onChange={(e) => setField(cat, idx, 'subject', e.target.value)}
                              className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-800 outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                            />

                            <label className="mt-3 block text-xs font-medium text-gray-500">Body</label>
                            <AutoGrowTextarea
                              value={tpl.body}
                              onChange={(v) => setField(cat, idx, 'body', v)}
                              className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-relaxed text-gray-800 outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                            />

                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              {(tpl.attachments ?? []).map((a, aidx) => (
                                <span
                                  key={aidx}
                                  className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-600"
                                >
                                  <Paperclip className="h-3 w-3 text-gray-400" />
                                  <span className="max-w-[160px] truncate">{a.name}</span>
                                  <button onClick={() => removeAttachment(cat, idx, aidx)} className="text-gray-400 hover:text-red-600">
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-dashed border-gray-300 px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:bg-white">
                                <Plus className="h-3 w-3" /> Attach file
                                <input
                                  type="file"
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0]
                                    if (f) void addAttachment(cat, idx, f)
                                    e.target.value = ''
                                  }}
                                />
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
                  </div>
                )}
              </div>
            )
          })}
        </fieldset>
      )}

      {tab === 'training' && (
        <div className="grid min-h-0 grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-gray-900">
              <FileText className="h-4 w-4 text-gray-400" /> Labeled outreach data
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-gray-500">
              Approve/Reject kamu di Inbox otomatis tercatat → bahan training AI. Fitur export/fine-tune menyusul (butuh cukup data + VPS/GPU).
            </p>
            <div className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs font-medium text-gray-500">
              Table: outreach_training_events (auto-captured)
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-gray-900">
              <Database className="h-4 w-4 text-gray-400" /> Upload paid dataset
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-gray-500">
              Upload paid email datasets here to share as additional AI training data. Upload is coming soon.
            </p>
            <div className="mt-3 rounded-lg border border-dashed border-gray-200 bg-gray-50 px-3 py-5 text-center text-xs font-medium text-gray-400">
              Drop / select .csv or .json (coming soon)
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
