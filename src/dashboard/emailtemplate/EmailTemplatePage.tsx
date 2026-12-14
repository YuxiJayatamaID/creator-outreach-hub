import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Copy,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  type SavedTemplate,
  deleteSavedTemplate,
  listSavedTemplates,
  makeTemplateId,
  saveSavedTemplate,
} from './savedTemplates'
import {
  type ManagedBrand,
  listManagedBrands,
  makeCustomBrand,
  saveManagedBrands,
  setBrandHidden,
  upsertManagedBrand,
} from './managedBrands'
import {
  BRANDS,
  GENERAL_VERSIONS,
  MIX,
  wrapBodyHtml,
  htmlToPlain,
  buildPlainText,
  P,
  SP,
  type BrandDef,
  type LinkItem,
  type Seg,
} from './composerData'
import { parseBulkBrands, plainToBodyHtml } from '../../lib/emailtemplateText'

const BLUE = '#1352BF'

type BrandKey = string

const SHORTLIST: BrandKey[] = ['general', 'medicube', 'cosrx', 'wonderskin', 'drmelaxin']

const GENERAL_VERSION_LABELS: Record<string, string> = {
  campaign: 'Black Friday · product links',
  gifted: 'Gifted / barter',
  paid: 'Paid Creator Rewards',
}

/* ---------- Segment -> preview HTML (inline, with blue links) ---------- */
function segToPreviewHtml(seg: Seg): string {
  switch (seg.t) {
    case 'sp':
      return '<div style="height:12px;"></div>'
    case 'p':
      return `<p style="margin:0 0 10px;">${seg.x.replace(/\n/g, '<br>')}</p>`
    case 'll':
      return `<div>${seg.x.map(itemToPreview).join('')}</div>`
    case 'lh':
      return `<div><div style="font-weight:700;margin:6px 0 6px;font-size:13.5px;">${seg.h}</div><div>${seg.x.map(itemToPreview).join('')}</div></div>`
    default:
      return ''
  }
}

function itemToPreview(it: LinkItem): string {
  if (!it.u) return ''
  const prefix = it.l && it.l !== it.u ? `<span>${it.l}: </span>` : ''
  const com = it.c ? `<span style="color:#1a1a1a;"> (${it.c})</span>` : ''
  const href = it.u.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return `<div style="margin:2px 0;">${prefix}<a href="${href}" target="_blank" rel="noopener" style="color:${BLUE};text-decoration:underline;cursor:pointer;word-break:break-all;" data-link="${href}">${it.u}</a>${com}</div>`
}

function buildExtraSegments(
  brandKey: BrandKey,
  version: string,
  mix: Record<string, boolean>,
  customMessage: string,
  customLinks: LinkItem[],
): Seg[] {
  const extra: Seg[] = []
  MIX.forEach((m) => {
    if (mix[m.id]) extra.push(...m.build())
  })
  if (brandKey === 'general' && version === 'campaign') {
    const topIndex = extra.findIndex((seg) => seg.t === 'lh' && seg.h === '[TOP PRODUCT WITH HIGHEST COMMISION]')
    if (topIndex >= 0) extra.splice(topIndex, 1)
  }
  if (customLinks.length) extra.push({ t: 'lh', h: 'Additional campaign links', x: customLinks })
  const result: Seg[] = []
  if (extra.length) result.push(SP(), ...(extra as Seg[]), SP())
  if (customMessage.trim()) result.push(...(customMessage.trim().split(/\r?\n/).filter(Boolean).map(P) as Seg[]), SP())
  return result
}

function buildSegments(
  brands: Record<string, BrandDef>,
  brandKey: BrandKey,
  version: string,
  mix: Record<string, boolean>,
  customMessage: string,
  customLinks: LinkItem[],
): Seg[] {
  const base = brandKey === 'general' ? GENERAL_VERSIONS[version]() : ((brands[brandKey]?.body?.() ?? []) as Seg[])
  const extra: Seg[] = []
  MIX.forEach((m) => {
    if (mix[m.id]) extra.push(...m.build())
  })
  if (brandKey === 'general' && version === 'campaign') {
    const topIndex = extra.findIndex((seg) => seg.t === 'lh' && seg.h === '[TOP PRODUCT WITH HIGHEST COMMISION]')
    if (topIndex >= 0) extra.splice(topIndex, 1)
  }
  if (customLinks.length) extra.push({ t: 'lh', h: 'Additional campaign links', x: customLinks })
  if (extra.length) {
    const beforeInstructions = base.findIndex((s) => s.t === 'p' && (/^2\./.test(s.x) || /^To get started:/i.test(s.x)))
    const beforeSignoff = base.findIndex((s) => s.t === 'p' && /^Best,/.test(s.x))
    const insertAt = beforeInstructions >= 0 ? beforeInstructions : beforeSignoff >= 0 ? beforeSignoff : base.length
    base.splice(insertAt, 0, SP(), ...(extra as Seg[]), SP())
  }
  if (customMessage.trim()) {
    const lines = customMessage.trim().split(/\r?\n/).filter(Boolean).map(P)
    const beforeInstructions = base.findIndex((s) => s.t === 'p' && (/^2\./.test(s.x) || /^To get started:/i.test(s.x)))
    const beforeSignoff = base.findIndex((s) => s.t === 'p' && /^Best,/.test(s.x))
    const insertAt = beforeInstructions >= 0 ? beforeInstructions : beforeSignoff >= 0 ? beforeSignoff : base.length
    base.splice(insertAt, 0, ...(lines as Seg[]), SP())
  }
  return base
}

