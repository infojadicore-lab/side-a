import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { googleClientIdDefine, mpaBrowserFallback } from './vite.shared.js';

// Combined local build (both entries). Per-project deploys use
// vite.public.config.ts (side-a-public) and vite.admin.config.ts (side-a-admin).
export default defineConfig(({ mode }) => ({
  plugins: [react(), mpaBrowserFallback()],
  define: googleClientIdDefine(mode),
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/health': 'http://127.0.0.1:3000',
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin.html'),
      },
    },
  },
}));
