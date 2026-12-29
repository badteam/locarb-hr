import { useEffect, useState, useCallback } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import Icon from '../components/Icon.jsx'

function RoleForm({ role, catalog, onClose, onSaved }) {
  const [name, setName] = useState(role?.name || '')
  const [desc, setDesc] = useState(role?.description || '')
  const [perms, setPerms] = useState(role?.permissions || [])
  const [scope, setScope] = useState(role?.branch_scope || 'all')
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  // the list is long: group it by system and let people search ("معدات", "تصوير", "روستر"...)
  const words = q.trim().split(/\s+/).filter(Boolean)
  const shown = catalog.filter((c) => !words.length || words.every((w) => (c.label + ' ' + (GROUP[c.app] || '')).includes(w)))
  const groups = []
  for (const c of shown) { const g = GROUP[c.app] || 'أخرى'; let x = groups.find((y) => y.g === g); if (!x) groups.push(x = { g, list: [] }); x.list.push(c) }
  const toggle = (k) => setPerms((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))

  const save = async (e) => {
    e.preventDefault()
    const row = { name, description: desc, permissions: perms, branch_scope: scope }
    const { error } = role ? await supabase.from('roles').update(row).eq('id', role.id) : await supabase.from('roles').insert(row)
    if (error) setErr(errMsg(error)); else { onSaved(); onClose() }
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet form" onSubmit={save}>
        <div className="sheet-head"><h2 style={{ fontSize: 20 }}>{role ? role.name : 'دور جديد'}</h2>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        <div className="field"><label htmlFor="rn">اسم الدور</label><input id="rn" className="input" placeholder="مثلاً: مشرف مطبخ" value={name} onChange={(e) => setName(e.target.value)} required /></div>
        <div className="field"><label htmlFor="rd">وصف قصير</label><input id="rd" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div className="field">
          <span className="lbl">يشوف</span>
          <div className="chips">
            <button type="button" className={'chip' + (scope === 'all' ? ' on' : '')} onClick={() => setScope('all')}>كل الفروع</button>
            <button type="button" className={'chip' + (scope === 'own' ? ' on' : '')} onClick={() => setScope('own')}>فرعه بس</button>
          </div>
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <strong style={{ fontSize: 14, marginBottom: 4 }}>الصلاحيات <span className="sub">({perms.length} مختارة)</span></strong>
          <input className="input" placeholder="🔍 دوّر على صلاحية: معدات، تصوير، روستر، رواتب..." value={q} onChange={(e) => setQ(e.target.value)} />
          {groups.map((g) => <div key={g.g} style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
            <div className="sub" style={{ fontWeight: 700 }}>{g.g}</div>
            {g.list.map((c) => <label key={c.key} className="check"><input type="checkbox" checked={perms.includes(c.key)} onChange={() => toggle(c.key)} /> {c.label}</label>)}
          </div>)}
          {!groups.length && <div className="sub">ما لقيت صلاحية بالكلمة دي</div>}
          <div className="sub" style={{ marginTop: 6 }}>كل الموظفين يقدرون يسجلون حضورهم ويشوفون مستنداتهم بدون صلاحيات إضافية.</div>
        </div>
        {err && <div className="error">{err}</div>}
        <button className="btn primary block">حفظ</button>
      </form>
    </div>
  )
}

// one name per system for the permissions list (29 Dec 2026: every page that has a permission gets its group, none left in «أخرى»)
const GROUP = { portal: 'البوابة', hr: 'الموظفين والحضور (HR)', legal: 'الشؤون القانونية', stock: 'المخزون والمشتريات', purchasing: 'المخزون والمشتريات', po: 'المخزون والمشتريات',
  quotes: 'عروض أسعار الموردين', photocount: 'الجرد بالصورة', meals: 'الوصفات والأطباق', chef: 'الشيفات', taste: 'الوصفات والأطباق', pastry: 'الوصفات والأطباق',
  devices: 'أجهزة البصمة والأبواب', review: 'الريفيو', qr: 'الريفيو', links: 'الموقع والروابط', web: 'الموقع والروابط',
  vacuum: 'الفاكيوم', vacuum_sales: 'الفاكيوم', vacuum_support: 'الفاكيوم', wallet: 'بيزات لوكارب', refunds: 'المرتجعات (Tap)', inbox: 'المحادثات',
  delivery: 'منصات التوصيل', housing: 'السكن والإيجارات', fleet: 'GPS السيارات', monitor: 'سند (المراقبة)', screens: 'الشاشات',
  apptest: 'تجربة النظام الجديد', claude: 'وصولي في Claude' }
