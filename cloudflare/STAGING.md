# Creator Outreach Hub staging

- Latest Worker version: `4f5f16ca-ef6a-45a1-8644-b1caabdc8d1a`.
- Latest image source: `85c3b41d0cf4fcfbd9b39e94358044e569988bf0`.
- Tested image build: https://github.com/YuxiJayatamaID/creator-outreach-hub/actions/runs/49778495867

The reply UI now opens incoming mail explicitly from Inbox, shows a prominent
reply action and inline editor, then uses the existing separate approval step.
A Sent Items action and recipient/sent-time display help users match a submission
against their actual Outlook mailbox. These controls do not certify delivery.
The change adds no Graph permission or source-data mutation. See the
[reply walkthrough](../docs/OUTLOOK_GRAPH.md#reply-steps-in-the-pilot-ui).

The direct Outlook pilot uses delegated Graph permissions and a separate
encrypted draft/send store; see [the Graph guide](../docs/OUTLOOK_GRAPH.md).
Its banner asks users to check recipients/content before sending. The legacy
Supabase source remains protected by its independent read-only setting.

The current image is pinned in [`wrangler.staging.jsonc`](../wrangler.staging.jsonc).
For Microsoft sign-in and the scoped read connection, use
[the Entra guide](../docs/ENTRA_LAUNCH.md) and
[the read API guide](../docs/USEE_READER_API.md). Server configuration and real
pilot acceptance are verified separately; a health flag alone is not proof of a
successful source read. Private connection details remain in the local handover.

The staging banner describes the active pilot mode. The primary deployment is not
part of this staging rollout. The release below records the initial demo launch;
its configuration flags and connection status are a historical snapshot.

## Initial demo release

- URL: https://creator-outreach-hub-staging.yuxijayatama-operational.workers.dev
- Verified date: 2026-12-15.
- Worker: `creator-outreach-hub-staging`.
- Worker version: `552e3d03-22c4-47be-bb20-25e442d00e83`.
- Configuration: `../wrangler.staging.jsonc`.
- Image source commit: `909c5e0cfeecc37b8da7be4298a9b6dbf18ecbf1`.
- Image CI: https://github.com/YuxiJayatamaID/creator-outreach-hub/actions/runs/49490517197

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
- `/api/health`: HTTP 200, Rust, read-only, Supabase and Entra unconfigured;
  `companyReaderConfigured:false` confirms the new reader is present but has no
  installed connection credential.
- `/api/auth/config`: HTTP 200, Microsoft Entra provider, `configured:false`,
  `dataConnected:false`.
- `/api/auth/me` and `/api/auth/microsoft`: HTTP 503 `entra_not_configured`.
- `/api/company/mailboxes` and `/api/company/messages`: HTTP 503
  `entra_not_configured`, with no company data returned before login is ready.
- `/api/supabase/rest/v1/outreach_threads`: HTTP 503 `supabase_not_configured`.
- Unknown API: HTTP 404 JSON.
- Every staging response checked had the staging environment header.
- Staging Worker secret list was empty; no primary credentials were copied.
- Primary health remained HTTP 200 and did not carry the staging header.

The reader image passed 214 frontend tests, Rust checks and the isolated
PostgreSQL PIC/RLS tests. Those fixtures verify cross-PIC denial, mailbox-scoped
conversation IDs, inactive members, reassignment, attempted writes and an
unchanged synthetic delivery queue. No access SQL was applied to production.

Real Microsoft login, real company-data PIC isolation and email sending have
not been activated or tested on staging. IT setup and the Helmi pilot use the staging
callback documented in [the Entra guide](../docs/ENTRA_LAUNCH.md). Do not copy
production data, mailbox credentials or source snapshots for a demo test.
Install the dedicated read-only connection through
[the reader handover](../docs/USEE_EMAIL_READER.md) before live email testing.
