import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Web: built into the Laravel public folder and served at /klik/ by Apache or Nginx.
// Store apps: `vite build --mode native` (KLIK) and `--mode partner` (KLIK Partner) build a
// root-based copy that Capacitor packs into the Android and iOS apps.
export default defineConfig(({ mode }) => {
  const app = mode === 'native' || mode === 'partner'
  return {
    plugins: [react()],
    base: app ? '/' : '/klik/app/',
    build: {
      outDir: app ? `dist-${mode}` : '../backend/public/app',
      emptyOutDir: true,
      chunkSizeWarningLimit: 1500,
    },
    server: {
      port: 5180,
      // sw.js is served by Laravel at the app root so its scope covers every app.
      proxy: { '/klik/api': 'http://localhost', '/klik/sw.js': 'http://localhost' },
    },
  }
})
