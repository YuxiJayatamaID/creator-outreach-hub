import { useState } from 'react'
import { FileText, Paperclip, Plus, Trash2, X } from 'lucide-react'
import { REPLY_TEMPLATE_CATEGORIES, TEMPLATE_META, type ReplyTemplateCategory } from './data'
import { uploadTemplateAttachment } from '../lib/template-attachments'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import type { ReplyTemplate } from '../types/outreach'

const CAT_ORDER: ReplyTemplateCategory[] = REPLY_TEMPLATE_CATEGORIES

export function TemplateEditor({
  initial,
  onClose,
  onSave,
}: {
  initial: Record<string, ReplyTemplate[]>
  onClose: () => void
  onSave: (templates: Record<string, ReplyTemplate[]>) => void
}) {
  const [state, setState] = useState<Record<string, ReplyTemplate[]>>(() => {
    const out: Record<string, ReplyTemplate[]> = {}
    for (const k of Object.keys(initial)) {
      out[k] = (initial[k] ?? []).map((t) => ({ ...t, attachments: [...(t.attachments ?? [])] }))
    }
    return out
  })

  const setField = (cat: ReplyTemplateCategory, idx: number, field: 'name' | 'subject' | 'body', value: string) => {
    setState((prev) => {
      const arr = [...(prev[cat] ?? [])]
      if (!arr[idx]) return prev
      arr[idx] = { ...arr[idx], [field]: value }
      return { ...prev, [cat]: arr }
    })
  }

  const addTemplate = (cat: ReplyTemplateCategory) => {
    setState((prev) => ({
      ...prev,
      [cat]: [...(prev[cat] ?? []), { category: cat, name: 'New template', subject: '', body: '', attachments: [] } as ReplyTemplate],
    }))
  }

  const removeTemplate = (cat: ReplyTemplateCategory, idx: number) => {
    setState((prev) => {
      const arr = [...(prev[cat] ?? [])]
      arr.splice(idx, 1)
      return { ...prev, [cat]: arr }
    })
  }

  const addAttachment = async (cat: ReplyTemplateCategory, idx: number, file: File) => {
    try {
      const list = state[cat] ?? []
      const existing = Object.values(state).flat().flatMap((t) => t.attachments ?? [])
      const defaultName = list[idx]?.attachments?.[0]?.name
      const att = await uploadTemplateAttachment(file, { existing, defaultName })
      setState((prev) => {
        const arr = [...(prev[cat] ?? [])]
        if (!arr[idx]) return prev
        arr[idx] = { ...arr[idx], attachments: [...(arr[idx].attachments ?? []), att] }
        return { ...prev, [cat]: arr }
      })
    } catch {
      // silent — keep simple in the inline editor
    }
  }

  const removeAttachment = (cat: ReplyTemplateCategory, idx: number, aidx: number) => {
    setState((prev) => {
      const arr = [...(prev[cat] ?? [])]
      if (!arr[idx]) return prev
      const atts = [...(arr[idx].attachments ?? [])]
      atts.splice(aidx, 1)
      arr[idx] = { ...arr[idx], attachments: atts }
      return { ...prev, [cat]: arr }
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-gray-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-gray-900">
              <FileText className="h-4 w-4 text-gray-400" />
              Edit reply templates
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-gray-500">
              Each scenario is a folder that can hold several templates (+ attachments). `{'{name}'}` and `{'{campaign}'}` are filled in automatically.
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex-1 space-y-3 overflow-y-auto pr-1">
          {CAT_ORDER.map((cat) => {
            const list = state[cat] ?? []
            return (
              <div key={cat} className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className={`inline-block rounded-md px-2.5 py-1 text-[11px] font-medium ${TEMPLATE_META[cat].badge}`}>
                    {TEMPLATE_META[cat].label}
                  </span>
                  <button
                    onClick={() => addTemplate(cat)}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add template
                  </button>
                </div>

                {list.length === 0 && <p className="mt-2 text-[13px] text-gray-500">No templates yet — add one.</p>}

                <div className="mt-3 space-y-3">
                  {list.map((tpl, idx) => (
                    <div key={idx} className="rounded-lg border border-gray-200 bg-white p-4">
                      <div className="flex items-center gap-2">
                        <input
                          value={tpl.name}
                          onChange={(e) => setField(cat, idx, 'name', e.target.value)}
                          placeholder="Template name"
                          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[13px] font-medium text-gray-800 outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
                        />
                        <button onClick={() => removeTemplate(cat, idx)} title="Delete template" className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600">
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
                          <span key={aidx} className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-600">
                            <Paperclip className="h-3 w-3 text-gray-400" />
                            <span className="max-w-[160px] truncate">{a.name}</span>
                            <button onClick={() => removeAttachment(cat, idx, aidx)} className="text-gray-400 hover:text-red-600">
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-dashed border-gray-300 px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:bg-gray-50">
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

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-gray-200 pt-4">
          <button onClick={onClose} className="rounded-lg border border-gray-200 px-4 py-2 text-[13px] font-medium text-gray-600 transition hover:bg-gray-50">
            Cancel
          </button>
          <button onClick={() => onSave(state)} className="rounded-lg bg-[#1352BF] px-5 py-2 text-[13px] font-semibold text-white transition hover:bg-[#0F4299]">
            Save templates
          </button>
        </div>
      </div>
    </div>
  )
}
