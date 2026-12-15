import { readFileSync, writeFileSync } from 'node:fs'

const image = JSON.parse(readFileSync('.tools/cloudflare-image.json', 'utf8'))
const account = 'eb6cf93ef06f8f01a1b07c9a9f8c8573'
if (!new RegExp(`^registry\\.cloudflare\\.com/${account}/personalizedemailreachout@sha256:[a-f0-9]{64}$`).test(image.image)) {
  throw new Error('Unexpected release image or account')
}
const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'))
config.account_id = account
config.containers[0].images.base = { image: image.image }
writeFileSync('wrangler.production.jsonc', JSON.stringify(config, null, 2) + '\n')
writeFileSync('cloudflare/release.json', JSON.stringify({ sourceCommit: image.tag, image: image.image }, null, 2) + '\n')
console.log('Pinned the tested image in wrangler.production.jsonc')
