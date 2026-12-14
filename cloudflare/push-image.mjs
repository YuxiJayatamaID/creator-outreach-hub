// Upload the tested Docker archive from CI using OCI Distribution HTTP APIs.
// Cloudflare credentials remain local and are never passed to GitHub Actions.
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'

const [directory, tag] = process.argv.slice(2)
if (!directory || !/^[a-f0-9]{7,40}$/.test(tag || '')) throw new Error('Usage: node cloudflare/push-image.mjs <extracted-docker-archive> <commit-sha>')
const base = resolve(directory)
const read = (file) => {
  const path = resolve(base, file)
  if (!path.startsWith(base + sep)) throw new Error('Archive path outside image directory')
  return readFileSync(path)
}
const manifest = JSON.parse(read('manifest.json'))
if (manifest.length !== 1) throw new Error('Expected exactly one tested image')
const digest = (body) => 'sha256:' + createHash('sha256').update(body).digest('hex')
const cli = ['cloudflare/node_modules/wrangler/bin/wrangler.js', 'node_modules/wrangler/bin/wrangler.js'].find(existsSync)
if (!cli) throw new Error('Install Cloudflare deployment dependencies first')
let credentials
try {
  const output = execFileSync(process.execPath, [cli, 'containers', 'registries', 'credentials', 'registry.cloudflare.com', '--push', '--pull', '--expiration-minutes', '15', '--json'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOG_PATH: resolve('.tools/wrangler-logs') },
  })
  credentials = JSON.parse(output.slice(output.indexOf('{')))
} catch {
  throw new Error('Unable to obtain temporary Cloudflare registry credentials')
}
const account = 'eb6cf93ef06f8f01a1b07c9a9f8c8573'
if (credentials.account_id !== account || credentials.registry_host !== 'registry.cloudflare.com') throw new Error('Cloudflare account or registry mismatch')
const origin = 'https://registry.cloudflare.com'
const repository = `${account}/personalizedemailreachout`
const root = `${origin}/v2/${repository}`
let authorization = `Bearer ${credentials.password}`
async function request(url, init = {}) {
  if (new URL(url).origin !== origin) throw new Error('Registry URL left the approved Cloudflare origin')
  let response = await fetch(url, { ...init, redirect: 'manual', headers: { ...init.headers, Authorization: authorization } })
  if (response.status === 401 && authorization.startsWith('Bearer ')) {
    authorization = 'Basic ' + Buffer.from(`${credentials.username}:${credentials.password}`).toString('base64')
    response = await fetch(url, { ...init, redirect: 'manual', headers: { ...init.headers, Authorization: authorization } })
  }
  return response
}
async function upload(body) {
  const hash = digest(body)
  const head = await request(`${root}/blobs/${hash}`, { method: 'HEAD' })
  if (head.ok) return { digest: hash, size: body.length }
  if (head.status !== 404) throw new Error(`Registry blob check failed: HTTP ${head.status}`)
  const start = await request(`${root}/blobs/uploads/`, { method: 'POST' })
  if (start.status !== 202) throw new Error(`Registry upload initialization failed: HTTP ${start.status}`)
  const location = start.headers.get('location')
  if (!location) throw new Error('Registry omitted upload location')
  const target = new URL(location, origin)
  target.searchParams.set('digest', hash)
  const done = await request(target.href, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body })
  if (done.status !== 201) throw new Error(`Registry blob upload failed: HTTP ${done.status}`)
  console.log(`Uploaded ${hash} (${body.length} bytes)`)
  return { digest: hash, size: body.length }
}
const config = await upload(read(manifest[0].Config))
const layers = []
for (const file of manifest[0].Layers) {
  const raw = read(file)
  const compressed = raw[0] === 0x1f && raw[1] === 0x8b ? raw : gzipSync(raw)
  layers.push({ mediaType: 'application/vnd.docker.image.rootfs.diff.tar.gzip', ...await upload(compressed) })
}
const imageManifest = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.docker.distribution.manifest.v2+json', config: { mediaType: 'application/vnd.docker.container.image.v1+json', ...config }, layers }))
const result = await request(`${root}/manifests/${tag}`, { method: 'PUT', headers: { 'Content-Type': 'application/vnd.docker.distribution.manifest.v2+json' }, body: imageManifest })
if (result.status !== 201) throw new Error(`Registry manifest upload failed: HTTP ${result.status}`)
const hash = digest(imageManifest)
const image = `registry.cloudflare.com/${repository}@${hash}`
writeFileSync('.tools/cloudflare-image.json', JSON.stringify({ image, tag, digest: hash }, null, 2))
console.log(`Image ready: ${image}`)
