# Verified Cloudflare deployment

- URL: https://personalizedemailreachout.yuxijayatama-operational.workers.dev
- Verified date: 2026-12-15
- Worker version: `53f94ffe-dbf8-490e-b7b0-2e66f8d246dc`
- Image source commit: `9227d6f3fa4384b2d3708216505082e257ae5235`
- Image build and smoke-test run: https://github.com/YuxiJayatamaID/personalizedemailreachout/actions/runs/49275106335
- Pinned image: see `release.json` and `../wrangler.production.jsonc`.

The deployed image was built and tested in GitHub Actions, downloaded locally,
and uploaded to the Cloudflare managed registry. Cloudflare credentials were
not provided to GitHub Actions. The Worker adapter forwards to the Rust server.

Live verification:

- `/api/health`: HTTP 200, `backend=rust`, `ok=true`, `readOnly=true`,
  `supabaseConfigured=false`, `entraConfigured=false`.
- `/api/auth/config`: HTTP 200, `provider=microsoft-entra`, `configured=false`,
  `dataConnected=false`. This verifies that the new authentication code is in
  the running image while Entra configuration remains disabled.
- `/api/auth/me` and `/api/auth/microsoft`: HTTP 503 with
  `entra_not_configured`, as intended before activation.
- `/` and `/inbox`: HTTP 200 HTML SPA.
- `/api/unknown`: HTTP 404 JSON.
- CI: 209 available frontend tests, 16 Rust tests, formatting/Clippy, frontend
  production build, Cloudflare configuration and container smoke tests passed.
- Synthetic local browser preview checked the sign-in screen, account details,
  logout returning to sign-in, and a login failure message. This preview did not
  authenticate with Microsoft. Real-user acceptance remains pending.

This is a public demo deployment with a running Rust backend, not a configured
live Supabase service. Supabase frontend build variables and matching server
bindings remain unset. Live login, AI drafting, attachment uploads to Supabase
and outbound email delivery are not enabled or verified. No production data
was modified or email sent during deployment verification. Microsoft Entra
identity-only login is implemented but inactive until its five configuration
bindings and registered Web callback are installed; see `../docs/ENTRA_LAUNCH.md`.
The Entra portal application configuration and the pilot account login have not
been completed or verified. Company data remains disconnected.
