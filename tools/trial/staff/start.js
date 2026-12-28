import base from '../base.sql?raw'
import more from './base.sql?raw'
import selfies from '../../../supabase/pending/20261229_punch_selfies.sql?raw'
import seed from './seed.sql?raw'
import { boot } from '../src/engine.js'
import { putFile } from '../src/shim.js'
import { face } from './faces.js'

export async function start(say, opts, draw = face) {
  const db = await boot([base, more, selfies, seed], say, opts)
  const id = (n) => `00000000-0000-4000-8000-0000000000${n}`
  for (const n of ['02', '04', '05', '06', '07', '08', '09']) putFile(`profile-pics/demo/${n}.jpg`, await draw(n))
  // Rashed's punch shows Fahad's face: what the manager is meant to catch
  for (const [n, k, who] of [['04', 'in', '04'], ['04', 'out', '04'], ['06', 'in', '08'], ['09', 'in', '09']]) putFile(`punch-selfies/${id(n)}/demo/${k}.jpg`, await draw(who, true))
  return db
}
