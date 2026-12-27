// node --disallow-code-generation-from-strings test/noeval.mjs   (after npm run build)
// A published page may not use eval or fetch other addresses: the database must start from the packed files alone.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
const f = (p) => readFileSync(new URL(p, import.meta.url), 'utf8'), t = performance.now()
globalThis.fetch = () => { throw new Error('the page asked for another address') }
const unpack = async (n) => new Response(new Blob([Buffer.from((await import(`../dist/pg/${n}.js`)).default, 'base64')]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
const db = await PGlite.create({ pgliteWasmModule: await WebAssembly.compile(await unpack('engine')), initdbWasmModule: await WebAssembly.compile(await unpack('init')), fsBundle: new Blob([await unpack('files')]) })
for (const p of ['../base.sql', '../../../supabase/migrations/20261226_supplier_receipts.sql', '../../../supabase/migrations/20261226_payroll_details.sql', '../../../supabase/migrations/20261227_payslip_lock.sql', '../src/seed.sql']) await db.exec(f(p))
console.log('ok', (await db.query('select count(*)::int payslips from payslips')).rows[0], Math.round(performance.now() - t) + ' ms'); process.exit(0)
