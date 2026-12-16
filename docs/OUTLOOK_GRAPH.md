# Direct Outlook pilot

The original workflow remains inbox → draft/template → human review → outbox →
Outlook → history. This adapter replaces the email transport, not the legacy
Power Automate queue or USEE source data. All legacy UI modules remain present.

## Microsoft setup

Use the existing single-tenant Web app registration and existing staging Web
callback `/api/auth/callback`. Add **Microsoft Graph / Delegated permissions**:

- `Mail.Read` for mailbox contents.
- `Mail.Send` for user-approved replies and new messages.

Keep the identity scopes `openid profile email`. Follow the tenant's consent
policy; IT must grant approval if user consent is disabled. Application-wide
mail permissions, shared-mailbox grants and `Mail.ReadWrite` are not required
for this pilot. It does not request `offline_access` or retain a refresh token.

References: [delegated authorization](https://learn.microsoft.com/en-us/graph/auth-v2-user),
[read mail](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0),
[reply](https://learn.microsoft.com/en-us/graph/api/message-reply?view=graph-rest-1.0).

## Server settings

| Setting | Meaning |
| --- | --- |
| `OUTLOOK_GRAPH_ENABLED` | Explicit `true` enables Graph on this deployment only; default false |
| `OUTLOOK_GRAPH_SEND_ENABLED` | Explicit `true` enables the reviewed-send endpoint; default false |
| `OUTLOOK_GRAPH_STORE_KEY` | Dedicated random base64url 64-character server secret, shared only by Rust and its Worker |
| `OUTLOOK_GRAPH_PILOT_IDENTITY` | Optional exact verified Microsoft identity limiting the pilot |

Entra and the existing read-only company reader must remain configured. Active
membership and at least one verified assignment are checked on every request.
No email/name matching or administrator bypass substitutes for that identity.

## Isolation and storage

- OAuth code/PKCE, signature, issuer, tenant, audience, nonce and expiration
  checks remain in Rust. Mail scopes are checked before storing an access token.
- Every Microsoft mail URL uses `/me`. The browser cannot choose `/users`, a
  mailbox, a From address, a token, or the owner of a draft. PIC assignment does
  not by itself grant Exchange access to another user's mailbox or an alias.
- Microsoft tokens are encrypted by Rust with record-type-specific authenticated
  encryption. Only an opaque token reference is kept in the HttpOnly session.
- The existing staging Durable Object stores encrypted tokens/drafts under a
  dedicated `graph-v1:` prefix. Its private backend RPC requires a separate
  secret, rejects legacy queue keys, bounds payloads and expires records.
- Tokens expire with the login session, at most one hour. Reconnect through
  Microsoft afterward. Draft/history records expire after 30 days.
- Draft/history keys are derived from the verified identity, not request input.
  No company Supabase rows, assignments, grants, or legacy outboxes are written.

## Approval and send behavior

Saving a draft is not a send. Reply recipients are resolved from the actual
message in the current mailbox, then shown on a separate review screen. Sending
requires same-origin CSRF validation, explicit approval of the exact immutable
draft revision, and a durable atomic claim before the Microsoft request.

Claims survive container restarts. There is no automatic resend after a network
error. A Microsoft `202 Accepted` is shown as accepted for processing, not
confirmed delivery. Uncertain/sending outcomes require checking Outlook.
New emails save a Sent Items copy; replies use the original message's reply API.

## Reply steps in the pilot UI

1. Select **Inbox · Email masuk**, then an incoming message. The Inbox action
   always resets the folder and search, including when Sent Items was open.
2. Select **Balas email** in the conversation header. Write in the inline editor
   or use the greeting template, then select **Lanjut: periksa penerima & isi**.
3. Check the server-resolved recipient, sender and complete body on the separate
   review screen. The send action stays disabled until the review checkbox is
   selected. Saving the draft alone never sends it.
4. After submission, select **Cek email ini di Terkirim Outlook**. This opens the
   real Sent Items folder with a subject search. Match recipient, time and body;
   the button itself does not certify delivery. Sent messages show their
   recipients and sent time. Incoming replies are written from Inbox.

For the first real acceptance test, use an approved self-addressed test thread.
Verify the reply in Sent Items and its received copy in Inbox. Do not use an
unreviewed creator message to prove delivery or retry an uncertain submission.

## Pilot coverage and limits

The pilot provides Inbox/Sent Items, search and paging, text conversation view,
manual/template draft, review, direct reply/new mail, and per-account history.
Attachments open in Outlook. AI generation, attachment uploads, bulk campaigns
and unattended scheduled sending remain in the original modules and are not
connected to this new transport yet. No new AI provider receives mailbox data.

Test with synthetic fixtures first, then the approved pilot account. Real
Microsoft consent, sign-in, mailbox read and a reviewed test send are separate
acceptance steps; automated tests cannot prove them. Do not submit a real email
from an agent without the user's explicit recipient/content approval.
