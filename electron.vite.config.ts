import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

// Build only: the dev server needs inline scripts for live reload.
const csp = {
  name: 'csp',
  apply: 'build' as const,
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:" },
      injectTo: 'head-prepend' as const
    }
  ]
}

// zod is bundled so the packaged app needs no node_modules.
export default defineConfig({
  main: { build: { externalizeDeps: false } },
  preload: { build: { externalizeDeps: false, rollupOptions: { output: { format: 'cjs' } } } },
  renderer: { plugins: [react(), csp] }
})