// pages inside the HR app that stay owners-only and have no portal button of their own
const OWNER_PAGES_HR = ['الإعدادات (في الموارد البشرية)', 'البوابة المختصرة للجوال', 'مركز التنبيهات']

export default function Roles() {
  const [roles, setRoles] = useState([])
  const [catalog, setCatalog] = useState([])
  const [counts, setCounts] = useState({})
  const [members, setMembers] = useState({})
  const [apps, setApps] = useState([])
  const [editing, setEditing] = useState(undefined)
  const load = useCallback(() => {
    supabase.from('roles').select('*').order('created_at').then(({ data }) => setRoles(data || []))
    supabase.from('employees').select('role_id,full_name').eq('active', true).then(({ data }) => {
      const m = {}, n = {}
      ;(data || []).forEach((e) => { m[e.role_id] = (m[e.role_id] || 0) + 1; (n[e.role_id] = n[e.role_id] || []).push((e.full_name || '').trim()) })
      setCounts(m); setMembers(n)
    })
  }, [])
  useEffect(() => {
    load()
    supabase.from('permission_catalog').select('*').order('sort_order').then(({ data }) => setCatalog(data || []))
    supabase.from('portal_apps').select('key,name,active,for_staff').eq('active', true).order('sort_order').then(({ data }) => setApps(data || []))
  }, [load])
  const label = Object.fromEntries(catalog.map((c) => [c.key, c.label]))
  // a portal button with no permission behind it opens for the owners only, so it can't be given from here
  const ownersOnly = [...apps.filter((a) => !a.for_staff && !catalog.some((c) => c.app === a.key)).map((a) => (a.key === 'keys' ? `${a.name} (بدر بس)` : a.name)), ...OWNER_PAGES_HR]

  return (
    <div>
      <div className="page-head">
        <div><h1>الأدوار والصلاحيات</h1><div className="sub">أنت بس كمالك تقدر تعدّل هنا</div></div>
        <button className="btn primary" onClick={() => setEditing(null)}><Icon name="plus" /> دور جديد</button>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
        {roles.map((r) => (
          <button key={r.id} className="card" style={{ textAlign: 'right', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8 }} onClick={() => setEditing(r)}>
            <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
              <strong style={{ fontSize: 16 }}>{r.name}</strong>
              <span className="pill gray">{counts[r.id] || 0} موظف</span>
            </div>
            {r.description && <div className="sub">{r.description}</div>}
            <div className="sub">{r.branch_scope === 'all' ? 'كل الفروع' : 'فرعه بس'}</div>
            {members[r.id]?.length > 0 && members[r.id].length <= 6 && <div className="sub">{members[r.id].join('، ')}</div>}
            <div className="chips" style={{ gap: 6 }}>
              {r.permissions.length === 0 ? <span className="pill gray">بدون صلاحيات إضافية</span> : r.permissions.map((p) => <span key={p} className="pill ok" style={{ fontWeight: 500 }}>{label[p] || p}</span>)}
            </div>
          </button>
        ))}
      </div>
      {ownersOnly.length > 0 && catalog.length > 0 && (
        <div className="card" style={{ marginTop: 16, display: 'grid', gap: 8 }}>
          <strong>صفحات للملاك بس (ما تنعطى لدور)</strong>
          <div className="sub">هذي الصفحات ما لها صلاحية، فتفتح للملاك الثلاثة بس. لو تبي وحدة منها لموظف، اطلب فتح صلاحية لها.</div>
          <div className="chips" style={{ gap: 6 }}>{ownersOnly.map((n) => <span key={n} className="pill gray">{n}</span>)}</div>
        </div>
      )}
      {editing !== undefined && <RoleForm role={editing} catalog={catalog} onClose={() => setEditing(undefined)} onSaved={load} />}
    </div>
  )
}
