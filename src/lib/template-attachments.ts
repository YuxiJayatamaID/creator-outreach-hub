/**
 * Upload a file as a template attachment into Supabase Storage
 * (`outreach-attachments`, public bucket) and return a persisted reference.
 *
 * In the dummy/demo build (no Supabase configured) we fall back to a local
 * data-URL so the flow can still be exercised offline.
 *
 * Dedupe: each file is content-hashed (SHA-256). If an identical file already
 * exists in `opts.existing`, we reuse that attachment instead of uploading a
 * new copy — so re-adding the same image across templates doesn't waste storage.
 *
 * Naming: when `opts.defaultName` is provided (e.g. the name of an attachment
 * already in the same template/folder), new uploads adopt it instead of the
 * original file name — so attachments in a folder share a consistent display
 * name.
 */
import { getSupabaseClient } from './supabase'
import type { TemplateAttachment } from '../types/outreach'

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'))
    reader.readAsDataURL(file)
  })
}

async function fileHash(file: File): Promise<string | undefined> {
  try {
    const buf = await file.arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', buf)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return undefined
  }
}

/** Max template attachment size (5 MB), matching the composer's cap. */
export const MAX_TEMPLATE_ATTACHMENT_BYTES = 5 * 1024 * 1024

export async function uploadTemplateAttachment(
  file: File,
  opts?: { existing?: TemplateAttachment[]; defaultName?: string },
): Promise<TemplateAttachment> {
  if (file.size > MAX_TEMPLATE_ATTACHMENT_BYTES) {
    throw new Error('File is too large (max 5 MB).')
  }
  const mime = file.type || 'application/octet-stream'
  const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin'
  const displayName = opts?.defaultName?.trim() || file.name

  const hash = await fileHash(file)

  // Reuse an identical attachment we already have (same content hash).
  if (hash && opts?.existing?.length) {
    const dup = opts.existing.find((a) => a.hash === hash)
    if (dup) return { ...dup, name: dup.name || displayName }
  }

  if (!import.meta.env.VITE_SUPABASE_URL) {
    const dataUrl = await readAsDataURL(file)
    return { name: displayName, mime, url: dataUrl, hash }
  }

  const client = getSupabaseClient()
  const { data: userData } = await client.auth.getUser()
  const uid = userData.user?.id ?? 'anon'
  const path = `${uid}/templates/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error } = await client.storage.from('outreach-attachments').upload(path, file, {
    contentType: mime,
    upsert: false,
  })
  if (error) throw error
  const url = client.storage.from('outreach-attachments').getPublicUrl(path).data.publicUrl
  return { name: displayName, mime, url, hash }
}
