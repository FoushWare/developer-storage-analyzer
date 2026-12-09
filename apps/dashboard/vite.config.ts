import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
