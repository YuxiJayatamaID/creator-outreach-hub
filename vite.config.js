import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('.', import.meta.url));

// Emit build-info.json so the fail-closed deploy verifiers (staging +
// production) can confirm the live branch/SHA on the deployed domain.
function buildInfoPlugin() {
  return {
    name: 'build-info',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build-info.json',
        source: JSON.stringify({
          branch: process.env.CF_PAGES_BRANCH ?? process.env.GITHUB_REF_NAME ?? 'local',
          commit: process.env.CF_PAGES_COMMIT_SHA ?? process.env.GITHUB_SHA ?? 'unknown',
        }),
      });
    },
  };
}

// base './' keeps the built bundle relocatable (works on Xpert/Pages subpaths).
export default defineConfig({
  plugins: [react(), buildInfoPlugin()],
  base: './',
  // Expose Cloudflare's build-time branch var to the client so the app can
  // gate staging-only features on the actual build branch (CF_PAGES_BRANCH)
  // instead of a VITE_ flag that could leak into production.
  envPrefix: ['VITE_', 'CF_PAGES_'],
  build: {
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
      },
      output: {
        // Split stable, heavy third-party libraries into their own chunks
        // so the browser can cache them and load them in parallel with app
        // code (keeps chunks under the 500 kB warning threshold).
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'vendor-react';
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3') || id.includes('node_modules/d3-')) return 'vendor-charts';
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    host: true,
    // Allow reviewing the app through quick tunnels (e.g. Cloudflare
    // TryCloudflare) without Vite rejecting the tunnel Host header.
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': {
        target: process.env.HUB_DEV_BACKEND_URL || 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4174,
    strictPort: true,
    allowedHosts: ['.trycloudflare.com'],
  },
});
