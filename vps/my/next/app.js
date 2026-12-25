// The new look of My LoCarb, trial. No network calls in this file on purpose: every action only changes the sample on this device.
const $ = (s, r = document) => r.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const KEY = 'locarb-my-next-2';
const fresh = () => ({ done: {}, fixed: {}, seen: 0, ask: [], tab: 'open', topics: DEMO.topics.map(t => ({ ...t, v: [...t.v], m: [...t.m] })), pick: {}, lang: 'ar', role: 0, on: 0, past: 0, tick: {} });
let S = fresh(); try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

const I = {
  home: '<path d="M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z"/>', cmd: '<path d="M3 17a9 9 0 0 1 18 0M12 17l4-6M3 20h18"/>',
  council: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.500 1.500M16.900 16.900l1.500 1.500M18.400 5.600l-1.500 1.500M7.100 16.900l-1.500 1.500"/>',
  proj: '<path d="M4 5h16M4 12h10M4 19h13"/>', apps: '<path d="M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 8 2.500 8h-17S6 15 6 9M10 20.500h4"/>', search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500a7.500 7.500 0 0 1 15 0"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', ok: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', send: '<path d="M20 4L3 11l7 3 3 7z"/>',
  cal: '<path d="M4 5.500h16v15H4zM4 10h16M8.500 3v4M15.500 3v4"/>', leave: '<path d="M12 21V11M12 11c0-4 3-6.500 7.500-6.500C19.500 9 17 11 12 11zM12 14c0-3-2.300-5-6.500-5 0 3.500 2 5 6.500 5z"/>', pay: '<path d="M3.500 6h17v12.500h-17z"/><circle cx="12" cy="12.200" r="2.800"/>',
  doc: '<path d="M6 3.500h8.500L19 8v12.500H6zM9 12h7M9 16h7"/>', wallet: '<path d="M4 7h15v12.500H4zM4 7l11-3.500V7M19 11.500h-4.500V15H19"/>', task: '<path d="M4 4h16v16H4zM8 12.200l2.800 2.800L16 9.500"/>', box: '<path d="M4 8l8-4 8 4v8.500l-8 4-8-4zM4 8l8 4 8-4M12 12v8.500"/>',
  pot: '<path d="M4 10h16v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM8 7V4M12 7V4M16 7V4"/>', bag: '<path d="M5 8h14l-1 12.500H6zM9 8V6a3 3 0 0 1 6 0v2"/>', chat: '<path d="M4 5h16v11H10l-4 4v-4H4z"/>', car: '<path d="M3 15v-4l3-5h10l4 5h1v4zM3 15h2.500M9.500 15h5M18.500 15H21"/><circle cx="7.500" cy="16.500" r="2"/><circle cx="16.500" cy="16.500" r="2"/>',
  star: '<path d="M12 3.500l2.700 5.500 6 .900-4.400 4.200 1 6-5.300-2.800-5.300 2.800 1-6L3.300 9.900l6-.900z"/>',
  finger: '<path d="M7 11a5 5 0 0 1 10 0v3M12 10.500V15M9.500 11a2.500 2.500 0 0 1 5 0c0 5-.500 7-1.500 9M7 14c0 2.500-.300 4-1 5.500M17 17l-.500 3"/>'
};
const ic = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
const band = (f, c = '', label = '') => `<div class="w ${c}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}><i style="width:${Math.round(f * 1000) / 10}%"></i></div>`;
const tag = t => `<span class="ex">${t}</span>`, NEW = tag('جديد');
const btn = (a, t, c = '') => `<button class="btn ${c}" data-a="${a}">${t}</button>`;
const unseen = () => DEMO.alerts.length - S.seen;
const bell = () => `<a class="bell" href="#alerts" aria-label="التنبيهات، ${unseen()} جديدة">${ic('bell')}<span class="t">التنبيهات</span>${unseen() ? `<span class="n">${unseen()}</span>` : ''}</a>`;
const head = (t, s = '', x = '') => `<div class="top"><div class="g" style="flex:1"><h1 tabindex="-1">${t}</h1>${s ? `<p class="mut">${s}</p>` : ''}</div>${x}${bell()}</div>`;
const back = (to, t) => `<div class="r" style="margin-bottom:10px"><a class="back g" href="#${to}">${ic('right')}${t}</a>${bell()}</div>`;
const pairs = a => a.map(([k, v]) => `<div class="vote"><span class="mut">${k}</span><span>${v}</span></div>`).join('');

