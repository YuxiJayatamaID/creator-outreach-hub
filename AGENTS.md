# Outreach Hub · developer notes

Use synthetic examples in source, tests and screenshots. Never copy real mail, addresses, private prompts, credentials or company records into this public repository. Keep private work in an access-controlled location.

## Entry points

- The existing application boots from src/main.tsx. Do not change its deployment when testing the team inbox.
- src/team/main.tsx has two build targets. The public preview uses generated fixtures. The separate pilot expects Rust, an active verified Microsoft identity, a matching mailbox assignment, a separate profile database and disabled sending.
- The preview Worker must have zero bindings and use preview-dist only. Keep production, the earlier Worker and the source database unchanged.
- Keep profile changes backward-compatible. After changing settings or API routes run npm run docs:sync. CI checks the generated reference. Review the narrative docs when product behavior changes.

## Checks

Use npm ci, npm run test:team, npm run test:db, npm run build:team, npm run build:pilot and npm run test:ui with Chromium. Test Rust with cargo fmt, clippy and cargo test --locked from server. See docs/team/Runbook.md for validation and limits.
