/**
 * Edge proxy handler for `/api/v1/*` on the production host (Cloudflare Pages
 * Function). It forwards to the persistent Creator Sample Monitor Node API
 * (`env.MONITOR_API_URL`) preserving the user's `Authorization` bearer JWT.
 *
 * Guarantees:
 *  - Always returns JSON, never the SPA index.html fallback.
 *  - Missing config -> 503 JSON; unreachable upstream -> 502 JSON.
 *  - Unauthenticated (upstream 401) -> 401 JSON; authenticated (upstream 200)
 *    -> 200 JSON.
 *  - Read-only: only GET is forwarded.
 */

export interface SampleMonitorProxyContext {
  request: Request
  env: { MONITOR_API_URL?: string }
  params: Record<string, string | string[]>
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

export async function handleSampleMonitorProxy(context: SampleMonitorProxyContext): Promise<Response> {
  const req = context.request

  if (req.method !== 'GET') {
    return json({ error: 'method_not_allowed' }, 405)
  }

  const target = (context.env.MONITOR_API_URL || '').replace(/\/+$/, '')
  if (!target) {
    return json({ error: 'monitor_not_configured' }, 503)
  }

  const url = new URL(req.url)
  const rawPath = context.params.path
  const sub = Array.isArray(rawPath) ? rawPath.join('/') : rawPath ?? ''
  const upstream = new URL(`/api/v1/${sub}${url.search}`, target)

  let upstreamRes: Response
  try {
    upstreamRes = await fetch(upstream.toString(), {
      method: 'GET',
      headers: {
        Authorization: req.headers.get('Authorization') || '',
        Accept: 'application/json',
      },
    })
  } catch {
    return json({ error: 'monitor_unreachable' }, 502)
  }

  const text = await upstreamRes.text()
  return new Response(text, {
    status: upstreamRes.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
