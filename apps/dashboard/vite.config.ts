import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';

/** Records which third-party files end up in the bundle, for THIRD_PARTY_NOTICES. */
function bundledModules(): Plugin {
  return {
    name: 'dsa-bundled-modules',
    generateBundle(_options, bundle) {
      const ids = new Set<string>();
      for (const chunk of Object.values(bundle))
        if (chunk.type === 'chunk')
          for (const id of Object.keys(chunk.modules)) if (id.includes('node_modules')) ids.add(id);
      this.emitFile({
        type: 'asset',
        fileName: '.bundled-modules.json',
        source: JSON.stringify([...ids].sort()),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), bundledModules()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
  server: {
    // Development only: proxy the API of a running `dsa dashboard --port 4874`.
    proxy: { '/api': 'http://127.0.0.1:4874', '/auth': 'http://127.0.0.1:4874' },
  },
});