/* owner pages */
const openDec = () => DEMO.decisions.filter(d => !S.done[d.id]);
const waiting = () => DEMO.projects.map((p, i) => ({ ...p, i })).filter(p => p.q && S.pick[p.i] == null);
const V = {
  home() {
    const o = openDec(), n = DEMO.total - o.length;
    return `<div class="hero"><div class="top"><div style="flex:1"><h1 tabindex="-1">مساء الخير يا بدر</h1><p class="mut">${DEMO.date}</p></div>${bell()}</div>
    <div class="r">${o.length ? `<span class="num big">${o.length}</span>` : ''}<div class="g"><h2>${o.length > 2 ? 'قرارات تنتظرك' : o.length === 2 ? 'قرارين ينتظرونك' : o.length ? 'قرار ينتظرك' : 'خلصت قراراتك اليوم'}</h2><p class="mut">خلصت ${n} من ${DEMO.total} اليوم</p></div></div></div>
    ${band(n / DEMO.total, '', `خلصت ${n} من ${DEMO.total}`)}
    <div class="in"><div class="cols"><section>${o.length ? '<h2>ينتظر قرارك</h2>' : '<p class="b7" style="padding:14px 0">ما في شي واقف عليك.</p>'}${o.map(d => `<div class="li"><div class="side2"><button class="g" data-a="dec:${d.id}"><h3>${d.t}</h3><p class="mut s">${d.s}</p></button><div class="acts">${d.see ? btn('dec:' + d.id, 'شوفها', 'p') : btn('yes:' + d.id, 'وافق', 'p')}${btn('no:' + d.id, 'ارفض')}</div></div></div>`).join('')}</section>
    <section class="pn"><h2>للعلم بس</h2>${DEMO.fyi.map(f => `<div class="li nb"><p class="b7">${f[0]}</p><p class="s ${f[2]}">${f[1]}</p></div>`).join('')}</section></div>
    <section class="only-l" style="margin-top:28px"><h2>الأنظمة</h2><div class="dir">${DEMO.systems.map(g => `<div><h3>${ic(g[0])}${g[1]}</h3>${g[2].map(x => `<button data-a="sys:${x}">${x}</button>`).join('')}</div>`).join('')}</div></section></div>`;
  },
  command() {
    const left = DEMO.problems.filter(p => !S.fixed[p.id]);
    return `<div class="in">${head('غرفة القيادة', DEMO.date + '، 9:12 مساءً')}
    <div class="stats"><div class="a"><p class="num" style="font-size:60px">5,412 <span style="font-size:23px">د.ك</span></p><p class="mut">مبيعات أمس، <b class="good b8">أعلى 1%</b> من الخميس اللي قبله</p></div>
    <div><p class="num" style="font-size:38px">61 <span class="mut" style="font-size:20px">من 74</span></p><p class="mut">على الدوام الحين</p></div><div><p class="num ${left.length ? 'warn' : 'good'}" style="font-size:38px">${left.length}</p><p class="mut">تحتاج تدخّل</p></div></div>
    <section style="margin-top:24px"><h2>مبيعات الفروع يوم بيوم</h2><div class="key" style="margin:6px 0 12px"><span>${cell(2)}مثل العادة أو أعلى</span><span>${cell(1)}أقل شوي</span><span>${cell(0)}نازل بقوة</span></div>
    <div class="edge"></div>${DEMO.branches.map((b, i) => `<button class="lm" data-a="br:${i}"><span class="b8 nm">${b[0]}</span><span class="c">${[...b[3]].map((k, j) => cell(+k, j < 4 ? 'x' : '')).join('')}</span><span class="num" style="font-size:19px">${b[1].toLocaleString('en')}</span><span class="s b8 pc ${b[2] >= 0 ? 'good' : b[2] < -15 ? 'bad' : 'warn'}">${b[2] >= 0 ? 'أعلى' : 'أقل'} ${Math.abs(b[2])}%</span></button>`).join('')}<div class="edge" style="margin-top:7px"></div>
    <p class="r mut s" style="margin-top:5px"><span class="g only-s">قبل 10 أيام</span><span class="g only-l">قبل 14 يوم</span><span>أمس</span></p></section>
    <div class="cols half" style="margin-top:26px"><section><h2>يحتاج تدخّل ${NEW}</h2>${left.length ? left.map(p => `<div class="li"><div class="r"><div class="g"><h3>${p.t}</h3><p class="s ${p.c}">${p.s}</p></div></div><div style="margin-top:10px">${btn('fix:' + p.id, p.b, 'sm')}</div></div>`).join('') : '<p class="b7" style="padding:14px 0">كل شي تمام.</p>'}</section>
    <section style="margin-top:4px"><h2 style="margin-bottom:8px">الدوام الحين</h2>${DEMO.shift.map(s => `<div class="st"><span class="b7">${s[0]}</span>${band(s[1] / s[2], 't')}<span><b class="b8">${s[1]}</b> <span class="mut">من ${s[2]}</span></span></div>`).join('')}</section></div>
    <section style="margin-top:28px" class="sp"><h2>اسأل عن أي شي</h2>${S.ask.map(q => `<div class="pn"><p class="mut s">سألت</p><p class="b8">${esc(q[0])}</p><p style="margin-top:6px">${esc(q[1])}</p></div>`).join('')}
    <form class="fbox ask" data-f="ask"><input name="q" autocomplete="off" aria-label="سؤالك" placeholder="اكتب سؤالك"><button aria-label="اسأل" class="warn">${ic('send')}</button></form><div class="chips">${DEMO.qa.map((q, i) => `<button data-a="q:${i}">${q[0]}</button>`).join('')}</div></section></div>`;
  },
  council() {
    const w = S.topics.filter(t => t.hot).length, tabs = [['open', `المفتوح ${S.topics.length}`], ['done', 'خلص 12'], ['log', 'السجل']];
    const body = S.tab === 'open' ? S.topics.map((t, i) => `<a class="li" href="#topic${i}"><div class="r" style="margin-bottom:8px"><h3 class="g">${esc(t.t)}</h3><b class="b8 s">${DEMO.stages[t.n]}</b></div>${steps(t.n)}<div class="r s" style="margin-top:6px"><span class="g b7 ${t.hot ? 'warn' : 'mut'}">${t.w}</span><span class="mut">${t.d}</span></div></a>`).join('')
      : S.tab === 'done' ? DEMO.doneTopics.map(t => `<div class="li"><h3>${t[0]}</h3><p class="s mut">${t[1]}</p></div>`).join('') + '<p class="mut s" style="padding:14px 0">هذي آخر 3 للمثال.</p>'
        : DEMO.log.map(t => `<div class="li"><p class="s mut">${t[0]}</p><h3>${t[1]}</h3><p class="s good b7">${t[2]}</p></div>`).join('');
    return `<div class="in">${head('مجلس الشركاء', w > 1 ? 'موضوعين ينتظرون رأي' : w ? 'موضوع واحد ينتظر رأي' : '')}
    <div class="tabs" role="tablist">${tabs.map(t => `<button role="tab" aria-selected="${S.tab === t[0]}" data-a="tab:${t[0]}">${t[1]}</button>`).join('')}</div>${body}<div style="margin-top:18px">${btn('newtopic', 'موضوع جديد', 'p')}</div></div>`;
  },
  topic(i) {
    const t = S.topics[i]; if (!t) return V.council();
    const me = t.v[1], need = t.n === 2 && !me;
    return `<div class="in">${back('council', 'المجلس')}<h1 tabindex="-1">${esc(t.t)}</h1><p style="margin:8px 0 16px">${esc(t.p)}</p>${steps(t.n)}<div class="steps s mut" style="margin-top:4px">${DEMO.stages.map((s, j) => `<span class="${j === t.n ? 'b8' : ''}" ${j === t.n ? 'style="color:var(--ink)"' : ''}>${s}</span>`).join('')}</div>
    <div class="cols half" style="margin-top:24px"><section><h2>رأي الشركاء ${NEW}</h2>${['الشريك الثاني', 'بدر', 'الشريك الثالث'].map((n, j) => `<div class="vote"><span>${n}</span><span class="b8 ${t.v[j] > 0 ? 'good' : t.v[j] < 0 ? 'bad' : 'warn'}">${t.v[j] > 0 ? 'موافق' : t.v[j] < 0 ? 'مو موافق' : j === 1 ? 'ننتظر رأيك' : 'ننتظر رأيه'}</span></div>`).join('')}
    ${need || t.n < 2 ? `<div class="acts eq">${btn(`vote:${i}:1`, 'موافق', 'p')}${btn(`vote:${i}:-1`, 'مو موافق')}</div>` : me && t.mine ? `<div style="margin-top:12px">${btn(`vote:${i}:0`, 'غيّر رأيي', 'sm')}</div>` : ''}</section>
    <section style="margin-top:22px"><h2>الكلام على الموضوع ${NEW}</h2>${t.m.map(m => `<div style="padding:9px 0"><p class="s mut">${m[0]}</p><p>${esc(m[1])}</p></div>`).join('') || '<p class="mut" style="padding:9px 0">ما في كلام للحين.</p>'}<form class="fbox" data-f="reply:${i}"><input name="q" autocomplete="off" aria-label="ردك" placeholder="اكتب ردك"><button aria-label="أرسل الرد" class="good">${ic('send')}</button></form></section></div></div>`;
  },
  projects() {
    const w = waiting(), b = DEMO.projects.map((p, i) => ({ ...p, i })).filter(p => !p.q || S.pick[p.i] != null);
    const row = (p, q) => `<div class="li pj"><a href="#project${p.i}"><h3>${p.t}</h3></a>${band(p.p / 100, 'm', p.p + '%')}<span class="num" style="font-size:19px">${p.p}%</span><div class="txt"><p class="s mut">${p.at}</p><p class="b7 ${q ? 'warn' : ''}">${q ? 'عليك' : 'الجاي'}: ${q ? p.nx : S.pick[p.i] != null ? p.af : p.nx}</p></div>${q ? `<a class="btn p sm" href="#project${p.i}">قرّر</a>` : '<span></span>'}</div>`;
    return `<div class="in">${head('المشاريع', '17 مشروع للوكارب')}${w.length ? `<h2>تنتظر كلمتك <span class="n">${w.length}</span></h2>${w.map(p => row(p, 1)).join('')}` : ''}
    <h2 style="margin-top:26px">نبني فيها الحين</h2>${b.map(p => row(p, 0)).join('')}<h2 style="margin:26px 0 10px">شغالة</h2><div class="pn sys" style="padding:12px 18px">${DEMO.running.map(x => `<span class="r b7" style="min-height:36px;gap:8px"><span class="good">${ic('ok')}</span>${x}</span>`).join('')}</div></div>`;
  },
  project(i) {
    const p = DEMO.projects[i]; if (!p) return V.projects(); const c = S.pick[i];
    return `<div class="in">${back('projects', 'المشاريع')}<h1 tabindex="-1" style="margin-bottom:14px">${p.t}</h1></div>${band(p.p / 100, '', p.p + '%')}<div class="in" style="padding-top:14px"><div class="r"><span class="num" style="font-size:46px">${p.p}%</span><p class="mut g">${p.q && c == null ? 'الخطوة الجاية عندك' : 'ماشي، ما عليك شي'}</p></div>
    ${p.q ? `<div class="pn" style="margin:18px 0 8px"><h2>${p.q} ${NEW}</h2>${c == null ? `<div class="acts eq">${p.o.map((o, j) => btn(`pick:${i}:${j}`, o, j ? '' : 'p')).join('')}</div>` : `<p style="margin:6px 0 12px">اخترت: <b class="b8">${p.o[c]}</b></p>${btn('unpick:' + i, 'غيّر اختياري', 'sm')}`}</div>` : ''}
    ${pairs([['وقفنا عند', p.at], [p.q ? 'بعد قرارك' : 'الجاي', p.q ? p.af : p.nx], ['آخر تحديث', 'اليوم 4:10 العصر']]).replaceAll('class="vote"', 'class="li" style="font-weight:700"').replaceAll('class="mut"', 'class="mut s" style="display:block"')}</div>`;
  },
  systems() {
    return `<div class="in">${head('الأنظمة')}<label class="fbox" style="margin-bottom:18px">${ic('search', 'mut')}<input id="find" type="search" autocomplete="off" placeholder="ابحث عن نظام" aria-label="ابحث عن نظام"></label>
    <div id="often"><p class="mut b7" style="margin-bottom:9px">تفتحها كل يوم</p><div class="quick">${DEMO.quick.map(q => `<button data-a="sys:${q[1]}">${ic(q[0])}${q[1]}</button>`).join('')}</div></div>
    ${DEMO.systems.map(g => `<details class="li grp"><summary><span class="good">${ic(g[0])}</span><span class="g" style="flex:1"><h3>${g[1]}</h3><span class="mut s pre">${g[2].slice(0, 3).join('، ')}</span></span><span class="mut">${g[2].length}</span><span class="mut">${ic('left', 'ar')}</span></summary><div class="sys">${g[2].map(x => `<button data-a="sys:${x}">${x}</button>`).join('')}</div></details>`).join('')}<p id="none" class="b7" style="padding:18px 0" hidden>ما لقينا نظام بهالاسم.</p>
    <div style="margin-top:20px" class="only-s"><a class="btn" href="#staff">${ic('user')}شوفها كموظف</a></div></div>`;
  },
  alerts() {
    return `<div class="in">${back('home', 'الرئيسية')}<h1 tabindex="-1">التنبيهات</h1>${DEMO.alerts.map((a, i) => `<a class="li" href="#${a[2]}"><div class="r"><div class="g"><h3>${a[0]}</h3><p class="mut s">${a[1]}</p></div>${i >= S.seen ? '<span class="dot" role="img" aria-label="ما شفته"></span>' : ''}</div></a>`).join('')}${unseen() ? `<div style="margin-top:18px">${btn('seen', 'شفتها كلها')}</div>` : ''}</div>`;
  }
};
const steps = n => `<div class="steps">${[0, 1, 2, 3].map(i => band(i <= n ? 1 : 0, 't')).join('')}</div>`;
function cell(k, c = '') {
  const d = (a, b, f, x = '') => `<path d="M${20 - a} 16 20 ${16 - b} ${20 + a} 16 20 ${16 + b}z" fill="${f}" ${x}/>`;
  return `<svg class="${c}" viewBox="0 0 40 32" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${k === 2 ? d(17, 13, '#C8A57C') + d(13, 9.4, '#161910') + d(9, 7.2, '#FF7A00') + d(3, 2.6, '#161910') : k === 1 ? d(14, 10.5, '#161910', 'stroke="#C8A57C" stroke-width="1.800"') : '<path fill="#D9432F" d="M1 2h38v28H1z"/><path fill="#fff" d="M18.800 8h2.400v9.500h-2.400zM18.800 20.500h2.400v3h-2.400z"/>'}</svg>`;
}

