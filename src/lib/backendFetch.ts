/** Keep the Supabase SDK's response mapping, while sending data operations to
 * the same-origin Rust API. Auth/refresh still go to Supabase Auth directly.
 * Public attachment URLs are unchanged, so sent emails retain working links.
 */
export function createBackendFetch(
  supabaseUrl: string,
  backendPath = '/api/supabase',
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): typeof fetch {
  const upstream = new URL(supabaseUrl)
  const prefix = backendPath.replace(/\/+$/, '')
  if (!prefix.startsWith('/') || prefix.startsWith('//') || /[?#\\]/.test(prefix)) {
    throw new Error('VITE_BACKEND_PATH must be a same-origin path, e.g. /api/supabase')
  }

  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const isDataRequest = /^\/(rest|functions|storage)\/v1\//.test(url.pathname)
    if (url.origin !== upstream.origin || !isDataRequest) {
      return fetchImpl(request)
    }
    const target = new URL(`${prefix}${url.pathname}${url.search}`, window.location.origin)
    return fetchImpl(new Request(target, request))
  }
}
