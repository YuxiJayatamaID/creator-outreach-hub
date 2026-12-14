import { useCallback, useEffect, useState } from 'react'
import type { PageKey } from '../dashboard/Sidebar'

/**
 * Tiny client-side router.
 *
 * The dashboard is a single-page app: instead of loading a fresh page per view,
 * we keep one app instance and simply swap the visible screen. This router keeps
 * the browser URL in sync with the current screen so that:
 *
 *   - clicking a sidebar item updates the address bar (e.g. /email-template)
 *   - opening a URL directly shows the right screen (e.g. visiting
 *     /email-template opens the Email Template view)
 *   - the browser back/forward buttons still work
 *
 * Only the pathname of the URL is used; query strings and hashes are ignored.
 */

// Which URL path maps to which screen. The root "/" is the Overview screen.
const PATH_TO_KEY: Record<string, PageKey> = {
  '/': 'overview',
  '/inbox': 'workspace',
  '/campaigns': 'campaigns',
  '/email-template': 'emailtemplate',
  '/admin': 'admin',
}

// Reverse map: which URL path to write for each screen.
const KEY_TO_PATH: Record<PageKey, string> = {
  overview: '/',
  workspace: '/inbox',
  inbox: '/inbox',
  campaigns: '/campaigns',
  emailtemplate: '/email-template',
  admin: '/admin',
}

/** Normalise a pathname to a stable key (lowercase, no trailing slash). */
function pathToKey(pathname: string): PageKey {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase() || '/'
  return PATH_TO_KEY[normalized] ?? 'overview'
}

/** Hook exposing the current screen and a navigator that updates the URL. */
export function useRoute() {
  const [active, setActive] = useState<PageKey>(() => pathToKey(window.location.pathname))

  // Keep the screen in sync when the user uses back/forward.
  useEffect(() => {
    const onPopState = () => setActive(pathToKey(window.location.pathname))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((key: PageKey) => {
    const path = KEY_TO_PATH[key]
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path)
    }
    setActive(key)
  }, [])

  return { active, navigate }
}
