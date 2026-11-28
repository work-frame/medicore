import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// In development the browser only ever talks to Vite (localhost:5173). Vite forwards
// every /api request to Express, so the browser sees ONE origin: the sameSite=strict
// session cookie and the server's Origin check both work without any CORS setup.
//
// For phone testing through a Cloudflare quick tunnel we expose `vite preview` (the built
// app on port 4173), never the dev server: preview serves only the production build.
// It forwards /api the same way. Quick-tunnel hostnames end in .trycloudflare.com.
const apiProxy = { '/api': 'http://127.0.0.1:4000' };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    port: 4173,
    strictPort: true,
    host: '127.0.0.1',
    proxy: apiProxy,
    allowedHosts: ['.trycloudflare.com'],
  },
});