/* staff pages: one layout, filled by job and language */
const li = () => Math.max(0, LANGS.findIndex(l => l[0] === S.lang)), t_ = k => UI[k][li()], L = a => a[li()], role = () => ROLES[S.role] || ROLES[0];
const count = () => role().x.filter((_, i) => S.tick[S.role + '.' + i]).length, pts = () => 31 + count();
const nw = () => tag(t_('isnew'));
const sbell = () => `<a class="bell" href="#inbox" aria-label="${t_('bell')}">${ic('bell')}<span class="t">${t_('bell')}</span><span class="n">2</span></a>`;
const langBtn = () => `<button class="lang" data-a="langs" aria-label="${t_('lang')}">${LANGS[li()][1]}</button>`;
const shead = (t, s = '') => `<div class="top"><div style="flex:1"><h1 tabindex="-1">${t}</h1>${s ? `<p class="mut">${s}</p>` : ''}</div>${langBtn()}${sbell()}</div>`;
const tasks = () => { const x = role().x; return `<div class="r"><h2 class="g">${t_('tasks')} ${nw()}</h2><span class="mut">${OF[S.lang](count(), x.length)}</span></div>${x.map((t, i) => { const d = S.tick[S.role + '.' + i]; return `<div class="li"><div class="r"><button class="tick ${d ? 'on' : ''}" ${d ? '' : 'disabled'} data-a="untick:${i}" aria-label="${esc(L(t[2]))}">${d ? ic('ok') : ''}</button><h3 class="g ${d ? 'mut' : ''}">${L(t[2])}</h3>${d ? `<span class="s good b7">${t_('done')}</span>` : btn('task:' + i, t_({ snap: 'snap', num: 'start', tick: 'tick' }[t[0]]), 'sm')}</div></div>`; }).join('')}`; };
const day = (j, w = 'long') => new Intl.DateTimeFormat(S.lang, { weekday: w, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 26 + j)));
const week = n => [0, 1, 0, 0, 1, 0].slice(0, n).map((h, j) => `<div class="vote"><span>${day(j)}</span><span class="mut">${j === 1 ? t_('off') : t_('hours')[h]}</span></div>`).join('');
const tiles = () => `<div class="quick" style="margin-top:18px">${['leave', 'pay', 'doc', 'chat'].map((k, i) => i < 3 ? `<button data-a="tile:${k}:${i}">${ic(k)}${t_('tiles')[i]}</button>` : `<a href="#inbox">${ic(k)}${t_('tiles')[i]}</a>`).join('')}</div>`;
const cheer = () => { const c = count(), n = role().x.length; return t_(c === n ? 'cheer2' : c ? 'cheer1' : 'cheer0'); };
// seven days: a woven diamond is a day with every task done; today weaves itself when the last task is ticked
const diamonds = () => { const full = count() === role().x.length; return `<div class="wk">${[...WEEK].map((k, j) => `<span class="${j === 6 ? 'now' : ''}">${j < 6 ? gem(+k) : gem(full ? 2 : 0)}<small>${day(j, 'short').replace(/^ال/, '')}</small></span>`).join('')}</div>`; };
const gem = k => { const d = (a, b, f, x = '') => `<path d="M${20 - a} 16 20 ${16 - b} ${20 + a} 16 20 ${16 + b}z" fill="${f}" ${x}/>`; return `<svg viewBox="0 0 40 32" aria-hidden="true">${k === 2 ? d(18, 14, '#14A04B') + d(14, 10.5, '#fff') + d(10, 7.8, '#F07C00') + d(3.4, 2.8, '#fff') : d(15, 11.5, '#fff', `stroke="${k ? '#14A04B' : '#B7C9B6'}" stroke-width="2" ${k ? '' : 'stroke-dasharray="3 3"'}`)}</svg>`; };
const pointsBox = () => `<p class="good b8" style="font-size:18px">${cheer()}</p><div class="r" style="margin:4px 0 10px"><span class="num" style="font-size:46px">${pts()}</span><span class="mut g">${t_('points')}</span></div>${diamonds()}`;
const meter = (t, big, f, s, x = '') => `<div class="mt"><div class="r"><h3 class="g">${t}${x}</h3><span class="num good" style="font-size:23px" dir="ltr">${big}</span></div>${band(f, 't')}<p class="s mut">${s}</p></div>`;
const own = () => { const m = role().m; return meter(L(m[0]), m[1], m[2], t_('self')); };
Object.assign(V, {
  staff() {
    const r = role(), h = 8 - S.past;
    return `<div class="hero"><div class="top"><div style="flex:1"><h1 tabindex="-1">${S.on ? (h ? LEFT[S.lang](h) : t_('over')) : t_('hi')}</h1></div>${langBtn()}${sbell()}</div><p class="b7">${L(r.n)}${S.lang === 'ar' ? '،' : ','} ${L(r.at)}</p><p class="mut" style="margin-bottom:14px">${t_('shift')}</p>
    ${S.on ? `<div class="r" style="flex-wrap:wrap">${btn('punch', t_('out'))}${h ? btn('fwd', t_('fwd')) : ''}</div>` : `<button class="punch" data-a="punch">${ic('finger')}<span><b>${t_('inn')}</b><span class="mut">${t_('inside')}</span></span></button>`}</div>${band(S.on ? S.past / 8 : 0, '', S.on ? S.past + '/8' : '')}
    <div class="in"><div class="cols half"><section class="pn">${pointsBox()}<a class="r good b8 lk" href="#points">${t_('more')} ${ic(S.lang === 'ar' ? 'left' : 'right')}</a></section>
    <section>${tasks()}</section></div><div class="cols half" style="margin-top:26px"><section>${r.d.map(d => `<div class="mt"><div class="r"><h3 class="g">${L(d[0])}</h3><span class="mut">${OF[S.lang](d[1], d[2])}</span></div>${band(d[1] / d[2], 't')}</div>`).join('')}</section><section><h2 style="margin-bottom:4px">${t_('next')}</h2>${week(3)}${tiles()}</section></div></div>`;
  },
  tasks: () => `<div class="in">${shead(t_('nav')[1], L(role().n))}${tasks()}</div>`,
  points() {
    const r = role(), b = Math.min(1, .55 + count() * .05);
    return `<div class="in">${shead(t_('nav')[2], L(r.n))}<section class="pn">${pointsBox()}<p class="s mut" style="margin-top:8px">${t_('days')}</p></section><div class="cols half" style="margin-top:10px"><section>${own()}${r.br ? meter(t_('growth'), '+9%', .62, t_('growthS')) : ''}</section>
    <section>${meter(t_('bonus'), Math.round(b * 100) + '%', b, t_('bonusS'), ' ' + tag(t_('sample')))}<ul>${t_('steps').map((s, i) => { const ok = i === 1 ? count() === r.x.length : i === 0; return `<li class="r vote" style="justify-content:flex-start"><span class="${ok ? 'good' : 'mut'}">${ok ? ic('ok') : gem(0).replace('<svg', '<svg width="22"')}</span><span class="${ok ? '' : 'mut'}">${s}</span></li>`; }).join('')}</ul></section></div></div>`;
  },
  schedule: () => `<div class="in">${shead(t_('nav')[3], L(role().n))}${week(6)}</div>`,
  inbox: () => `<div class="in">${shead(t_('bell'))}${t_('msgs').map(m => `<div class="li"><p class="b7">${m}</p></div>`).join('')}</div>`,
  me: () => `<div class="in">${shead(t_('nav')[4], L(role().n))}${tiles()}<div class="r" style="margin-top:22px;flex-wrap:wrap">${btn('langs', t_('lang') + ': ' + LANGS[li()][1])}</div></div>`
});
const STAFF = ['staff', 'tasks', 'points', 'schedule', 'inbox', 'me'];
const SNAV = [['staff', 'home'], ['tasks', 'task'], ['points', 'star'], ['schedule', 'cal'], ['me', 'user']];
const NAV = [['home', 'home', 'الرئيسية', 'الرئيسية'], ['command', 'cmd', 'القيادة', 'غرفة القيادة'], ['council', 'council', 'المجلس', 'مجلس الشركاء'], ['projects', 'proj', 'المشاريع', 'المشاريع'], ['systems', 'apps', 'الأنظمة', 'كل الأنظمة']];

