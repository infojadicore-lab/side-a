import { loadEnv } from 'vite';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

// The Google button (SignInButton) and the backend verifier must use the same
// OAuth client ID. Reading it from the repo-root .env means one value drives
// both sides in local dev. VITE_GOOGLE_CLIENT_ID in web/.env* still wins, which
// is what the standalone Vercel projects use.
export function googleClientId(mode: string): string {
  const webEnv = loadEnv(mode, __dirname, '');
  const rootEnv = loadEnv(mode, resolve(__dirname, '..'), '');
  return (
    webEnv.VITE_GOOGLE_CLIENT_ID || webEnv.GOOGLE_CLIENT_ID || rootEnv.GOOGLE_CLIENT_ID || ''
  ).trim();
}

// Vite only exposes VITE_-prefixed vars to the browser, so the resolved ID is
// injected explicitly. Works in dev and in builds.
export function googleClientIdDefine(mode: string): Record<string, string> {
  return { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(googleClientId(mode)) };
}

// Shared dev-only fallback for BrowserRouter deep links (Vite MPA disables the
// default SPA fallback). Used by all three vite configs; mirrors the backend
// webFallback contract: /admin* -> admin.html, else -> index.html.
export function mpaBrowserFallback(): Plugin {
  return {
    name: 'side-a-mpa-fallback',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '/').split('?')[0] ?? '/';
        if (
          url.startsWith('/api') ||
          url.startsWith('/health') ||
          url.startsWith('/assets') ||
          url.startsWith('/@vite') ||
          url.startsWith('/@react-refresh') ||
          url.startsWith('/src') ||
          url.startsWith('/node_modules') ||
          /\.[a-zA-Z0-9]+$/.test(url)
        ) {
          next();
          return;
        }
        req.url = url.startsWith('/admin') ? '/admin.html' : '/index.html';
        next();
      });
    },
  };
}
