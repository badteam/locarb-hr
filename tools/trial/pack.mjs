// The database engine as text files: a page can only load its own scripts, so the binaries travel as compressed base64.
import { readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const src = new URL('./node_modules/@electric-sql/pglite/dist/', import.meta.url), out = new URL(process.argv[2] === 'staff' ? './staff/dist/' : './dist/', import.meta.url)
mkdirSync(new URL('pg/', out), { recursive: true })
for (const [f, n] of [['pglite.wasm', 'engine'], ['initdb.wasm', 'init'], ['pglite.data', 'files']]) writeFileSync(new URL(`pg/${n}.js`, out), `export default "${gzipSync(readFileSync(new URL(f, src)), { level: 9 }).toString('base64')}"\n`)
for (const f of readdirSync(new URL('assets/', out))) if (/\.(wasm|data)$|^(pglite|initdb)-.*\.(wasm|data)$/.test(f)) rmSync(new URL('assets/' + f, out))
