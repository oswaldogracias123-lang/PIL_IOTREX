import path from 'path';
import { defineConfig, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * The browser calls /api and /ai-workers on its own origin, so phones on the same Wi-Fi reach
 * both services through this server instead of through their own "localhost".
 */
const proxy: Record<string, ProxyOptions> = {
  '/api': {
    target: 'http://127.0.0.1:4000',
    // Requests are same-origin for the browser, so the API's cross-origin check does not apply.
    configure: (server) => server.on('proxyReq', (request) => request.removeHeader('origin')),
  },
  '/ai-workers': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
    rewrite: (url) => url.replace(/^\/ai-workers/, ''),
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
  // The map starts its worker as a module.
  worker: { format: 'es' },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('maplibre-gl')) return 'vendor-maplibre';
          if (id.includes('framer-motion') || id.includes('/motion/')) return 'vendor-motion';
          if (id.includes('@turf/')) return 'vendor-turf';
          if (id.includes('@radix-ui/') || id.includes('lucide-react')) return 'vendor-ui';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    // A silent switch to another port would open the app on a new origin without the saved farms.
    strictPort: true,
    host: true,
    proxy,
    // The API saves new translations there while the app is open; that must not reload the page.
    watch: { ignored: ['**/server/translations/**'] },
  },
  preview: {
    port: 5173,
    strictPort: true,
    host: true,
    proxy,
  },
});
