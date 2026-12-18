import { test, expect } from '@playwright/test'
test.use({ baseURL: 'http://127.0.0.1:4188' })
for (const sending of [true, false]) {
  test(
    'pilot guards sending=' + sending + ' and never saves real messages in the browser',
    async ({ page }) => {
      let calls = 0
      const messages = (cursor: string) => [
        {
          id: cursor || '1',
          sender: cursor ? 'other@example.invalid' : 'casey@example.invalid',
          at: new Date().toISOString(),
          conversationId: 'thread',
          body: 'Can I request a sample?',
          subject: 'Test',
          preview: 'Test',
        },
      ]
      await page.route('**/api/**', async (route) => {
        const url = new URL(route.request().url())
        const send = (json: unknown) => route.fulfill({ json })
        switch (url.pathname) {
          case '/api/auth/config':
            return send({ configured: true })
          case '/api/auth/me':
            return send({
              user: { id: 'test', name: 'Demo', email: 'demo@example.invalid' },
              csrfToken: 'test',
              graphConfigured: true,
              graphConnected: true,
              graphSendEnabled: sending,
              companyReaderConfigured: true,
            })
          case '/api/health':
            return send({ readOnly: !sending, outlookSendEnabled: sending, outlookGraphConfigured: true })
          case '/api/team/profile':
            return send({ settings: { onboarded: true }, providers: {}, revision: 0 })
          case '/api/outlook/messages': {
            calls++
            const cursor = url.searchParams.get('cursor') || ''
            return send(
              url.searchParams.get('folder') === 'inbox'
                ? { source: 'outlook', messages: messages(cursor), nextCursor: cursor ? null : '2' }
                : { source: 'outlook', messages: [], nextCursor: null },
            )
          }
          default:
            throw Error('Unexpected write or request ' + url.pathname)
        }
      })
      await page.goto('/')
      if (sending) {
        await expect(page.getByText(/Read-only pilot unavailable/)).toBeVisible()
        expect(calls).toBe(0)
      } else {
        await expect(page.getByText('Outlook · Read only')).toBeVisible()
        await expect(page.locator('.threadRow')).toHaveCount(1)
        await page.getByText('Load earlier').click()
        await expect(page.locator('.threadRow')).toHaveCount(2)
        await expect(page.locator('.actions .primary')).toHaveCount(0)
        await page.getByLabel('Reply', { exact: true }).fill('session-only words')
        expect(await page.evaluate(() => localStorage.length)).toBe(0)
      }
    },
  )
}
