/**
 * Managed brands — user-editable brand data stored in the browser (localStorage).
 *
 * This layer sits on top of the built-in brands (composerData.ts). For each brand
 * you can override its name, subjects, and default body, or hide it entirely
 * (e.g. when you stop partnering with that brand). Custom brands you add are
 * also stored here with a `custom_` key.
 *
 * The built-in code is never touched — these are just overrides merged on top.
 */

export interface ManagedBrand {
  /** Brand key. Matches a built-in key (e.g. "medicube") or "custom_..." for new ones. */
  key: string
  /** Override display name. */
  name?: string
  /** Override subject lines. */
  subjects?: string[]
  /** Override default email body (HTML). */
  bodyHtml?: string
  /** Hide this brand from the picker (e.g. no longer partnering). */
  hidden?: boolean
}

const STORAGE_KEY = 'coh.managedBrands'

function normalize(m: unknown): ManagedBrand | null {
  if (!m || typeof m !== 'object') return null
  const rec = m as Record<string, unknown>
  const key = typeof rec.key === 'string' && rec.key ? rec.key : ''
  if (!key) return null
  const out: ManagedBrand = { key }
  if (typeof rec.name === 'string' && rec.name.trim()) out.name = rec.name.trim()
  if (Array.isArray(rec.subjects)) {
    out.subjects = rec.subjects.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
  }
  if (typeof rec.bodyHtml === 'string' && rec.bodyHtml.trim()) out.bodyHtml = rec.bodyHtml
  if (rec.hidden === true) out.hidden = true
  return out
}

export function listManagedBrands(): ManagedBrand[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map(normalize).filter((b): b is ManagedBrand => b !== null)
  } catch {
    return []
  }
}

export function saveManagedBrands(list: ManagedBrand[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // ignore quota/private-mode errors
  }
}

export function upsertManagedBrand(brand: ManagedBrand): ManagedBrand[] {
  const list = listManagedBrands()
  const clean = normalize(brand)
  if (!clean) return list
  const i = list.findIndex((m) => m.key === clean.key)
  if (i >= 0) {
    list[i] = { ...list[i], ...clean }
  } else {
    list.push(clean)
  }
  return list
}

export function makeCustomBrand(name: string, subjects: string[]): ManagedBrand {
  return {
    key: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    subjects,
  }
}

/**
 * Archive (hidden = true) or restore (hidden removed) a brand without deleting
 * its stored data. Archived brands disappear from the picker but stay findable
 * and restorable in the manager.
 */
export function setBrandHidden(key: string, hidden: boolean): ManagedBrand[] {
  const list = listManagedBrands()
  const i = list.findIndex((m) => m.key === key)
  if (i >= 0) {
    if (hidden) {
      list[i].hidden = true
    } else {
      delete list[i].hidden
    }
  } else {
    list.push({ key, hidden })
  }
  return list
}
