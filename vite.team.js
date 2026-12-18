import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig(({ mode }) => ({
  root: resolve('src/team'),
  publicDir: false,
  envPrefix: 'PUBLIC_TEAM_DEMO_',
  plugins: [react()],
  base: './',
  server: { host: '127.0.0.1', port: 5187, strictPort: true, fs: { allow: [resolve('.')] } },
  preview: { host: '127.0.0.1', port: 4187, strictPort: true },
  build: {
    outDir: resolve(mode === 'pilot' ? 'pilot-dist' : 'preview-dist'),
    emptyOutDir: true,
    assetsInlineLimit: 80000,
  },
}))
