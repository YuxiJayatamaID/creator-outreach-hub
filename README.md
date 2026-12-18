# Creator Outreach Hub

## Team inbox preview

Start with the [workflow guide](docs/team/Product.md), [architecture](docs/team/Architecture.md), [staging runbook](docs/team/Runbook.md) and [generated reference](docs/team/Reference.md).
Use `npm run dev:team` for synthetic data. The Microsoft read-only pilot is a separate build. The existing application is described below.

this is personalized email that diffrent from outlook -- created straight from helmi yesir

## Rust backend

For direct Outlook reading and reviewed sending without Power Automate, use the
[Microsoft Graph pilot guide](docs/OUTLOOK_GRAPH.md). This opt-in transport keeps
tokens on the server, addresses only the signed-in mailbox and uses a separate
per-user draft/send store. The existing modules and queues below are retained;
AI, bulk and unattended scheduling need their own transport integration.

For company Microsoft sign-in and saved USEE email summaries, follow the
[Entra setup](docs/ENTRA_LAUNCH.md) and [read-only email connection guide](docs/USEE_EMAIL_READER.md).
The company reader uses verified PIC assignments and a dedicated read-only
connection; its activation is separate from the legacy Supabase gateway below.

The React/TypeScript UI now sends Supabase data requests through a Rust/Axum
server. The server validates each session with Supabase Auth, restricts the
accessible resources, forwards the user's JWT so existing RLS policies still
apply, and serves the built frontend from the same origin.

```text
React → /api/supabase/* → Rust → existing Supabase REST / RPC / Storage / Functions
React → Supabase Auth (login and token refresh)
React → /api/v1/sample-requests → Rust → optional existing sample monitor
```

This is a Rust API gateway over the existing data backend. Database tables,
RLS policies, SQL RPCs and Edge Functions are not rewritten. Their source and
migrations are absent from this repository; provision them separately before
using live data. Frontend repository mapping/orchestration remains TypeScript.
In particular, `reply-draft`, `creator-info` and `creators-proxy` must already
exist in the configured Supabase project. The sample monitor is an optional
external service, not a service provisioned by this repository.

## Run locally

Install Node.js 22+ and stable Rust (Windows also needs a compatible native
compiler/linker). From the repository root:

```sh
cp .env.example .env
cp server/.env.example server/.env
npm ci
cargo run --manifest-path server/Cargo.toml
```

In another terminal, run `npm run dev` and open `http://localhost:5174`.
Vite forwards `/api/*` to Rust on `http://127.0.0.1:3001`. Set the server-only
`HUB_DEV_BACKEND_URL` environment variable if using a different local port.

Configure `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `.env` and the
same project's `SUPABASE_URL` / `SUPABASE_ANON_KEY` in `server/.env`. Use only
the public anon/publishable key; a service-role key is neither needed nor
appropriate. Missing server configuration yields JSON 503 responses. Without
frontend Supabase configuration the existing browser-only demo still works;
that demo does not exercise the Rust data API.

`HUB_READ_ONLY=true` is the server default for previewing. In a development
Supabase project, set it to `false` to test existing UI mutations, attachment
uploads and reply-draft generation. This setting does not change database
permissions. The server never sends email itself; existing approved outbox
processing remains external. Public attachment URLs in emails continue to
point to Supabase Storage.

## API and deployment

For Cloudflare Containers, use the checked-in `wrangler.jsonc` and follow
[the Cloudflare deployment instructions](cloudflare/README.md). This runs the
Rust backend and React frontend together; it requires Workers Paid and a
Docker-capable build environment.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/health` | Process health, backend identity, configuration/read-only flags; no credentials |
| `/api/supabase/rest/v1/<resource>` | Allowlisted outreach tables/views, with the original method, query and JWT |
| `/api/supabase/rest/v1/rpc/<name>` | Allowlisted existing dashboard/inbox/outbox RPCs |
| `POST /api/supabase/functions/v1/<name>` | Existing creator lookup / draft functions |
| `POST /api/supabase/storage/v1/object/outreach-attachments/<path>` | Attachment upload, up to 12 MiB request body |
| `GET /api/v1/sample-requests` | Read-only monitor proxy; requires `MONITOR_API_URL` |

Data endpoints require a valid Supabase user session. Rust uses a fixed upstream
origin, disables upstream redirects, strips cookies/schema overrides/caller API
keys, preserves pagination and upstream error statuses, and bounds request and
response sizes. Unknown API paths return JSON 404, never SPA HTML. Authentication
is checked remotely on every request; there is no local JWT cache. Existing
RLS and Edge Functions must enforce authorization for that user. No live
database writes or outbound email are necessary for the automated tests.

For a local production build, run `npm run build` followed by
`cargo run --release --manifest-path server/Cargo.toml`, then open
`http://127.0.0.1:3001`. Rust serves `dist/`, including SPA deep links. Set
`BIND_ADDRESS=0.0.0.0:3001` behind your deployment's HTTPS ingress. A static-only
Cloudflare Pages deployment needs an explicit `/api/*` reverse proxy to this
Rust service; its current SPA redirect alone cannot host the API.

A combined Docker image is included:

```sh
docker build -t creator-outreach-hub \
  --build-arg VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  --build-arg VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_KEY .
docker run --rm -p 3001:3001 --env-file server/.env \
  -e BIND_ADDRESS=0.0.0.0:3001 creator-outreach-hub
```

Frontend values are public build arguments. Server values are supplied only at
runtime. The image runs the Rust binary as an unprivileged user. Keep
`HUB_READ_ONLY=true` for previews against existing data.

## Checks

```sh
cargo fmt --manifest-path server/Cargo.toml --check
cargo clippy --manifest-path server/Cargo.toml --locked --all-targets -- -D warnings
cargo test --manifest-path server/Cargo.toml --locked
npm test -- --exclude src/lib/replyEngine.test.ts
npm run build
```

Rust integration tests use an in-process local fake Supabase/monitor service.
They cover session rejection, JWT and binary body forwarding, scoped routes,
read-only enforcement, pagination, upstream errors/redirects, configuration and
body limits. Frontend tests cover request rewriting, auth isolation,
attachments, cancellation and response preservation. CI runs these checks.

Production TypeScript builds exclude test files. The existing full `npm test`
suite also includes `replyEngine.test.ts`, which imports seven missing modules
under `supabase/functions/_shared/reply/`. Restore those original sources to
run that legacy suite; the Rust gateway does not supply replacements for them.
