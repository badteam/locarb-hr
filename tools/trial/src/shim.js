// Stands in for the Supabase client: the same calls, answered by a Postgres that runs inside the page, under the same access rules.
import { read } from './reader.js'

let db = null, uid = null, queue = Promise.resolve()
const listeners = new Set()
const files = new Map() // bucket/path -> Blob
const shown = new Map() // blob: address -> Blob
export const putFile = (name, blob) => files.set(name, blob)
export const blobOf = (url) => shown.get(url)
const address = (b) => { const u = URL.createObjectURL(b); shown.set(u, b); return u }
const catalog = { fns: {}, pk: {} }

export async function connect(pg) {
  db = pg
  const { rows } = await db.query(`select proname n, proargnames a, array(select format_type(t, null) from unnest(proargtypes) t) t, proretset s, prorettype::regtype::text r from pg_proc where pronamespace = 'public'::regnamespace`)
  for (const f of rows) catalog.fns[f.n] = f
  const pk = await db.query(`select c.conrelid::regclass::text t, a.attname k from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] where c.contype = 'p' and c.connamespace = 'public'::regnamespace`)
  for (const x of pk.rows) catalog.pk[x.t] = x.k
}
const sessionOf = () => (uid ? { user: { id: uid } } : null)
export function signIn(id) { uid = id; listeners.forEach((f) => f('SIGNED_IN', sessionOf())) }

// one request = one transaction as the signed-in person, exactly like the live server
export function run(sql, params = [], { admin = false } = {}) {
  const who = uid
  const job = queue.then(() => db.transaction(async (tx) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [who || ''])
    if (!admin) await tx.exec('set local role authenticated')
    return (await tx.query(sql, params)).rows
  }))
  queue = job.catch(() => {})
  return job.then((rows) => ({ data: rows, error: null }), (e) => (globalThis.trialLog?.(e.message, sql), { data: null, error: { message: e.message, code: e.code } }))
}

const q = (s) => '"' + String(s).replace(/"/g, '""') + '"'
// embedded tables used by these screens: [table, column here, column there, many]
const LINK = {
  'attendance.punch_selfies': ['punch_selfies', 'id', 'attendance_id', true],
  'purchase_invoices.suppliers': ['suppliers', 'supplier_id', 'id'], 'purchase_invoices.branches': ['branches', 'branch_id', 'id'], 'purchase_invoices.purchase_invoice_lines': ['purchase_invoice_lines', 'id', 'invoice_id', true],
  'purchase_invoices.created_by': ['employees', 'created_by', 'id'], 'purchase_invoice_lines.inv_items': ['inv_items', 'item_id', 'id'], 'supplier_items.inv_items': ['inv_items', 'item_id', 'id'], 'inv_items.inv_units': ['inv_units', 'unit_id', 'id'], 'supplier_notes.created_by': ['employees', 'created_by', 'id'],
}
function cols(table, text, alias) {
  const parts = []; let depth = 0, cur = ''
  for (const ch of text) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { parts.push(cur); cur = '' } else cur += ch }
  parts.push(cur)
  return parts.map((p) => p.trim()).filter(Boolean).map((p, i) => {
    const m = p.match(/^(?:(\w+):)?(\w+)(?:!\w+)?\((.*)\)$/s)
    if (!m) { if (p === '*') return `${alias}.*`; const [as, c] = p.includes(':') ? p.split(':') : [p, p]; return `${alias}.${q(c)} as ${q(as)}` }
    const link = LINK[`${table}.${m[2]}`]
    if (!link) globalThis.trialLog?.('no link', table + '.' + m[2]); if (!link) throw new Error(`trial: no link ${table}.${m[2]}`)
    const inner = `${alias}_${i}`
    const row = `select ${cols(link[0], m[3], inner)} from ${q(link[0])} ${inner} where ${inner}.${q(link[2])} = ${alias}.${q(link[1])}`
    return `(${link[3] ? `select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (${row}) x` : `select to_jsonb(x) from (${row}) x`}) as ${q(m[1] || m[2])}`
  }).join(', ')
}
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }

