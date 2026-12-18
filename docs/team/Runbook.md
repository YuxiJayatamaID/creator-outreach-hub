# Team inbox · staging runbook

## Synthetic build

Use Node 22 or newer. Run npm ci and npm run dev:team. For static hosting use npm run build:team and serve preview-dist. The separate wrangler.team-preview.jsonc serves only those files. The guard checks the compiled assets and writes security headers. Never put pilot-dist or real campaign exports there.

## Isolated Microsoft pilot

1. Provision an isolated staging host and new database. Obtain IT approval for the tenant, callback, assigned mailbox and data policy. Follow the existing Entra and Microsoft Graph guides with an independent callback, private token store and separate keys. Require Mail.Read only for this pilot. Set OUTLOOK_GRAPH_ENABLED=true, OUTLOOK_GRAPH_SEND_ENABLED=false, HUB_READ_ONLY=true and OUTLOOK_GRAPH_PILOT_IDENTITY to the verified identity of the designated pilot user. Do not reuse a live send-enabled service.
2. Use the approved USEE reader configuration without changing the source database. Set USEE_PROJECT_REF to the company project. Run server/sql/team-preview.sql once in a NEW staging PostgreSQL database only. A database administrator can enable LOGIN and set a private password for outreach_preview_app there. Never grant it access to the source system.
3. Set TEAM_PROJECT_REF to the separate project reference. Set TEAM_DATABASE_URL in the server's secret store to the credentials of that limited user on the direct Supabase host or pooler. Use database postgres, TLS and a trusted certificate. Never use the service role. Confirm a profile can be updated and a stale revision returns HTTP 409.
4. Keep TEAM_AI_APPROVED unset by default. After approval, set it to true, configure a positive TEAM_AI_DAILY_CALLS and set TEAM_OPENAI_KEY with TEAM_OPENAI_MODEL or TEAM_GROQ_KEY with TEAM_GROQ_MODEL in server-only storage. Each enabled provider exposes just its selected model. Verify a refusal, outage or daily limit leaves manual input intact.
5. Run npm run build:pilot. Point the isolated Rust server's DIST_DIR at the absolute path to pilot-dist. Serve through the configured HTTPS origin. Verify /api/health shows readOnly true and outlookSendEnabled false. Confirm the approved user signs in, a different identity is rejected, and no send requests are made. Do not run this procedure against the existing staging or production deployment.

## Automated verification

- npm run docs:sync regenerates the settings and route tables. npm run docs:check guards against stale output.
- npm run test:team exercises routing, context separation and queue policy. npm run test:db runs the schema with an ephemeral PostgreSQL engine.
- npm run build:team and npm run build:pilot must both pass. With Playwright Chromium installed, run npm run test:ui. TEAM_BROWSER=chrome can select an existing local binary.
- The main project's CI documents a legacy test suite that requires external function sources. Keep those private dependencies outside this checkout.
- Run cargo fmt --check, cargo clippy --locked --all-targets -- -D warnings and cargo test --locked from server.

## Release conditions

Keep the pilot read-only. Before real sending, verify server-side consent and revocation, synchronized opt-outs and item state across users, atomic ownership and cancellation of jobs, a durable worker with approved delegated permissions, and prevention of overlap with any other sender. Test delivery only with a specifically approved internal recipient and message. An accepted API response alone is not confirmation. Never retry uncertain outcomes automatically.
