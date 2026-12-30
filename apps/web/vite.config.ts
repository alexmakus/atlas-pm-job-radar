import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { parseSiteHeaders, siteHeaders } from './build/headers.js';

/** The Supabase project the site is built for, if the build was told. */
function databaseOrigin(mode: string, envDir: string | false): string | undefined {
  const url = loadEnv(mode, envDir || process.cwd()).VITE_SUPABASE_URL;
  return url ? new URL(url).origin : undefined;
}

/**
 * Writes `_headers` into the build, and makes `vite preview` send the same headers, which
 * it wouldn't by itself. So the browser tests run under the policy the live site has.
 */
function securityHeaders(): Plugin {
  let database: string | undefined;
  let built = '';
  return {
    name: 'security-headers',
    configResolved({ mode, envDir, root, build }) {
      database = databaseOrigin(mode, envDir);
      built = resolve(root, build.outDir, '_headers');
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: siteHeaders(database) });
    },
    configurePreviewServer(server) {
      // Read once, and fail loudly: a preview without the headers would test nothing.
      const headers = parseSiteHeaders(readFileSync(built, 'utf8'));
      if (!headers.length) throw new Error(`${built} has no headers for /*`);
      server.middlewares.use((_request, response, next) => {
        for (const [name, value] of headers) response.setHeader(name, value);
        next();
      });
    },
  };
}

/** Lets the browser do two things while the script loads, instead of after it. */
function earlyHints(): Plugin {
  let database: string | undefined;
  return {
    name: 'early-hints',
    apply: 'build',
    configResolved({ mode, envDir }) {
      database = databaseOrigin(mode, envDir);
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle = {} }) {
        const font = Object.keys(bundle).find((file) => /geist-latin-wght.*\.woff2$/.test(file));
        const link = (attrs: Record<string, string>): HtmlTagDescriptor => ({
          tag: 'link',
          attrs: { ...attrs, crossorigin: '' },
          injectTo: 'head',
        });
        const tags: HtmlTagDescriptor[] = [];
        if (database) tags.push(link({ rel: 'preconnect', href: database }));
        if (font) {
          tags.push(link({ rel: 'preload', as: 'font', type: 'font/woff2', href: `/${font}` }));
        }
        return tags;
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), earlyHints(), securityHeaders()],
  // Never inline files as data: addresses. The content security policy blocks data: fonts.
  build: { outDir: 'dist', sourcemap: true, assetsInlineLimit: 0 },
  test: { name: 'web', environment: 'jsdom' },
});
