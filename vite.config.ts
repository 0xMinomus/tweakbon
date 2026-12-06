import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

function inlineBuiltCss() {
  return {
    name: 'inline-built-css',
    enforce: 'post' as const,
    transformIndexHtml(
      html: string,
      ctx: { bundle?: Record<string, { type: string; fileName: string; source?: string | Uint8Array }> },
    ) {
      const bundle = ctx.bundle;
      if (!bundle) return html;

      let nextHtml = html;
      for (const [key, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && key.endsWith('.css') && typeof item.source === 'string') {
          const escapedName = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const linkRe = new RegExp(`<link[^>]+href=["']/?${escapedName}["'][^>]*>`, 'i');
          if (linkRe.test(nextHtml)) {
            nextHtml = nextHtml.replace(linkRe, `<style>${item.source}</style>`);
            delete bundle[key];
          }
        }
      }
      return nextHtml;
    },
  };
}

export default defineConfig({
  plugins: [react(), inlineBuiltCss()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
  },
});
