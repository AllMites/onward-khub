import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig } from 'vite'
import path from 'node:path'

// One self-contained index.html: dev.py wraps it into the userscript.
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  // iife: the userscript injects the bundle as a plain script. A module script did not start on K-Hub under Tampermonkey.
  build: { target: 'es2022', cssCodeSplit: false, assetsInlineLimit: 1e8, rollupOptions: { output: { format: 'iife' } } },
})