async function copyRichHtml(bodyHtml: string) {
  const html = wrapBodyHtml(bodyHtml)
  const text = htmlToPlain(bodyHtml)
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ])
    return true
  } catch {
    return legacyCopyHtml(html)
  }
}

function legacyCopyHtml(html: string): boolean {
  const wrap = document.createElement('div')
  wrap.style.position = 'fixed'
  wrap.style.left = '-10000px'
  wrap.style.top = '0'
  wrap.innerHTML = html
  document.body.appendChild(wrap)
  const range = document.createRange()
  range.selectNodeContents(wrap)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  sel?.removeAllRanges()
  document.body.removeChild(wrap)
  return ok
}

/* ---------- Portal overlay: never clipped by parent overflow ---------- */
function Overlay({
  open,
  onClose,
  children,
  wide,
}: {
  open: boolean
  onClose: () => void
  children: React.ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto p-4 sm:p-8">
      <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative z-10 my-auto w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5`}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function EmailTemplatePage() {
  const [brandKey, setBrandKey] = useState<BrandKey>('general')
  const [version, setVersion] = useState('campaign')
  const [subject, setSubject] = useState('')
  const [mix, setMix] = useState<Record<string, boolean>>({ generalTop: false, generalTrending: false })
  const [customMessage, setCustomMessage] = useState('')
  const [customLinks, setCustomLinks] = useState<LinkItem[]>([])
  const [linkLabel, setLinkLabel] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [linkCommission, setLinkCommission] = useState('')
  const [brandOpen, setBrandOpen] = useState(false)
  const [subjectOpen, setSubjectOpen] = useState(false)
  const [brandQuery, setBrandQuery] = useState('')
  const [extrasOpen, setExtrasOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  const [manageSel, setManageSel] = useState<BrandKey | null>(null)
  const [manageQuery, setManageQuery] = useState('')
  const [manageBodyDraft, setManageBodyDraft] = useState('')
  const [bulkText, setBulkText] = useState('')
  const [editBuf, setEditBuf] = useState<Record<string, { name: string; subjects: string }>>({})
  const [managedBrands, setManagedBrands] = useState<ManagedBrand[]>(() => listManagedBrands())
  const [toast, setToast] = useState<string | null>(null)
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>(() => listSavedTemplates())
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null)
  const [templateName, setTemplateName] = useState('')
  const [saveOpen, setSaveOpen] = useState(false)
  const [pinnedHtml, setPinnedHtml] = useState<string | null>(null)

  const bodyRef = useRef<HTMLDivElement | null>(null)

  const managedByKey = useMemo(() => {
    const map = new Map<string, ManagedBrand>()
    managedBrands.forEach((m) => map.set(m.key, m))
    return map
  }, [managedBrands])

  const brands = useMemo(() => {
    const out: Record<string, BrandDef> = {}
    Object.keys(BRANDS).forEach((k) => {
      const mod = managedByKey.get(k)
      if (mod?.hidden) return
      const b = BRANDS[k]
      out[k] = {
        ...b,
        name: mod?.name || b.name,
        subjects: mod?.subjects && mod.subjects.length ? mod.subjects : b.subjects,
        body: () => (mod?.bodyHtml ? [] : b.body()),
      }
    })
    managedBrands.forEach((m) => {
      if (m.hidden || BRANDS[m.key]) return
      out[m.key] = {
        key: m.key,
        name: m.name || '(untitled)',
        tag: 'Custom brand',
        sub: 'Your own brand — add your copy below.',
        subjects: m.subjects || [],
        body: () => [],
      }
    })
    return out
  }, [managedBrands, managedByKey])

  const allBrandKeys = useMemo(() => Object.keys(brands), [brands])

  const brandDisplayName = (key: BrandKey): string => managedByKey.get(key)?.name || BRANDS[key]?.name || key

  const archivedKeys = useMemo(() => {
    const hidden = new Set(managedBrands.filter((m) => m.hidden).map((m) => m.key))
    return [...Object.keys(BRANDS), ...managedBrands.map((m) => m.key)].filter((k) => hidden.has(k))
  }, [managedBrands])

  const filteredManageKeys = useMemo(() => {
    const q = manageQuery.trim().toLowerCase()
    if (!q) return allBrandKeys
    return allBrandKeys.filter((key) => {
      const n = brandDisplayName(key).toLowerCase()
      const subs = (managedByKey.get(key)?.subjects || BRANDS[key]?.subjects || []).join(' ').toLowerCase()
      return n.includes(q) || subs.includes(q)
    })
  }, [manageQuery, allBrandKeys, managedByKey])

  const bodyPlainFor = (key: BrandKey): string => {
    const mod = managedByKey.get(key)
    if (mod?.bodyHtml) return htmlToPlain(mod.bodyHtml)
    return buildPlainText((BRANDS[key]?.body?.() ?? []) as Seg[])
  }

  const brand = brands[brandKey]
  const managedThis = managedByKey.get(brandKey)
  const hasBodyOverride = !!managedThis?.bodyHtml

  const segments = useMemo(
    () => buildSegments(brands, brandKey, version, mix, customMessage, customLinks),
    [brands, brandKey, version, mix, customMessage, customLinks],
  )

  const baseHtml = useMemo(() => {
    if (hasBodyOverride && managedThis?.bodyHtml) {
      const extras = buildExtraSegments(brandKey, version, mix, customMessage, customLinks)
      return managedThis.bodyHtml + extras.map(segToPreviewHtml).join('')
    }
    return segments.map(segToPreviewHtml).join('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasBodyOverride, managedThis, segments, brandKey, version, mix, customMessage, customLinks])

  // Only this brand's subjects — keeps suggestions short and relevant.
  const subjectOptions = useMemo(() => brand.subjects || [], [brand])

  const effectiveSubject = subject.trim() ? subject.trim() : '(untitled)'
  const brandHasNoBody = brand.body().length === 0
  const emptyBody = !hasBodyOverride && brandHasNoBody && !customMessage.trim() && !customLinks.length

  const filteredBrands = useMemo(() => {
    const q = brandQuery.trim().toLowerCase()
    if (!q) return allBrandKeys
    return allBrandKeys.filter((key) => brands[key].name.toLowerCase().includes(q))
  }, [brandQuery, allBrandKeys, brands])

  useEffect(() => {
    const el = bodyRef.current
    if (!el || pinnedHtml !== null) return
    if (el.innerHTML !== baseHtml) el.innerHTML = baseHtml
  }, [baseHtml, pinnedHtml])

  useEffect(() => {
    if (pinnedHtml === null) return
    const el = bodyRef.current
    if (el && el.innerHTML !== pinnedHtml) el.innerHTML = pinnedHtml
  }, [pinnedHtml])

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 3200)
  }

  const persistManaged = (list: ManagedBrand[]) => {
    setManagedBrands(list)
    saveManagedBrands(list)
  }

  const selectBrand = (key: BrandKey) => {
    setBrandKey(key)
    setMix({ generalTop: false, generalTrending: false })
    setCustomMessage('')
    setCustomLinks([])
    setBrandOpen(false)
    setSubjectOpen(false)
    setBrandQuery('')
    setPinnedHtml(null)
    setActiveTemplateId(null)
  }

  const openManage = () => {
    const buf: Record<string, { name: string; subjects: string }> = {}
    allBrandKeys.forEach((key) => {
      buf[key] = {
        name: brandDisplayName(key),
        subjects: (managedByKey.get(key)?.subjects || BRANDS[key]?.subjects || []).join('\n'),
      }
    })
    setEditBuf(buf)
    const first = allBrandKeys[0] ?? null
    setManageSel(first)
    setManageBodyDraft(first ? bodyPlainFor(first) : '')
    setManageQuery('')
    setBulkText('')
    setManageOpen(true)
  }

  const setBufField = (key: string, field: 'name' | 'subjects', value: string) => {
    setEditBuf((prev) => ({
      ...prev,
      [key]: { ...(prev[key] || { name: '', subjects: '' }), [field]: value },
    }))
  }

  const subjectsFor = (key: string | null): string[] =>
    (key && editBuf[key]?.subjects ? (editBuf[key]!.subjects as string).split(/\r?\n/) : []).filter((s) => s.trim().length > 0)

  const updateSubject = (key: string, idx: number, value: string) => {
    const list = subjectsFor(key)
    list[idx] = value
    setBufField(key, 'subjects', list.join('\n'))
  }

  const addSubject = (key: string) => {
    const list = subjectsFor(key)
    list.push('')
    setBufField(key, 'subjects', list.join('\n'))
  }

  const removeSubject = (key: string, idx: number) => {
    const list = subjectsFor(key)
    list.splice(idx, 1)
    setBufField(key, 'subjects', list.join('\n'))
  }

  const pickManage = (key: BrandKey) => {
    setManageSel(key)
    setEditBuf((prev) => ({
      ...prev,
      [key]: {
        name: brandDisplayName(key),
        subjects: (managedByKey.get(key)?.subjects || BRANDS[key]?.subjects || []).join('\n'),
      },
    }))
    setManageBodyDraft(bodyPlainFor(key))
  }

  const saveSelected = () => {
    const key = manageSel
    if (!key) return
    const mod = editBuf[key]
    const name = mod?.name.trim()
    const subjects = (mod?.subjects ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    const bodyHtml = manageBodyDraft.trim() ? plainToBodyHtml(manageBodyDraft) : undefined
    const next = upsertManagedBrand({
      key,
      ...(name ? { name } : {}),
      ...(subjects.length ? { subjects } : {}),
      ...(bodyHtml ? { bodyHtml } : {}),
    })
    persistManaged(next)
    showToast('Brand saved.')
  }

  const archiveBrand = (key: BrandKey) => {
    const next = setBrandHidden(key, true)
    persistManaged(next)
    if (brandKey === key) selectBrand('general')
    setManageSel(null)
    showToast('Brand archived.')
  }

  const restoreBrand = (key: BrandKey) => {
    const next = setBrandHidden(key, false)
    persistManaged(next)
    setManageSel(key)
    setEditBuf((prev) => ({
      ...prev,
      [key]: {
        name: brandDisplayName(key),
        subjects: (managedByKey.get(key)?.subjects || BRANDS[key]?.subjects || []).join('\n'),
      },
    }))
    setManageBodyDraft(bodyPlainFor(key))
    showToast('Brand restored.')
  }

  const addBulkBrands = () => {
    const parsed = parseBulkBrands(bulkText)
    if (!parsed.length) {
      showToast('Paste at least one brand block (blank-line separated).')
      return
    }
    let next = listManagedBrands()
    parsed.forEach(({ name, subjects }) => {
      const builtIn = Object.keys(BRANDS).find((k) => BRANDS[k].name.toLowerCase() === name.toLowerCase())
      const customExisting = next.find((m) => !BRANDS[m.key] && (m.name ?? '').toLowerCase() === name.toLowerCase())
      if (builtIn) {
        next = upsertManagedBrand({ key: builtIn, subjects, hidden: false })
      } else if (customExisting) {
        next = upsertManagedBrand({ key: customExisting.key, subjects })
      } else {
        next = upsertManagedBrand(makeCustomBrand(name, subjects))
      }
    })
    persistManaged(next)
    setBulkText('')
    setManageQuery(parsed[0].name)
    showToast(`Added ${parsed.length} brand(s).`)
  }

  const saveBodyAsDefault = () => {
    const html = currentBodyHtml()
    if (!html.trim()) {
      showToast('The body is empty — add some content first.')
      return
    }
    const next = upsertManagedBrand({ key: brandKey, bodyHtml: html })
    persistManaged(next)
    setPinnedHtml(html)
    showToast(`Saved as ${brand.name}'s default body.`)
  }

  const addLink = () => {
    const label = linkLabel.trim()
    const url = linkUrl.trim()
    const commission = linkCommission.trim()
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:') throw new Error('https only')
      setCustomLinks((prev) => [
        ...prev,
        { l: label || url, u: parsed.href, ...(commission ? { c: commission.endsWith('%') ? commission : `${commission}%` } : {}) },
      ])
      setLinkLabel('')
      setLinkUrl('')
      setLinkCommission('')
      showToast('Link added to the email.')
    } catch {
      showToast('Enter a valid HTTPS product link first.')
    }
  }

  const doBold = () => {
    const el = bodyRef.current
    if (!el) return
    el.focus()
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand('bold')
  }

  const currentBodyHtml = () => bodyRef.current?.innerHTML ?? baseHtml

  const saveTemplate = () => {
    const name = templateName.trim() || effectiveSubject
    const template: SavedTemplate = {
      id: activeTemplateId ?? makeTemplateId(),
      name,
      subject: effectiveSubject,
      bodyHtml: currentBodyHtml(),
      updatedAt: Date.now(),
    }
    setSavedTemplates(saveSavedTemplate(template))
    setActiveTemplateId(template.id)
    setPinnedHtml(template.bodyHtml)
    setSaveOpen(false)
    showToast(activeTemplateId ? 'Template updated.' : 'Template saved.')
  }

  const loadTemplate = (t: SavedTemplate) => {
    setSubject(t.subject)
    setTemplateName(t.name)
    setPinnedHtml(t.bodyHtml)
    setActiveTemplateId(t.id)
    showToast(`Loaded "${t.name}".`)
  }

  const deleteTemplate = (id: string) => {
    setSavedTemplates(deleteSavedTemplate(id))
    if (activeTemplateId === id) {
      setActiveTemplateId(null)
      setPinnedHtml(null)
    }
    showToast('Template deleted.')
  }

  const copySubject = async () => {
    try {
      await navigator.clipboard.writeText(effectiveSubject)
    } catch {
      // ignore
    }
    showToast('Subject copied.')
  }

  const copyRichAction = async () => {
    const ok = await copyRichHtml(currentBodyHtml())
    showToast(ok ? 'Rich text copied — paste into Outlook (links stay blue & clickable).' : 'Could not copy rich text.')
  }

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      showToast('Link URL copied to clipboard.')
    } catch {
      showToast(url)
    }
  }

  const inputCls =
    'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15'
  const ghostBtn =
    'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-[13px] font-medium text-gray-600 transition hover:border-[#1352BF] hover:text-[#1352BF]'
  const primaryBtn =
    'inline-flex items-center gap-1.5 rounded-lg bg-[#1352BF] px-3 py-2 text-[13px] font-semibold text-white transition hover:bg-[#0A2A6B] disabled:cursor-not-allowed disabled:opacity-50'

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Email template</h1>
          <p className="mt-1 text-sm text-gray-500">Pick a brand, choose a subject, edit the body.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={copySubject} className={ghostBtn}>
            <ClipboardCopy className="h-4 w-4" /> Copy subject
          </button>
          <button type="button" onClick={copyRichAction} disabled={emptyBody} className={primaryBtn}>
            <Copy className="h-4 w-4" /> Copy rich text
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-gray-200 bg-white">
        {/* Toolbar: brand */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-t-xl border-b border-gray-100 px-4 py-2.5">
          {SHORTLIST.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => selectBrand(key)}
              className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${
                brandKey === key ? 'bg-[#1352BF] text-white shadow-sm' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {brands[key].name}
            </button>
          ))}

          <div className="relative">
            <button
              type="button"
              onClick={() => setBrandOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition ${
                brandOpen
                  ? 'border-[#1352BF] text-[#1352BF]'
                  : SHORTLIST.includes(brandKey)
                    ? 'border-gray-200 bg-white text-gray-500 hover:text-gray-700'
                    : 'border-[#1352BF] bg-[#EAF1FF] text-[#0A2A6B]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              {SHORTLIST.includes(brandKey) ? 'All brands' : brand.name}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${brandOpen ? 'rotate-180' : ''}`} />
            </button>
            {brandOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setBrandOpen(false)} />
                <div className="absolute left-0 top-full z-30 mt-1.5 w-64 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                  <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2">
                    <Search className="h-3.5 w-3.5 text-gray-400" />
                    <input
                      autoFocus
                      value={brandQuery}
                      onChange={(e) => setBrandQuery(e.target.value)}
                      placeholder="Search brand…"
                      className="w-full bg-transparent text-sm text-gray-800 outline-none placeholder:text-gray-400"
                    />
                  </div>
                  <div className="max-h-56 overflow-y-auto py-1">
                    {filteredBrands.length === 0 && <div className="px-3 py-2 text-sm text-gray-400">No brands matched.</div>}
                    {filteredBrands.map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => selectBrand(key)}
                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition ${
                          brandKey === key ? 'bg-[#EAF1FF] text-[#0A2A6B]' : 'text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <span>{brands[key].name}</span>
                        {brandKey === key && <Check className="h-4 w-4" />}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => (manageOpen ? setManageOpen(false) : openManage())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 bg-white px-3 py-1.5 text-[13px] font-medium text-gray-500 transition hover:border-[#1352BF] hover:text-[#1352BF]"
          >
            <Plus className="h-3.5 w-3.5" /> Manage brands
          </button>

          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={() => setExtrasOpen(true)} className={ghostBtn}>
              <Plus className="h-3.5 w-3.5" /> Add content
            </button>
          </div>
        </div>

        {/* Subject row */}
        <div className="border-b border-gray-100 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Type the subject line…"
              className={`min-w-[240px] flex-1 ${inputCls}`}
            />

            {subjectOptions.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setSubjectOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-[13px] font-medium text-gray-600 transition hover:border-[#1352BF] hover:text-[#1352BF]"
                >
                  <Sparkles className="h-3.5 w-3.5" /> {subjectOptions.length} saved
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${subjectOpen ? 'rotate-180' : ''}`} />
                </button>
                {subjectOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setSubjectOpen(false)} />
                    <div className="absolute right-0 top-full z-30 mt-1.5 w-[320px] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                      <div className="border-b border-gray-100 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                        Saved subjects for {brand.name}
                      </div>
                      <div className="max-h-64 overflow-y-auto py-1">
                        {subjectOptions.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              setSubject(s)
                              setSubjectOpen(false)
                            }}
                            className={`block w-full px-3 py-2 text-left text-[13px] leading-snug transition ${
                              subject === s ? 'bg-[#EAF1FF] text-[#0A2A6B]' : 'text-gray-600 hover:bg-gray-50'
                            }`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {brandKey === 'general' && (
              <select
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                aria-label="Campaign type"
                className="h-[38px] w-[260px] shrink-0 rounded-lg border border-gray-200 bg-white px-3 text-[13px] text-gray-700 outline-none transition focus:border-[#1352BF] focus:ring-2 focus:ring-[#1352BF]/15"
              >
                {Object.keys(GENERAL_VERSION_LABELS).map((v) => (
                  <option key={v} value={v}>
                    {GENERAL_VERSION_LABELS[v]}
                  </option>
                ))}
              </select>
            )}
          </div>

          {savedTemplates.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-gray-400">Saved templates:</span>
              {savedTemplates.map((t) => (
                <span
                  key={t.id}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                    activeTemplateId === t.id
                      ? 'border-[#1352BF] bg-[#EAF1FF] text-[#0A2A6B]'
                      : 'border-gray-200 bg-white text-gray-500 hover:border-[#1352BF] hover:text-[#1352BF]'
                  }`}
                >
                  <button type="button" onClick={() => loadTemplate(t)} className="max-w-[160px] truncate">
                    {t.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTemplate(t.id)}
                    title="Delete template"
                    aria-label={`Delete ${t.name}`}
                    className="text-gray-400 transition hover:text-red-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-2 px-4 pt-3">
            <div className="truncate text-sm font-semibold text-[#1352BF]">{effectiveSubject}</div>
            <span className="shrink-0 text-[11px] font-medium text-gray-400">Ctrl+B = bold</span>
          </div>
          <div
            ref={bodyRef}
            contentEditable
            suppressContentEditableWarning
            spellCheck={false}
            className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-2 text-sm leading-relaxed text-gray-800 outline-none"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
                e.preventDefault()
                doBold()
              }
            }}
            onClick={(e) => {
              const target = e.target as HTMLElement
              const a = target.closest('a[data-link]') as HTMLAnchorElement | null
              if (a) {
                e.preventDefault()
                void copyLink(a.dataset.link ?? a.href)
              }
            }}
          />
          {emptyBody && <div className="px-4 pb-5 text-sm text-gray-400">No body yet — add a message or links.</div>}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 rounded-b-xl border-t border-gray-100 px-4 py-2.5">
          <span className="text-[11px] font-medium text-gray-400">
            {hasBodyOverride ? 'This brand has a saved custom body' : `Using ${brand.name}'s default body`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={saveBodyAsDefault}
              disabled={emptyBody}
              title="Save the current body as this brand's default"
              className={`${ghostBtn} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <Save className="h-3.5 w-3.5" /> Save body
            </button>
            <button
              type="button"
              onClick={() => setSaveOpen(true)}
              disabled={emptyBody}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1352BF] bg-[#EAF1FF] px-3 py-2 text-[13px] font-medium text-[#0A2A6B] transition hover:bg-[#DCE9FF] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {activeTemplateId ? 'Update template' : 'Save template'}
            </button>
          </div>
        </div>
      </div>

      {/* ---------- Add content overlay ---------- */}
      <Overlay open={extrasOpen} onClose={() => setExtrasOpen(false)}>
        <div className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <div className="text-base font-semibold text-gray-900">Add content</div>
            <p className="mt-0.5 text-sm text-gray-500">Optional extras for this email. Only use what you need.</p>
          </div>
          <button type="button" onClick={() => setExtrasOpen(false)} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600" aria-label="Close">
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto px-5 py-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-400">Product links</div>
          <div className="mt-2 grid grid-cols-1 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-gray-500">Label (optional)</span>
              <input className={inputCls} placeholder="e.g. Official Medicube Bundle" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-gray-500">Link URL (required)</span>
              <input className={inputCls} placeholder="https://…" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-gray-500">Commission (optional)</span>
              <input className={inputCls} placeholder="e.g. 25" value={linkCommission} onChange={(e) => setLinkCommission(e.target.value)} />
            </label>
            <button type="button" onClick={addLink} className={ghostBtn}>
              <Plus className="h-3.5 w-3.5" /> Add link
            </button>
          </div>

          {customLinks.length > 0 && (
            <div className="mt-2 flex flex-col gap-1.5">
              {customLinks.map((link, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs">
                  <span className="truncate text-gray-700">{link.l || link.u}</span>
                  <button
                    type="button"
                    onClick={() => setCustomLinks((prev) => prev.filter((_, j) => j !== i))}
                    className="text-gray-400 transition hover:text-red-600"
                    aria-label="Remove link"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 text-xs font-semibold uppercase tracking-wide text-gray-400">Extra message</div>
          <textarea
            value={customMessage}
            onChange={(e) => setCustomMessage(e.target.value)}
            placeholder="e.g. This offer is valid until Friday…"
            className={`mt-2 min-h-[72px] resize-y ${inputCls}`}
          />

          <div className="mt-5 text-xs font-semibold uppercase tracking-wide text-gray-400">Ready-made blocks</div>
          <div className="mt-2 flex flex-col gap-2">
            {MIX.filter((m) => !(brandKey === 'general' && version === 'campaign' && m.id === 'generalTop')).map((m) => (
              <label key={m.id} className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                <input
                  type="checkbox"
                  checked={!!mix[m.id]}
                  onChange={(e) => setMix((prev) => ({ ...prev, [m.id]: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 accent-[#1352BF]"
                />
                <span className="flex flex-col">
                  <span className="text-[13px] font-medium text-gray-800">
                    {m.id === 'generalTop' ? 'TOP products list (9 brands)' : m.id === 'generalTrending' ? 'Trending flash-sale bundles' : m.label}
                  </span>
                  <span className="text-[11.5px] text-gray-400">
                    {m.id === 'generalTop' ? 'Top performers with commission rates' : m.id === 'generalTrending' ? 'Medicube + Dr Melaxin bundles' : m.desc}
                  </span>
                </span>
              </label>
            ))}
          </div>

          {brandHasNoBody && !hasBodyOverride && (
            <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {brand.name} has no default body yet — write your own above, or switch to General.
            </p>
          )}
        </div>

        <div className="flex justify-end border-t border-gray-100 px-5 py-3">
          <button type="button" onClick={() => setExtrasOpen(false)} className={primaryBtn}>
            Done
          </button>
        </div>
      </Overlay>

      {/* ---------- Manage brands overlay ---------- */}
      <Overlay open={manageOpen} onClose={() => setManageOpen(false)} wide>
        <div className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <div className="text-base font-semibold text-gray-900">Manage brands</div>
            <p className="mt-0.5 text-sm text-gray-500">
              {allBrandKeys.length} active · {archivedKeys.length} archived — search, edit, or paste many at once.
            </p>
          </div>
          <button type="button" onClick={() => setManageOpen(false)} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600" aria-label="Close">
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="flex min-h-[62vh]">
          {/* Left: searchable list */}
          <div className="flex w-56 shrink-0 flex-col border-r border-gray-100">
            <div className="border-b border-gray-100 p-3">
              <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 text-gray-400" />
                <input
                  value={manageQuery}
                  onChange={(e) => setManageQuery(e.target.value)}
                  placeholder="Search brand…"
                  className="w-full bg-transparent text-sm text-gray-800 outline-none placeholder:text-gray-400"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-1">
              {filteredManageKeys.length === 0 && (
                <div className="px-3 py-2 text-sm text-gray-400">No brands matched.</div>
              )}
              {filteredManageKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => pickManage(key)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                    manageSel === key ? 'bg-[#EAF1FF] text-[#0A2A6B]' : 'text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <span className="truncate">{brandDisplayName(key)}</span>
                  {manageSel === key && <ChevronRight className="h-4 w-4 shrink-0" />}
                </button>
              ))}
            </div>

            {archivedKeys.length > 0 && (
              <div className="border-t border-gray-100">
                <div className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                  Archived ({archivedKeys.length})
                </div>
                <div className="max-h-32 overflow-y-auto py-1">
                  {archivedKeys.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => restoreBrand(key)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left"
                    >
                      <span className="truncate text-gray-400 line-through">{brandDisplayName(key)}</span>
                      <span className="shrink-0 text-[11px] font-medium text-[#1352BF]">Restore</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: editor for selected brand */}
          <div className="flex min-w-0 flex-1 flex-col">
            {manageSel ? (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-2.5">
                  <div className="truncate text-sm font-semibold text-gray-800">{brandDisplayName(manageSel)}</div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button type="button" onClick={() => archiveBrand(manageSel)} className={ghostBtn}>
                      <Trash2 className="h-3.5 w-3.5" /> Archive
                    </button>
                    <button type="button" onClick={saveSelected} className={primaryBtn}>
                      <Save className="h-3.5 w-3.5" /> Save changes
                    </button>
                  </div>
                </div>
                <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
                  <label className="block">
                    <span className="text-xs font-medium text-gray-500">Name</span>
                    <input
                      value={editBuf[manageSel]?.name ?? ''}
                      onChange={(e) => setBufField(manageSel, 'name', e.target.value)}
                      className={`mt-1 ${inputCls}`}
                    />
                  </label>
                  <label className="block">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-gray-500">Subjects</span>
                      <button
                        type="button"
                        onClick={() => addSubject(manageSel)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1352BF] hover:text-[#0A2A6B]"
                      >
                        <Plus className="h-3 w-3" /> Add subject
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-gray-400">Subjects → you can fill up these subjects.</p>
                    <div className="mt-2 flex flex-col gap-2">
                      {subjectsFor(manageSel).map((s, i) => (
                        <div key={i} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5">
                          <input
                            value={s}
                            onChange={(e) => updateSubject(manageSel, i, e.target.value)}
                            placeholder={`Subject ${i + 1}`}
                            className={`flex-1 bg-transparent text-[13px] text-gray-800 outline-none placeholder:text-gray-400`}
                          />
                          <button
                            type="button"
                            onClick={() => removeSubject(manageSel, i)}
                            className="shrink-0 text-gray-400 transition hover:text-red-600"
                            aria-label={`Remove subject ${i + 1}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      {subjectsFor(manageSel).length === 0 && (
                        <div className="rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs text-gray-400">
                          No subjects yet — click "Add subject" to start.
                        </div>
                      )}
                    </div>
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-gray-500">Default body (plain text — pasted URLs stay clickable)</span>
                    <textarea
                      value={manageBodyDraft}
                      onChange={(e) => setManageBodyDraft(e.target.value)}
                      rows={9}
                      className={`mt-1 resize-y ${inputCls}`}
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-gray-400">
                Select a brand on the left to edit its name, subjects, and default body.
              </div>
            )}
          </div>
        </div>

        {/* Bulk add */}
        <div className="border-t border-gray-100 px-5 py-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-400">Add many at once</div>
          <textarea
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            rows={4}
            placeholder={'One brand per block, blank-line separated:\n\nCentellian24\nCOMMISSION 34% higher above standard\nBlack Friday exclusive creator offer\n\nNeuro Gum\nUPDATE YOUR COMMISSION NOW'}
            className={`mt-2 resize-y ${inputCls}`}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-[11px] font-medium text-gray-400">{parseBulkBrands(bulkText).length} brand(s) ready</span>
            <button type="button" onClick={addBulkBrands} disabled={!bulkText.trim()} className={`${primaryBtn} disabled:cursor-not-allowed disabled:opacity-50`}>
              <Plus className="h-3.5 w-3.5" /> Add brands
            </button>
          </div>
        </div>

        <div className="flex justify-end border-t border-gray-100 px-5 py-3">
          <button type="button" onClick={() => setManageOpen(false)} className={primaryBtn}>
            Done
          </button>
        </div>
      </Overlay>

      {/* ---------- Save template overlay ---------- */}
      <Overlay open={saveOpen} onClose={() => setSaveOpen(false)}>
        <div className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <div className="text-base font-semibold text-gray-900">{activeTemplateId ? 'Update template' : 'Save template'}</div>
            <p className="mt-0.5 text-sm text-gray-500">Saves this subject and body in your browser.</p>
          </div>
          <button type="button" onClick={() => setSaveOpen(false)} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600" aria-label="Close">
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
        <div className="px-5 py-4">
          <label className="block text-xs font-medium text-gray-500">Template name</label>
          <input
            autoFocus
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            placeholder={effectiveSubject}
            className={`mt-1 ${inputCls}`}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                saveTemplate()
              }
            }}
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">
          <button type="button" onClick={() => setSaveOpen(false)} className={ghostBtn}>
            Cancel
          </button>
          <button type="button" onClick={saveTemplate} disabled={emptyBody} className={primaryBtn}>
            <Save className="h-4 w-4" /> {activeTemplateId ? 'Update' : 'Save'}
          </button>
        </div>
      </Overlay>

      {/* Toast */}
      <div
        className={`fixed bottom-8 left-1/2 z-[120] -translate-x-1/2 rounded-xl bg-gray-900 px-5 py-3 text-[13px] font-medium text-white shadow-lg transition-all duration-300 ${
          toast ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0 pointer-events-none'
        }`}
      >
        {toast}
      </div>
    </div>
  )
}
