import application from './worker.js'
export { OutreachContainer } from './worker.js'

// A separate Worker owns its own Durable Object namespace and secret bindings.
// Reuse the tested image without changing the primary deployment.
export default {
  async fetch(request, env, ctx) {
    const response = await application.fetch(request, env, ctx)
    const headers = new Headers(response.headers)
    headers.set('X-Outreach-Environment', 'staging')
    headers.set('X-Robots-Tag', 'noindex, nofollow')
    headers.set('Cache-Control', 'no-store')
    const isHtml = request.method === 'GET'
      && !new URL(request.url).pathname.startsWith('/api/')
      && response.headers.get('content-type')?.includes('text/html')
    if (isHtml) {
      headers.delete('etag')
      headers.delete('last-modified')
    }
    const staged = new Response(response.body, {
      status: response.status, statusText: response.statusText, headers,
    })
    if (!isHtml) return staged
    return new HTMLRewriter().on('body', {
      element(element) {
        element.prepend(
          `<aside role="note" data-outreach-environment="staging" style="position:relative;z-index:1000;padding:10px 16px;background:#fff3cd;color:#713f12;border-bottom:1px solid #eab308;font:600 13px/1.5 system-ui;text-align:center">${env.OUTLOOK_GRAPH_ENABLED === 'true' ? 'STAGING · Uji Outlook langsung — periksa penerima dan isi sebelum mengirim' : 'STAGING · Area uji coba — akses baca saja'}</aside>`,
          { html: true },
        )
      },
    }).transform(staged)
  },
}
