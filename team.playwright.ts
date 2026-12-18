import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/team',
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:4187',
    browserName: 'chromium',
    launchOptions: { channel: process.env.TEAM_BROWSER },
  },
  webServer: [
    {
      command: 'node node_modules/vite/bin/vite.js preview --config vite.team.js',
      url: 'http://127.0.0.1:4187',
      reuseExistingServer: false,
    },
    {
      command: 'node node_modules/vite/bin/vite.js preview --config vite.team.js --mode pilot --port 4188',
      url: 'http://127.0.0.1:4188',
      reuseExistingServer: false,
    },
  ],
})