/* draw */
function route() { const m = /^#?([a-z]+)(\d*)$/.exec(location.hash) || []; return V[m[1]] ? [m[1], m[2] === '' ? undefined : +m[2]] : ['home']; }
function draw(moved) {
  const [v, n] = route(), st = STAFF.includes(v), sl = st && S.lang !== 'ar', on = { topic: 'council', project: 'projects', alerts: 'home', inbox: 'staff' }[v] || v, H = document.documentElement;
  H.lang = st ? S.lang : 'ar'; H.dir = sl ? 'ltr' : 'rtl'; H.dataset.look = v === 'command' ? 'dark' : 'light';
  const f = document.activeElement?.dataset?.a;
  $('#trial').innerHTML = `<span>${st ? t_('trial') : UI.trial[0]}</span>${st ? `<button data-a="jobs">${t_('job')}: ${L(role().n)}</button><a href="#home">${t_('owner')}</a>` : '<button data-a="info">شنو يشتغل فيها؟</button><a href="#staff">شوفها كموظف</a>'}`;
  const items = st ? SNAV.map((x, i) => [x[0], x[1], t_('nav')[i], t_('nav')[i]]) : NAV, cnt = { home: openDec().length, council: S.topics.filter(t => t.w === 'رأيك أنت').length, projects: waiting().length };
  const cur = k => k === on ? 'aria-current="page"' : '';
  $('#dock').innerHTML = items.map(x => `<a href="#${x[0]}" ${cur(x[0])}>${ic(x[1])}${x[2]}</a>`).join('');
  $('#side').innerHTML = `<div class="logo">${sl ? 'LoCarb' : 'لوكارب'}</div>${items.map(x => `<a href="#${x[0]}" ${cur(x[0])}>${ic(x[1])}${x[3]}${!st && cnt[x[0]] ? `<span class="n">${cnt[x[0]]}</span>` : ''}</a>`).join('')}`;
  $('#page').innerHTML = V[v](n);
  if (moved) { window.scrollTo(0, 0); $('#page h1')?.focus({ preventScroll: true }); } else if (f) $(`#page [data-a="${CSS.escape(f)}"]`)?.focus({ preventScroll: true });
}
const go = () => { save(); draw(); };
let tt; function toast(t, undo) {
  const b = $('#toast'), st = STAFF.includes(route()[0]); clearTimeout(tt);
  b.innerHTML = `<span>${t}</span>${undo ? `<button>${st ? t_('undo') : 'تراجع'}</button>` : ''}`; b.hidden = false; if (undo) $('button', b).onclick = () => { b.hidden = true; undo(); go(); };
  tt = setTimeout(() => b.hidden = true, 6000);
}
const EX = 'مثال بس، ما انرسل شي';
const dlg = $('#sheet');
function sheet(t, body) { dlg.innerHTML = `<div class="sh"><div class="hd"><h2>${t}</h2><button data-a="close" aria-label="${STAFF.includes(route()[0]) ? t_('close') : 'سكّر'}">${ic('x')}</button></div>${body}</div>`; if (!dlg.open) dlg.showModal(); }
const close = () => dlg.open && dlg.close();

const A = {
  close, info() {
    sheet('شنو يشتغل بهالنسخة؟', `<div><h3>تضغطه ويتحرك</h3><p>الموافقة والرفض، رأيك في المجلس، قرارات المشاريع، البحث، وصفحة كل وظيفة: البصمة، المهام، النقاط، واللغة.</p></div><div><h3>كله مثال</h3><p>الأسماء والأرقام مو حقيقية، وما في زر يرسل لأحد أو يغيّر شي في النظام. «اسأل» يعرف 3 أسئلة بس.</p></div><div><h3>اللي عليه ${NEW}</h3><p>مو موجود في البوابة اليوم ويحتاج بناء: أزرار الحل، رأي الشركاء والكلام داخل الموضوع، القرار من المشاريع، ومهام الشفت والنقاط والبونس. شروط البونس ومبلغه ما تقررت. والهندي والنيبالي والفلبيني ترجمة تحتاج مراجعة.</p></div><div><h3>البوابة الحالية</h3><p>مثل ما هي، وهذي صفحة منفصلة عنها.</p></div>${btn('reset', 'رجّع المثال من أوله')}`);
    dlg.dir = 'rtl';
  },
  reset() { S = fresh(); close(); go(); toast('رجع المثال من أوله'); },
  dec(id) { const d = DEMO.decisions.find(x => x.id === id); sheet(d.t, `<div>${pairs(d.more)}</div><div class="acts eq">${btn('yes:' + id, 'وافق', 'p')}${btn('no:' + id, 'ارفض')}</div>`); },
  yes(id) { S.done[id] = 1; close(); go(); toast('وافقت. ' + EX, () => delete S.done[id]); },
  no(id) { S.done[id] = -1; close(); go(); toast('رفضت. ' + EX, () => delete S.done[id]); },
  sys(n) { toast(`بالنسخة الحقيقية يفتح لك: ${n}`); },
  seen() { S.seen = DEMO.alerts.length; go(); },
  br(i) {
    const b = DEMO.branches[i], days = [...b[3]].slice(-7).map((k, j, a) => j === a.length - 1 ? b[1] : Math.round(b[1] * (k === '2' ? 1.02 + ((j * 7 + i * 3) % 5) / 60 : k === '1' ? .93 : .84) / (b[2] < -15 ? .82 : 1)));
    const names = ['الجمعة', 'السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'], mx = Math.max(...days);
    sheet(b[0], `<p class="mut">مبيعات آخر 7 أيام، بالدينار</p><div class="days">${days.map((d, j) => `<p><span>${names[j]}</span><span class="bar"><i class="${b[3].slice(-7)[j] === '0' ? 'b' : ''}" style="width:${d / mx * 100}%"></i></span><b class="b8">${d.toLocaleString('en')}</b></p>`).join('')}</div>`);
  },
  fix(id) {
    const p = DEMO.problems.find(x => x.id === id);
    if (p.done) { S.fixed[id] = 1; go(); toast(`${p.done}. ${EX}`, () => delete S.fixed[id]); }
    else sheet(p.t, `${p.why ? `<p>${p.why}</p>` : `<div>${pairs(p.cmp)}</div>`}${btn('next:' + id, p.next, 'p')}`);
  },
  next(id) { S.fixed[id] = 1; close(); go(); toast(EX, () => delete S.fixed[id]); },
  q(i) { ask(...DEMO.qa[i]); },
  tab(t) { S.tab = t; go(); },
  vote(i, v) {
    const t = S.topics[i], o = JSON.stringify(t); v = +v; t.v[1] = v; t.mine = 1;
    if (v > 0 && t.v.every(x => x > 0)) { t.n = 3; t.w = 'اتفقتوا، يبدأ التنفيذ'; t.hot = 0; } else if (!v) { t.n = Math.min(t.n, 2); t.w = 'رأيك أنت'; t.hot = 1; } else if (v < 0) { t.n = 1; t.w = 'رجع للنقاش'; t.hot = 0; }
    go(); if (v) toast((v > 0 ? 'سجّلنا موافقتك. ' : 'رجع الموضوع للنقاش. ') + EX, () => { S.topics[i] = JSON.parse(o); });
  },
  newtopic() { sheet('موضوع جديد', `<form data-f="topic" class="sp"><label class="sp" style="gap:6px"><span class="b7">شنو الموضوع؟</span><input class="f" name="q" required maxlength="60" autocomplete="off"></label><label class="sp" style="gap:6px"><span class="b7">اشرحه بسطر</span><input class="f" name="p" maxlength="140" autocomplete="off"></label><button class="btn p">أضفه</button></form>`); },
  pick(i, j) { S.pick[i] = +j; go(); toast('سجّلنا اختيارك. ' + EX, () => delete S.pick[i]); },
  unpick(i) { delete S.pick[i]; go(); },
  punch() { S.on = S.on ? 0 : 1; S.past = 0; go(); toast(t_('ex')); },
  fwd() { S.past = Math.min(8, S.past + 2); go(); },
  langs() { sheet(t_('lang'), `<div>${LANGS.map((l, i) => `<button class="li pk" data-a="lang:${l[0]}" lang="${l[0]}"><span class="r"><b class="b8 g">${l[1]}</b>${l[0] === S.lang ? `<span class="good">${ic('ok')}</span>` : ''}</span>${i > 1 ? `<span class="s mut">${UI.check[i]}</span>` : ''}</button>`).join('')}</div>`); },
  lang(l) { S.lang = l; close(); go(); },
  jobs() { sheet(t_('pick'), `<div class="jobs">${ROLES.map((r, i) => `<button class="btn ${i === S.role ? 'p' : ''}" data-a="job:${i}">${L(r.n)}</button>`).join('')}</div>`); },
  job(i) { S.role = +i; S.on = 0; S.past = 0; close(); save(); if (route()[0] === 'staff') { draw(true); } else location.hash = 'staff'; },
  task(i) {
    const t = role().x[i], k = S.role + '.' + i; if (!S.on) return toast(t_('first'));
    if (t[0] !== 'num') { S.tick[k] = 1; go(); return toast(`${t_('plus')}. ${t[0] === 'snap' ? t_('cam') + ' ' : ''}${t_('ex')}`, () => delete S.tick[k]); }
    sheet(L(t[2]), `<form data-f="tick:${i}" class="sp"><label class="sp" style="gap:6px"><span class="b7">${L(Q[t[1]])}</span><input class="f" name="q" inputmode="decimal" required autocomplete="off"></label><button class="btn p">${t_('save')}</button></form>`);
  },
  untick(i) { delete S.tick[S.role + '.' + i]; go(); },
  tile(k, i) { sheet(t_('tiles')[i], `<div>${pairs(t_(k))}</div>`); }
};
function ask(q, a) { S.ask = [...S.ask.slice(-2), [q, a]]; go(); }
const F = {
  ask(d) { const q = d.q.trim(); if (!q) return; const k = DEMO.qa.find(x => x[0].replace('؟', '') === q.replace(/[؟?]/g, '').trim()); ask(q, k ? k[1] : 'هذي نسخة تجربة وتعرف الأسئلة الجاهزة بس. بالنسخة الحقيقية تجاوب من أرقام الشركة.'); },
  reply(d, i) { if (!d.q.trim()) return; S.topics[i].m.push(['بدر', d.q.trim()]); go(); toast(EX); },
  topic(d) { S.topics.push({ t: d.q.trim() || 'موضوع بدون اسم', n: 0, w: 'أول كلام', d: 'بدون موعد', p: d.p.trim(), v: [0, 0, 0], m: [] }); S.tab = 'open'; close(); save(); location.hash = 'topic' + (S.topics.length - 1); toast('انضاف الموضوع. ' + EX); },
  tick(d, i) { const k = S.role + '.' + i; S.tick[k] = 1; close(); go(); toast(`${t_('plus')}. ${t_('ex')}`, () => delete S.tick[k]); }
};
const init = () => {
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) { const [a, ...p] = b.dataset.a.split(':'); dlg.removeAttribute('dir'); A[a](...p); } else if (e.target === dlg) close(); });
  document.addEventListener('submit', e => { const f = e.target.closest('[data-f]'); if (!f) return; e.preventDefault(); const [a, p] = f.dataset.f.split(':'); F[a](Object.fromEntries(new FormData(f)), p); });
  document.addEventListener('input', e => {
    if (e.target.id !== 'find') return; const q = e.target.value.trim(); let any = 0;
    document.querySelectorAll('.grp').forEach(g => { let k = 0; g.querySelectorAll('.sys button').forEach(b => { const y = !q || b.textContent.includes(q) || $('h3', g).textContent.includes(q); b.hidden = !y; k += y; }); g.hidden = !k; g.open = !!q && !!k; $('.pre', g).hidden = !!q; any += k; });
    $('#often').hidden = !!q; $('#none').hidden = !!any;
  });
  window.addEventListener('hashchange', () => { close(); draw(true); }); draw();
};
init();
