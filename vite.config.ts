import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Fixed port: progress lives in IndexedDB, which is per origin (port included).
export default defineConfig({
  // relative, so the build works under any path (GitHub Pages serves it under /<repo>/); routing is by hash
  base: './',
  plugins: [react(), VitePWA({
    // installable on a phone, and working offline: the app and all of its data are kept by a service worker.
    // A new version is fetched in the background and applied between cards (src/pwa/update.ts), not mid-question.
    registerType: 'autoUpdate',
    injectRegister: false,
    includeAssets: ['apple-touch-icon.png'],
    manifest: {
      name: 'JLPT Prep: kanji, words and grammar',
      short_name: 'JLPT Prep',
      description: 'Study kanji, vocabulary and grammar for the JLPT (N5 to N1) with spaced repetition and real example sentences.',
      lang: 'en',
      display: 'standalone',
      start_url: '.',
      scope: '.',
      background_color: '#faf8f4',
      theme_color: '#faf8f4',
      icons: [
        { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      globPatterns: ['**/*.{js,css,html,json,png}'],  // the data chunks too: every card works offline
      maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      cleanupOutdatedCaches: true,
      skipWaiting: true,
      clientsClaim: true,
    },
  })],
  // the data files are fetched by name, never inlined into the script: each is read only when a card needs it
  build: { assetsInlineLimit: 0 },
  server: { port: 5210, strictPort: true },
  preview: { port: 5211, strictPort: true },
  test: { testTimeout: 60_000, include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'] },
})
