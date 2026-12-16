import test from 'node:test'
import assert from 'node:assert/strict'
import { graphStoreRequest, expireGraphRecords, STORE_PATH } from './graph-store.js'
const env = { OUTLOOK_GRAPH_STORE_KEY: 'k'.repeat(64) }
class Storage {
  records = new Map(); alarm = null; queue = Promise.resolve()
  async get(key) { return this.records.get(key) }
  async put(key, value) { this.records.set(key, value) }
  async delete(key) { return this.records.delete(key) }
  async list({ prefix, limit, reverse, startAfter }) { let rows = [...this.records].filter(([k]) => k.startsWith(prefix) && (!startAfter || k > startAfter)).sort(([a], [b]) => a.localeCompare(b)); if (reverse) rows.reverse(); return new Map(rows.slice(0, limit)) }
  async getAlarm() { return this.alarm }
  async setAlarm(at) { this.alarm = at }
  async transaction(fn) { const prior = this.queue; let release; this.queue = new Promise(r => { release = r }); await prior; try { return await fn(this) } finally { release() } }
}
const call = (storage, body, key = env.OUTLOOK_GRAPH_STORE_KEY) => graphStoreRequest(new Request('https://example.invalid' + STORE_PATH, { method: 'POST', headers: { 'content-type': 'application/json', 'x-outreach-store-key': key }, body: JSON.stringify(body) }), env, storage)
const input = (op = 'put') => ({ op, key: 'token:' + 'a'.repeat(32), value: 'encrypted-not-a-real-token', expiresAt: Date.now() + 60_000 })
test('private store rejects unauthenticated callers and legacy keys', async () => {
  const storage = new Storage()
  assert.equal((await call(storage, input(), 'wrong')).status, 404)
  assert.equal((await call(storage, { ...input(), key: 'outreach_outbox' })).status, 400)
  assert.equal(storage.records.size, 0)
})
test('ciphertext survives storage without exposing another namespace', async () => {
  const storage = new Storage(); await storage.put('legacy-queue', { untouched: true })
  assert.equal((await call(storage, input())).status, 200)
  assert.deepEqual(await (await call(storage, { op: 'get', key: input().key })).json(), { value: input().value })
  assert.deepEqual(await storage.get('legacy-queue'), { untouched: true })
})
test('concurrent durable claims admit exactly one send', async () => {
  const storage = new Storage()
  const payload = { ...input('claim'), key: 'send:' + 'a'.repeat(64) + ':draft-one-1234567890' }
  const results = await Promise.all([call(storage, payload), call(storage, payload)])
  assert.equal((await Promise.all(results.map(r => r.json()))).filter(r => r.claimed).length, 1)
})
test('draft listing is constrained to an exact actor prefix', async () => {
  const storage = new Storage(); const at = Date.now() + 60_000
  await call(storage, { op: 'put', key: 'draft:' + 'a'.repeat(64) + ':1234567890123-aaaaaaaa', value: 'encrypted-A', expiresAt: at })
  await call(storage, { op: 'put', key: 'draft:' + 'b'.repeat(64) + ':1234567890123-bbbbbbbb', value: 'encrypted-B', expiresAt: at })
  assert.deepEqual(await (await call(storage, { op: 'list', prefix: 'draft:' + 'a'.repeat(64) + ':' })).json(), { values: ['encrypted-A'] })
  assert.equal((await call(storage, { op: 'list', prefix: 'draft:' })).status, 400)
})
test('expired tokens are erased without touching a legacy record', async () => {
  const storage = new Storage()
  await storage.put('graph-v1:token:' + 'a'.repeat(32), { value: 'expired', expiresAt: Date.now() - 1 })
  await storage.put('legacy-queue', { untouched: true })
  await expireGraphRecords(storage)
  assert.equal(storage.records.size, 1)
  assert.deepEqual(await storage.get('legacy-queue'), { untouched: true })
})
test('expiry advances past a large draft prefix to reach expired tokens', async () => {
  const storage = new Storage()
  for (let i = 0; i < 501; i++) await storage.put('graph-v1:draft:' + String(i).padStart(8, '0'), { value: 'encrypted', expiresAt: Date.now() + 3600000 })
  await storage.put('graph-v1:token:expired', { value: 'expired', expiresAt: Date.now() - 1 })
  await expireGraphRecords(storage)
  await expireGraphRecords(storage)
  assert.equal(await storage.get('graph-v1:token:expired'), undefined)
})
