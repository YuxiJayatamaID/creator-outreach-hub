/**
 * runtimeEnv — build-time environment flags shared across the app.
 *
 * Staging is a read-only preview of production: it renders real data but must
 * never mutate it. We gate on the Cloudflare build-time branch variable
 * (CF_PAGES_BRANCH) — not on a VITE_ flag that could be set accidentally on
 * production. `master` (production) and local dev builds are never read-only.
 */
export const IS_STAGING_READONLY = import.meta.env.CF_PAGES_BRANCH === 'staging'
