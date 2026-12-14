import { defineConfig } from 'vite';

export default defineConfig({
  // `host: true` lets you open the dev server from a phone/tablet on the same Wi-Fi.
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: { chunkSizeWarningLimit: 1500 },
});
