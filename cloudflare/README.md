# Cloudflare deployment

This deploys the existing Linux Rust server and built React application together
using Cloudflare Containers. It requires an existing Workers Paid account and a
Docker-capable build environment. It is not a static Pages-only deployment.

The deployment is named `personalizedemailreachout`. Its default configuration
uses one `lite` container, stops it after 60 seconds of inactivity, and keeps
the application read-only. Container usage is billed by Cloudflare; the
configuration does not activate or upgrade a paid subscription automatically.

## Configuration

For the separate test environment, use [the staging instructions](STAGING.md)
and `wrangler.staging.jsonc`. Its deploy command targets only staging:
`npm run deploy:cloudflare:staging`.

Install the isolated deployment tools (`npm --prefix cloudflare ci`) and use
`node cloudflare/node_modules/wrangler/bin/wrangler.js whoami` to verify the intended account. In `wrangler.jsonc`, set
the two public frontend build arguments in `containers[0].images.base.build_vars` if using
live Supabase. Only the public URL and anon/publishable key belong there.
Leave them empty to deploy the browser-only demo.

Set matching server environment bindings using `wrangler secret put
SUPABASE_URL` and `wrangler secret put SUPABASE_ANON_KEY`. Never use a
service-role key. The Worker passes them into the container at startup.
`MONITOR_API_URL` is optional. Configure `HUB_READ_ONLY=false` only for an
explicitly intended writable deployment. Secrets and configuration changes
require a container rollout/restart before already-running containers see them.

## Deploy

With Docker running, from the repository root:

```sh
npm --prefix cloudflare run deploy:source
```

Alternatively, connect the repository/branch to a Cloudflare Workers Builds
project named `personalizedemailreachout`, with deploy command
`npm --prefix cloudflare ci && npm --prefix cloudflare run deploy:source`. Workers Builds provides Docker for the image build.
Keep feature-branch deploys on a separate preview Worker; do not configure
feature branches to deploy over an existing production Worker.

After deployment, wait for container provisioning and verify the actual
returned URL: `/api/health` must identify `backend: rust`, `/` and `/inbox`
must render the SPA, and unknown `/api/*` paths must return JSON 404. A working
demo is not evidence of live Supabase login, AI drafting or email delivery.

## Deploy the tested CI image without local Docker

The `container` CI job exports its smoke-tested image as `outreach-linux-image`.
Download that artifact from the successful run for the intended commit, extract
`outreach-image.tar.gz` into `.tools/container-image`, then run:

```sh
node cloudflare/push-image.mjs .tools/container-image <full-commit-sha>
node cloudflare/pin-image.mjs
npm run deploy:cloudflare
```

The uploader obtains a 15-minute registry credential through the locally
authenticated Wrangler session. Credentials stay on this machine and are not
provided to GitHub Actions. The resulting `wrangler.production.jsonc` pins the
registry image by its SHA-256 digest and pins the Cloudflare account. Keep
`cloudflare/release.json` with it to identify the source commit. Review these
non-secret release files before publishing. The source configuration remains
available as `wrangler.jsonc` for Docker-based builds. Workers Builds should use
`npm --prefix cloudflare run deploy:source` when rebuilding the image from source.

References: https://developers.cloudflare.com/containers/get-started/ and
https://developers.cloudflare.com/containers/guides/deploy/
