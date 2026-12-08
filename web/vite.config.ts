import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // import.meta.dirname, not the shadcn docs' __dirname: Vite's upcoming native config loader drops __dirname.
      '@': path.resolve(import.meta.dirname, './src'),
      // The Nest app's sources: the oRPC contract and the zod schemas it is built from.
      '@server': path.resolve(import.meta.dirname, '../src'),
    },
  },
  server: {
    // In development the API is the Nest app (pnpm start:dev, port 4321).
    proxy: { '/api': 'http://127.0.0.1:4321' },
  },
})
