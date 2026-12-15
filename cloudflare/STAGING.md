# Creator Outreach Hub staging

- URL: https://creator-outreach-hub-staging.yuxijayatama-operational.workers.dev
- Verified date: 2026-12-15.
- Worker: `creator-outreach-hub-staging`.
- Worker version: `b1045bfb-98fd-4074-9829-c9b7d94efb9a`.
- Configuration: `../wrangler.staging.jsonc`.
- Image source commit: `9227d6f3fa4384b2d3708216505082e257ae5235`.
- Image CI: https://github.com/YuxiJayatamaID/creator-outreach-hub/actions/runs/49275106335

Staging reuses the tested Rust/React image by digest and has its own Worker,
Durable Object namespace and secret bindings. The existing primary deployment
was not redeployed. Staging is read-only, starts one lite container on demand
and stops it after 60 seconds of inactivity. Usage uses the existing Cloudflare
account's container billing.

The staging adapter adds a visible STAGING banner to HTML, an
`X-Outreach-Environment: staging` header, `Cache-Control: no-store`, and an
`X-Robots-Tag: noindex, nofollow` header. Noindex discourages search indexing;
it is not access control. Staging currently contains the public demo only.

## Deploy

Install the deployment dependencies with `npm --prefix cloudflare ci`, then:

```sh
npm --prefix cloudflare run check:staging
npm run deploy:cloudflare:staging
```

The staging config pins its image independently from the primary config.
To test a newer image, update only the staging reference first and verify it.
`pin-image.mjs` continues to target the primary release; do not use it as a
staging deploy command. Pushes to main run checks, not automatic deployment.

## Verified live

- `/` and `/inbox`: HTTP 200, SPA HTML, staging banner and noindex header.
- `/api/health`: HTTP 200, Rust, read-only, Supabase and Entra unconfigured.
- `/api/auth/config`: HTTP 200, Microsoft Entra provider, `configured:false`,
  `dataConnected:false`.
- `/api/auth/me` and `/api/auth/microsoft`: HTTP 503 `entra_not_configured`.
- `/api/supabase/rest/v1/outreach_threads`: HTTP 503 `supabase_not_configured`.
- Unknown API: HTTP 404 JSON.
- Every staging response checked had the staging environment header.
- Staging Worker secret list was empty; no primary credentials were copied.
- Primary health remained HTTP 200 and did not carry the staging header.

Microsoft login, PIC isolation, company data and email sending have not been
activated or tested on staging. IT setup and the Helmi pilot use the staging
callback documented in [the Entra guide](../docs/ENTRA_LAUNCH.md). Do not copy
production data, mailbox credentials or source snapshots for a demo test.
