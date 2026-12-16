// Private backend RPC. Values are encrypted by Rust before reaching storage.
// This namespace never reads or writes the legacy Supabase/Power Automate outbox.
const ROOT = 'graph-v1:'
const MAX_VALUE = 65_536
export const STORE_PATH = '/__outreach_graph_store'

function authorized(actual, expected) {
  if (!/^[A-Za-z0-9_-]{64}$/.test(expected || '') || actual?.length !== 64) return false
  let difference = 0
  for (let i = 0; i < 64; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i)
  return difference === 0
}
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const validKey = key => typeof key === 'string' && /^(token|draft|send):[A-Za-z0-9:_-]{16,220}$/.test(key)

export async function graphStoreRequest(request, env, storage) {
  if (request.method !== 'POST' || !authorized(request.headers.get('x-outreach-store-key'), env.OUTLOOK_GRAPH_STORE_KEY)) return json({ error: 'not_found' }, 404)
  if (Number(request.headers.get('content-length') || 0) > 100_000) return json({ error: 'too_large' }, 413)
  let input
  try { const raw = await request.text(); if (raw.length > 100_000) return json({ error: 'too_large' }, 413); input = JSON.parse(raw) } catch { return json({ error: 'invalid_request' }, 400) }
  const { op, key, prefix, value, expiresAt } = input || {}
  if (op === 'list') {
    if (typeof prefix !== 'string' || !/^draft:[a-f0-9]{64}:$/.test(prefix)) return json({ error: 'invalid_request' }, 400)
    const rows = await storage.list({ prefix: ROOT + prefix, limit: 100, reverse: true })
    return json({ values: [...rows.values()].filter(row => row.expiresAt > Date.now()).map(row => row.value) })
  }
  if (!validKey(key)) return json({ error: 'invalid_request' }, 400)
  if (op === 'get') {
    const row = await storage.get(ROOT + key)
    if (row && row.expiresAt <= Date.now()) await storage.delete(ROOT + key)
    return json({ value: row?.expiresAt > Date.now() ? row.value : null })
  }
  if (op === 'delete') { await storage.delete(ROOT + key); return json({ ok: true }) }
  if (!['put', 'claim'].includes(op) || typeof value !== 'string' || value.length > MAX_VALUE || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 31 * 86400000) return json({ error: 'invalid_request' }, 400)
  const claimed = await storage.transaction(async tx => {
    if (op === 'claim' && await tx.get(ROOT + key)) return false
    await tx.put(ROOT + key, { value, expiresAt })
    return true
  })
  const alarm = await storage.getAlarm()
  if (alarm === null || expiresAt < alarm) await storage.setAlarm(expiresAt)
  return json({ claimed, ok: true })
}

export async function expireGraphRecords(storage) {
  const cursorKey = 'graph-gc-v1'
  const cursor = await storage.get(cursorKey)
  const rows = await storage.list({ prefix: ROOT, limit: 500, ...(typeof cursor === 'string' ? { startAfter: cursor } : {}) })
  let next = Infinity
  for (const [key, row] of rows) {
    if (row.expiresAt <= Date.now()) await storage.delete(key)
    else next = Math.min(next, row.expiresAt)
  }
  if (rows.size === 500) {
    await storage.put(cursorKey, [...rows.keys()].at(-1))
    next = Math.min(next, Date.now() + 60_000)
  } else {
    await storage.delete(cursorKey)
    // A new pass also covers records created before the previous cursor.
    if (cursor) next = Math.min(next, Date.now() + 60_000)
  }
  if (Number.isFinite(next)) await storage.setAlarm(next)
}
