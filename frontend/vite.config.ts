import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function preloadMainFontPlugin(): Plugin {
  return {
    name: 'preload-main-font',
    enforce: 'post',
    transformIndexHtml(html, ctx) {
      if (!ctx.bundle) return html;
      const mainFont = Object.keys(ctx.bundle).find((key) =>
        /^assets\/plus-jakarta-sans-latin-400-normal-.*\.woff2$/.test(key),
      );
      if (!mainFont) return html;
      const tag = `    <link rel="preload" as="font" type="font/woff2" href="/${mainFont}" crossorigin />\n`;
      return html.replace('  </head>', `${tag}  </head>`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadMainFontPlugin()],
  build: {
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    globals: true,
  },
});
