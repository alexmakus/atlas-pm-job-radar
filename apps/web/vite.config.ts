import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Lets the browser do two things while the script loads, instead of after it. */
function earlyHints(): Plugin {
  let database: string | undefined;
  return {
    name: 'early-hints',
    apply: 'build',
    configResolved({ mode, envDir }) {
      const url = loadEnv(mode, envDir || process.cwd()).VITE_SUPABASE_URL;
      database = url && new URL(url).origin;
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
  plugins: [react(), tailwindcss(), earlyHints()],
  // Never inline files as data: addresses. The content security policy blocks data: fonts.
  build: { outDir: 'dist', sourcemap: true, assetsInlineLimit: 0 },
  test: { name: 'web', environment: 'jsdom' },
});
