// The trial page: the real HR screens over a throwaway database that lives in the visitor's own page. No server, no live data.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
const here = (p) => fileURLToPath(new URL(p, import.meta.url))
export default defineConfig({
  root: here('.'), base: './',
  plugins: [react(), { name: 'plain-tags', enforce: 'post', transformIndexHtml: (h) => h.replace(/ crossorigin/g, '') }],
  resolve: { alias: { '@supabase/supabase-js': here('./src/shim.js') }, dedupe: ['react', 'react-dom', 'react-router-dom'] },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '"trial"', 'import.meta.env.VITE_SUPABASE_KEY': '"trial"' },
  build: { outDir: here('./dist'), emptyOutDir: true, chunkSizeWarningLimit: 9000, assetsInlineLimit: 0, rolldownOptions: { output: { assetFileNames: (a) => (a.names?.[0]?.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]') } } },
  server: { fs: { allow: [here('../..')] } },
})
