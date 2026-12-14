import { fileURLToPath } from "node:url";
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  resolve: { alias: { ggwave: fileURLToPath(new URL("./node_modules/ggwave/ggwave-noeval.js", import.meta.url)) } },
  worker: { format: "es" },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      manifest: {
        name: 'Soup Notes',
        short_name: 'Soup Notes',
        shortcuts: [{ name: 'Quick capture', url: './?capture=1' }],
        description: 'One note. One line per thing. On-device AI answers, offline.',
        theme_color: '#000000',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: './?capture=1',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        // App shell only. ONNX WASM runtime files are cached on first AI use
        // (runtime cache below) so a first visit stays small.
        clientsClaim: true,
        skipWaiting: true,
        globIgnores: ['models/**','release.json'],
        globPatterns: ['**/*.{js,css,html,png,webmanifest}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/ort\/[^/]*\.(mjs|wasm)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'soup-ai-assets-v3' },
          },
        ],
      },
    }),
  ],
});
