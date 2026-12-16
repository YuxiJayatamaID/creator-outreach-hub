import { DurableObject } from 'cloudflare:workers'
import { STORE_PATH, graphStoreRequest, expireGraphRecords } from './graph-store.js'

const PORT = 3001
const IDLE_TIMEOUT = 60_000

/** Cloudflare adapter only; the application API and SPA run in the Rust image. */
export class OutreachContainer extends DurableObject {
  starting

  constructor(ctx, env) {
    super(ctx, env)
    if (ctx.container?.running) {
      void ctx.blockConcurrencyWhile(() => ctx.container.setInactivityTimeout(IDLE_TIMEOUT))
    }
  }

  async ready() {
    const container = this.ctx.container
    if (!container.running) {
      container.start({
        image: container.images.base,
        instance: 'lite',
        enableInternet: true,
        env: {
          BIND_ADDRESS: '0.0.0.0:3001',
          DIST_DIR: '/app/dist',
          SUPABASE_URL: this.env.SUPABASE_URL || '',
          SUPABASE_ANON_KEY: this.env.SUPABASE_ANON_KEY || '',
          HUB_READ_ONLY: this.env.HUB_READ_ONLY || 'true',
          MONITOR_API_URL: this.env.MONITOR_API_URL || '',
          APP_ORIGIN: this.env.APP_ORIGIN || '',
          ENTRA_TENANT_ID: this.env.ENTRA_TENANT_ID || '',
          ENTRA_CLIENT_ID: this.env.ENTRA_CLIENT_ID || '',
          ENTRA_CLIENT_SECRET: this.env.ENTRA_CLIENT_SECRET || '',
          AUTH_COOKIE_KEY: this.env.AUTH_COOKIE_KEY || '',
          USEE_DATABASE_URL: this.env.USEE_DATABASE_URL || '',
          USEE_PROJECT_REF: this.env.USEE_PROJECT_REF || '',
          USEE_READER_API_URL: this.env.USEE_READER_API_URL || '',
          USEE_READER_PUBLIC_KEY: this.env.USEE_READER_PUBLIC_KEY || '',
          USEE_READER_API_TOKEN: this.env.USEE_READER_API_TOKEN || '',
          OUTLOOK_GRAPH_ENABLED: this.env.OUTLOOK_GRAPH_ENABLED || 'false',
          OUTLOOK_GRAPH_SEND_ENABLED: this.env.OUTLOOK_GRAPH_SEND_ENABLED || 'false',
          OUTLOOK_GRAPH_STORE_KEY: this.env.OUTLOOK_GRAPH_STORE_KEY || '',
          OUTLOOK_GRAPH_PILOT_IDENTITY: this.env.OUTLOOK_GRAPH_PILOT_IDENTITY || '',
        },
      })
    }
    await container.setInactivityTimeout(IDLE_TIMEOUT)
    const port = container.getTcpPort(PORT)
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const response = await port.fetch('http://container/api/health', { signal: AbortSignal.timeout(1000) })
        await response.body?.cancel()
        if (response.ok) return
      } catch {
        // Retry readiness only, never replay a user's mutation.
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error('Rust application did not become ready')
  }

  async fetch(request) {
    this.starting ??= this.ready().finally(() => { this.starting = undefined })
    await this.starting
    const url = new URL(request.url)
    url.protocol = 'http:'
    url.host = 'container'
    const forwarded = new Request(url, request)
    forwarded.headers.delete('host')
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded)
  }

  async graphStore(request) {
    return graphStoreRequest(request, this.env, this.ctx.storage)
  }

  async alarm() {
    await expireGraphRecords(this.ctx.storage)
  }
}

export default {
  async fetch(request, env) {
    try {
      if (new URL(request.url).pathname === STORE_PATH) return await env.OUTREACH_CONTAINER.getByName('app').graphStore(request)
      // One bounded instance; request data is not persisted in the adapter.
      return await env.OUTREACH_CONTAINER.getByName('app').fetch(request)
    } catch {
      return Response.json({ error: 'rust_backend_unavailable' }, {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      })
    }
  },
}