class Query {
  constructor(table) { this.table = table; this.where = []; this.args = []; this.orders = []; this.act = 'select'; this.cols = '*' }
  arg(v) { this.args.push(v); return `$${this.args.length}` }
  select(c = '*', o = {}) { this.cols = c.replace(/\s+/g, ' '); this.count = o.count; this.head = o.head; this.back = true; return this }
  insert(v) { this.act = 'insert'; this.rows = [].concat(v); this.back = false; return this }
  upsert(v) { this.act = 'upsert'; this.rows = [].concat(v); this.back = false; return this }
  update(v) { this.act = 'update'; this.set = v; this.back = false; return this }
  delete() { this.act = 'delete'; this.back = false; return this }
  in(c, l) { this.where.push(`t.${q(c)}::text = any(${this.arg(l.map(String))}::text[])`); return this }
  is(c, v) { this.where.push(`t.${q(c)} is ${v === null ? 'null' : String(!!v)}`); return this }
  not(c, op, v) { if (op === 'is') this.where.push(`t.${q(c)} is not ${v === null ? 'null' : String(!!v)}`); return this }
  ilike(c, v) { this.where.push(`t.${q(c)}::text ilike ${this.arg(v)}`); return this }
  or() { return this }
  order(c, o = {}) { this.orders.push(`t.${q(c)} ${o.ascending === false ? 'desc nulls last' : 'asc'}`); return this }
  limit(n) { this.lim = n; return this }
  range(a, b) { this.lim = b - a + 1; this.off = a; return this }
  single() { this.one = 'single'; return this }
  maybeSingle() { this.one = 'maybe'; return this }
  abortSignal() { return this }
  sql() {
    const w = this.where.length ? ` where ${this.where.join(' and ')}` : '', T = q(this.table)
    if (this.act === 'select') return `select coalesce(jsonb_agg(to_jsonb(r)), '[]') d from (select ${cols(this.table, this.cols, 't')} from ${T} t${w}${this.orders.length ? ' order by ' + this.orders.join(', ') : ''}${this.lim ? ` limit ${this.lim} offset ${this.off || 0}` : ''}) r`
    const ret = this.back ? ' returning *' : ''
    let s
    if (this.act === 'delete') s = `delete from ${T} t${w}`
    else {
      const keys = Object.keys(this.act === 'update' ? this.set : this.rows[0]).filter((k) => (this.set || this.rows[0])[k] !== undefined), list = keys.map(q).join(', ')
      if (this.act === 'update') s = `update ${T} t set ${keys.map((k) => `${q(k)} = v.${q(k)}`).join(', ')} from jsonb_populate_record(null::${T}, ${this.arg(JSON.stringify(this.set))}::jsonb) v${w}`
      else s = `insert into ${T} (${list}) select ${list} from jsonb_populate_recordset(null::${T}, ${this.arg(JSON.stringify(this.rows))}::jsonb)` +
        (this.act === 'upsert' ? ` on conflict (${q(catalog.pk[this.table])}) do update set ${keys.map((k) => `${q(k)} = excluded.${q(k)}`).join(', ')}` : '')
    }
    if (!this.back) return s
    return this.act === 'update' || this.act === 'delete' ? `with x as (${s} returning t.*) select coalesce(jsonb_agg(to_jsonb(x)), '[]') d from x` : `with x as (${s}${ret}) select coalesce(jsonb_agg(to_jsonb(x)), '[]') d from x`
  }
  async go() {
    let sql
    try { sql = this.sql() } catch (e) { return { data: null, error: { message: e.message } } }
    let count = null
    if (this.count) {
      const c = await run(`select count(*)::int n from ${q(this.table)} t${this.where.length ? ` where ${this.where.join(' and ')}` : ''}`, this.args)
      if (c.error) return { ...c, count: null }
      count = c.data[0].n
      if (this.head) return { data: null, error: null, count }
    }
    const { data, error } = await run(sql, this.args)
      if (error) return { data: null, error, count }
    const list = this.act === 'select' || this.back ? data[0].d : null
    if (!this.one) return { data: list, error: null, count }
    if (!list.length && this.one === 'single') return { data: null, error: { message: 'no rows' } }
    return { data: list[0] ?? null, error: null }
  }
  then(a, b) { return this.go().then(a, b) }
}
for (const [k, op] of Object.entries(OPS)) Query.prototype[k] = function (c, v) { this.where.push(`t.${q(c)}::text ${op} ${this.arg(String(v))}`.replace('::text', ['gt', 'gte', 'lt', 'lte'].includes(k) ? '' : '::text')); return this }

async function rpc(name, args = {}) {
  const f = catalog.fns[name]
  if (!f) return { data: null, error: { message: `not in the trial: ${name}` } }
  const keys = Object.keys(args).filter((k) => args[k] !== undefined)
  const params = keys.map((k) => { const t = f.t[f.a.indexOf(k)]; return args[k] === null ? null : /json/.test(t) ? JSON.stringify(args[k]) : args[k] })
  const call = `public.${q(name)}(${keys.map((k, i) => `${q(k)} => $${i + 1}::${f.t[f.a.indexOf(k)]}`).join(', ')})`
  const { data, error } = await run(f.s ? `select coalesce(jsonb_agg(to_jsonb(r)), '[]') d from ${call} r` : f.r === 'void' ? `select null d from ${call}` : `select to_jsonb(${call}) d`, params)
  return error ? { data: null, error } : { data: data[0]?.d ?? null, error: null }
}

const bucketApi = (b) => ({
  async upload(path, blob, o = {}) {
    const { error } = await run('insert into storage.objects(bucket_id, name) values ($1, $2)', [b, path])
    if (error) return { data: null, error }
    files.set(`${b}/${path}`, blob.type || !o.contentType ? blob : new Blob([blob], { type: o.contentType }))
    return { data: { path }, error: null }
  },
  async download(path) {
    const { data, error } = await run('select 1 from storage.objects where bucket_id = $1 and name = $2', [b, path])
    const f = files.get(`${b}/${path}`)
    return error || !data.length || !f ? { data: null, error: error || { message: 'file not found' } } : { data: f, error: null }
  },
  async createSignedUrl(path) { const { data, error } = await this.download(path); return error ? { data: null, error } : { data: { path, signedUrl: address(data) }, error: null } },
  async createSignedUrls(paths) { return { data: await Promise.all(paths.map(async (p) => { const { data } = await this.createSignedUrl(p); return { path: p, signedUrl: data?.signedUrl || null } })), error: null } },
  async remove(paths) { paths.forEach((p) => files.delete(`${b}/${p}`)); return { data: [], error: null } },
  getPublicUrl: () => ({ data: { publicUrl: '' } }),
})

export function createClient() {
  const client = {
    from: (t) => new Query(t), rpc, storage: { from: bucketApi },
    auth: {
      getSession: async () => ({ data: { session: sessionOf() } }), getUser: async () => ({ data: { user: sessionOf()?.user || null } }), signOut: async () => ({}),
      onAuthStateChange(f) { listeners.add(f); return { data: { subscription: { unsubscribe: () => listeners.delete(f) } } } },
    },
    functions: { invoke: (name, { body }) => read(name, body, client, (path) => run('select lock_payroll_attachment($1)', [path], { admin: true })) },
    channel: () => ({ on() { return this }, subscribe() { return this }, unsubscribe() {} }), removeChannel() {},
  }
  return client
}
