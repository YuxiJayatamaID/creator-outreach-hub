# System boundaries

## Existing app

The existing React entry chooses the Microsoft Graph pilot, company reader or legacy front end. Rust handles the Microsoft callback, session checks, PIC lookup and Graph requests for the signed-in mailbox. Its original, reviewed-send path is independent of the old Supabase read-only flag. That deployment remains separate.

## New simulation

The public build includes fictional messages, a local queue and browser storage scoped to its own origin. Clear site data to restart. Do not paste real messages. The static host has no API, account bindings or keys. Its Content Security Policy prohibits data connections. The demo checks the reserved example.invalid recipient domain and never submits email. File attachments simulate names only. Clock processing needs an open tab. No cross-device guarantees apply.

## Read-only pilot

The pilot has a distinct build, requires Entra and uses the Rust server on the same origin. Fail closed when Graph sending is enabled. Check the server session, approved pilot identity, active assignment and delegated read access before returning a profile or handling a suggestion. Use same-origin CSRF checks for mutations. The profile writer uses a separate TLS PostgreSQL connection. The database role can call only the profile and usage functions. The server derives the principal from the session. No client-selected principal is accepted. Profile revision conflicts return HTTP 409.

Graph reads Inbox and Sent Items. Email bodies and working drafts remain in memory in the pilot. Notes, read markers and manual labels are provisional session state. Stored preferences include overrides, configuration versions and campaign reference information. The demo and pilot do not share storage.

## AI

Provider selection follows the server's enabled models. Use a server-only key, a daily request cap per principal and fixed provider hosts. The optional provider receives the shortened latest reply, selected campaign reference and writing preferences when requested. Direct identifiers are reduced on a best-effort basis. This does not guarantee anonymity. Require organizational approval before enabling. The provider has no mail actions. The manual editor remains available during failures.

## Interface

The three desktop regions scroll independently. The conversation takes priority over the collapsible profile. On narrow screens the user opens one conversation at a time with a back action. Color reinforces text labels. Differences between suggestions, review, simulated messages and read-only access must remain visible.
