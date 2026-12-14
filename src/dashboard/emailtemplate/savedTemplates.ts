/**
 * Saved templates — stored in the browser (localStorage).
 *
 * A saved template is a full snapshot of the email at the moment you save it:
 * subject + the exact body HTML (including any bold/formatting you applied).
 * This is why you never have to re-apply bold: loading a saved template
 * restores it exactly as you left it.
 *
 * No server/database: this is per-browser. Perfect for personal use.
 */

export interface SavedTemplate {
  id: string
  name: string
  subject: string
  bodyHtml: string
  updatedAt: number
}

const STORAGE_KEY = 'coh.savedTemplates'

function readAll(): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SavedTemplate[]) : []
  } catch {
    return []
  }
}

function writeAll(list: SavedTemplate[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // storage unavailable or full — ignore
  }
}

export function listSavedTemplates(): SavedTemplate[] {
  return readAll().sort((a, b) => b.updatedAt - a.updatedAt)
}

export function saveSavedTemplate(template: SavedTemplate): SavedTemplate[] {
  const list = readAll().filter((t) => t.id !== template.id)
  list.push(template)
  writeAll(list)
  return listSavedTemplates()
}

export function deleteSavedTemplate(id: string): SavedTemplate[] {
  writeAll(readAll().filter((t) => t.id !== id))
  return listSavedTemplates()
}

export function makeTemplateId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}
