# Verified Cloudflare deployment

- URL: https://personalizedemailreachout.yuxijayatama-operational.workers.dev
- Verified date: 2026-12-14
- Worker version: `450267df-172e-4f1b-949d-f67eb2ff33c9`
- Image source commit: `ae5394e4f9bc369dc6b17a212faf788928fd93fc`
- Image build and smoke-test run: https://github.com/YuxiJayatamaID/personalizedemailreachout/actions/runs/49256364677
- Pinned image: see `release.json` and `../wrangler.production.jsonc`.

The deployed image was built and tested in GitHub Actions, downloaded locally,
and uploaded to the Cloudflare managed registry. Cloudflare credentials were
not provided to GitHub Actions. The Worker adapter forwards to the Rust server.

Live verification:

- `/api/health`: HTTP 200, `backend=rust`, `ok=true`, `readOnly=true`,
  `supabaseConfigured=false`.
- `/` and `/inbox`: HTTP 200 HTML SPA.
- `/api/unknown`: HTTP 404 JSON.
- Browser: the demo Overview and Inbox render without console errors; the
  demo reply rate is 100% (3/3 contacted creators replied); searching Alice
  shows only Alice's conversation.

This is a public demo deployment with a running Rust backend, not a configured
live Supabase service. Supabase frontend build variables and matching server
bindings remain unset. Live login, AI drafting, attachment uploads to Supabase
and outbound email delivery are not enabled or verified. No production data
was modified or email sent during deployment verification.
