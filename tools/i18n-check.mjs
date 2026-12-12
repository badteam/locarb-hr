// Finds employee-screen text that has no translation.
// 1) tr('Arabic') calls whose phrase is missing from src/lib/phrases.js (shows Arabic to English/Nepali/Hindi staff)
// 2) t('key') calls whose key is missing from src/lib/i18n.jsx
// Run: node tools/i18n-check.mjs        (lists problems, exits 1 if any)
//      node tools/i18n-check.mjs --json (machine list of missing Arabic phrases)
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const PHRASES = (await import(join(root, 'src/lib/phrases.js'))).default
const i18nSrc = readFileSync(join(root, 'src/lib/i18n.jsx'), 'utf8')
const DKEYS = new Set([...i18nSrc.matchAll(/^\s+([a-z_0-9]+): \{ ar:/gm)].map((m) => m[1]))
const NAMES = new Set([...i18nSrc.matchAll(/^\s+'([^']+)': \{ en:/gm)].map((m) => m[1]))

const files = []
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.(jsx?|mjs)$/.test(f) && files.push(p) } }
walk(join(root, 'src'))

const AR = /[؀-ۿ]/
const missing = new Map() // phrase -> [files]
const badKeys = []
for (const f of files) {
  if (f.endsWith('phrases.js') || f.endsWith('i18n.jsx')) continue
  const s = readFileSync(f, 'utf8')
  const rel = f.slice(root.length)
  // tr('…'), tr("…"), tr(`…`) with no ${} inside
  for (const m of s.matchAll(/\btr\(\s*(['"`])((?:\\.|(?!\1).)*?)\1/g)) {
    const ph = m[2].replace(/\\(['"`])/g, '$1')
    if (!AR.test(ph) || m[1] === '`' && ph.includes('${')) continue
    if (PHRASES[ph]?.en || NAMES.has(ph)) continue
    if (!missing.has(ph)) missing.set(ph, new Set())
    missing.get(ph).add(rel)
  }
  for (const m of s.matchAll(/\bt\(\s*'([a-z_0-9]+)'\s*[,)]/g)) if (!DKEYS.has(m[1])) badKeys.push(`${rel}: t('${m[1]}')`)
}

if (process.argv.includes('--json')) { console.log(JSON.stringify([...missing.keys()], null, 1)); process.exit(0) }
if (missing.size) {
  console.log(`${missing.size} phrase(s) shown to staff with no translation (add them to src/lib/phrases.js):`)
  for (const [ph, fs] of missing) console.log(`  ${JSON.stringify(ph)}  <- ${[...fs].join(', ')}`)
}
if (badKeys.length) { console.log(`${badKeys.length} t() key(s) missing from src/lib/i18n.jsx:`); badKeys.forEach((x) => console.log('  ' + x)) }
if (!missing.size && !badKeys.length) console.log('i18n: every employee phrase has a translation ✓')
process.exit(missing.size || badKeys.length ? 1 : 0)
