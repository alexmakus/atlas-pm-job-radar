import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Never inline files as data: addresses. The content security policy blocks data: fonts.
  build: { outDir: 'dist', sourcemap: true, assetsInlineLimit: 0 },
  test: { name: 'web', environment: 'jsdom' },
});
