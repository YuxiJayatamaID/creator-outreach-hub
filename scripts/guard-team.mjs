import { readdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = new URL('../preview-dist/', import.meta.url)
const files = await readdir(dir, { recursive: true, withFileTypes: true })
let sample = false
for (const file of files) {
  if (file.isDirectory()) continue
  assert.ok(
    file.isFile() && /^(?:index\.html|_headers|[\w-]+\.(?:css|js))$/.test(file.name),
    'Unexpected public asset',
  )
  const text = await readFile(file.parentPath + '/' + file.name, 'utf8')
  if (file.name.endsWith('.js')) {
    assert.doesNotMatch(
      text,
      /\/api\/|supabase\.co|graph\.microsoft|\.workers\.dev|usee-media\.com|api\.groq|api\.openai|@outlook\.com/i,
    )
    sample ||= text.includes('@example.invalid')
  }
}
assert.ok(sample, 'No synthetic fixtures found')
await writeFile(
  new URL('_headers', dir),
  `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data:; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store
`,
)
console.log('Synthetic preview verified')
