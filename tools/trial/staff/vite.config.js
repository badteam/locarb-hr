// The second trial page: photo with the punch, and end of service. Same way as ../vite.config.js.
import { defineConfig } from 'vite'
import base from '../vite.config.js'
import { fileURLToPath } from 'node:url'
const here = (p) => fileURLToPath(new URL(p, import.meta.url))
export default defineConfig({
  ...base, root: here('.'),
  // in the system the photo starts with test phones only (SELFIE in lib/selfie.js); here it is always on
  plugins: [...base.plugins, { name: 'photo-on', enforce: 'pre', transform: (code, id) => (id.endsWith('/src/lib/selfie.js') ? code.replace("SELFIE = 'test'", "SELFIE = 'all'") : null) }],
  build: { ...base.build, outDir: here('./dist') },
})
