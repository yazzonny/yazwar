import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true, // reachable from other devices on the same Wi-Fi
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:2567', ws: true },
      '/health': { target: 'http://localhost:2567' },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500, target: 'es2022' },
  esbuild: { target: 'es2022' },
});
