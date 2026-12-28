import { PGlite } from '@electric-sql/pglite'
import base from '../base.sql?raw'
import receipts from '../../../supabase/migrations/20261226_supplier_receipts.sql?raw'
import payroll from '../../../supabase/migrations/20261226_payroll_details.sql?raw'
import lock from '../../../supabase/migrations/20261227_payslip_lock.sql?raw'
import seed from './seed.sql?raw'
import { connect } from './shim.js'

const unpack = async (b64) => {
  const raw = atob(b64), bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}
const wasm = async (buf) => WebAssembly.compile(buf)

async function parts(say) {
  if (typeof WebAssembly !== 'object' || typeof DecompressionStream !== 'function') throw new Error('old-browser')
  const at = (n) => import(/* @vite-ignore */ new URL(`./pg/${n}.js`, document.baseURI).href)
  say(1); const [e, i] = await Promise.all([at('engine'), at('init')])
  say(2); const f = await at('files')
  const [pgliteWasmModule, initdbWasmModule, fs] = await Promise.all([unpack(e.default).then(wasm), unpack(i.default).then(wasm), unpack(f.default)])
  return { pgliteWasmModule, initdbWasmModule, fsBundle: new Blob([fs]) }
}
// opts given by the tests, which run outside a browser
export const start = (say, opts) => boot([base, receipts, payroll, lock, seed], say, opts)
export async function boot(files, say = () => {}, opts) {
  const db = await PGlite.create(opts || await parts(say))
  say(3)
  for (const sql of files) await db.exec(sql)
  await connect(db)
  return db
}
