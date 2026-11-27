import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// In development the browser only ever talks to Vite (localhost:5173). Vite forwards
// every /api request to Express, so the browser sees ONE origin: the sameSite=strict
// session cookie and the server's Origin check both work without any CORS setup.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:4000',
    },
  },
});
