const loadScript = src => new Promise((res, rej) => {
  const old = document.querySelector(`script[data-lib="${src}"]`);
  if (old) return old.dataset.ready ? res() : old.addEventListener('load', res, { once: true });
  const sc = document.createElement('script'); sc.src = src; sc.dataset.lib = src;
  sc.onload = () => { sc.dataset.ready = '1'; res(); }; sc.onerror = () => rej(new Error('load'));
  document.head.append(sc);
});
async function ensurePdfJs() {
  if (!window.pdfjsLib) await loadScript('/vendor/pdf.min.js');
  try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.js'; } catch { }
  return window.pdfjsLib;
}
async function ensurePdfTools() {
  if (!window.html2canvas) await loadScript('/vendor/html2canvas.min.js');
  if (!window.jspdf) await loadScript('/vendor/jspdf.umd.min.js');
}
const $ = (s, r = document) => r.querySelector(s);
const prefersLight = () => matchMedia('(prefers-color-scheme: light)').matches;
const themeNow = () => localStorage.getItem('bk:theme') || (prefersLight() ? 'light' : 'dark');
const applyTheme = t => { document.documentElement.dataset.theme = t; };
applyTheme(themeNow());
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (!localStorage.getItem('bk:theme')) applyTheme(themeNow()); });
const app = $('#app');
const S = { cur: null, track: localStorage.getItem('bk:track'), elective: localStorage.getItem('bk:elective'), subject: localStorage.getItem('bk:subject') || 'arabic' };

/* ---------------- حفظ + سلسلة الدراسة ---------------- */
const LS = { get(k, d) { try { const v = JSON.parse(localStorage.getItem('bk:' + k)); return v == null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem('bk:' + k, JSON.stringify(v)); } catch { } } };
const todayKey = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
function bumpDay() {
  const t = todayKey(), st = LS.get('streak', { last: '', n: 0 });
  if (st.last === t) return st.n || 0;
  const y = new Date(Date.now() - 86400000), yk = y.getFullYear() + '-' + (y.getMonth() + 1) + '-' + y.getDate();
  const n = st.last === yk ? (st.n || 0) + 1 : 1;
  LS.set('streak', { last: t, n }); return n;
}
const streakN = () => { const st = LS.get('streak', { last: '', n: 0 }); return st.last === todayKey() ? (st.n || 0) : 0; };
const savedAll = () => LS.get('saved', []);
function saveItem(lessonId, lessonTitle, q, a) {
  const all = savedAll().filter(x => !(x.lesson === lessonId && x.q === q));
  all.unshift({ lesson: lessonId, title: lessonTitle || '', q: String(q || '').slice(0, 300), a: String(a || '').slice(0, 2000), at: Date.now() });
  LS.set('saved', all.slice(0, 200)); toast('اتحفظ في المحفوظات');
}
/* ---------------- محادثات محفوظة على الجهاز ---------------- */
const CHATS_MAX = 30, MSG_CAP = 80, CHAT_CHARS = 40000;
const chatsAll = () => { const a = LS.get('chats', []); return Array.isArray(a) ? a : []; };
const chatsSet = a => LS.set('chats', a.slice(0, CHATS_MAX));
const newChatId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function chatTitle(t) {
  let s = String(t || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(ازاي|إزاي|ايه|إيه|اشرحلي|اشرح|فسّر|فسر|قولّي|قولي|ممكن|لو سمحت|عايز أعرف|عايز)\s+/g, '');
  s = s.replace(/^[«"']+|[»"'.؟?،,:]+$/g, '').trim();
  const cut = s.search(/[؟?:]/);
  if (cut > 7) s = s.slice(0, cut).trim();
  if (s.length > 44) s = s.slice(0, 44).replace(/\s+\S*$/, '') + '…';
  return s || 'محادثة جديدة';
}
const chatGet = id => chatsAll().find(c => c.id === id) || null;
function chatUpsert(c) {
  c.at = Date.now();
  const all = chatsAll().filter(x => x.id !== c.id);
  all.unshift(c); chatsSet(all);
}
function chatDrop(id) { chatsSet(chatsAll().filter(c => c.id !== id)); }
function chatWipe() { try { localStorage.removeItem('bk:chats'); localStorage.removeItem('bk:chatcur'); } catch { } }
function chatTrim(c) {
  if (c.items.length > MSG_CAP) c.items = c.items.slice(-MSG_CAP);
  while (c.items.length && c.items[0].r === 'a') c.items.shift();
  while (c.items.length > 2 && JSON.stringify(c).length > CHAT_CHARS) c.items.splice(0, 2);
  return c;
}
const saveBtn = (lessonId, title, q, a) => `<button class="sv" data-sv="${encodeURIComponent(JSON.stringify([lessonId, title, q, a]))}">حفظ السؤال</button>`;
const TRACKS = {
  med: { name: 'الطب وعلوم الحياة', sub: 'الرياضيات أو الفيزياء', icon: '<path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z" fill="currentColor"/>', electives: ['رياضيات', 'فيزياء'] },
  eng: { name: 'الهندسة وعلوم الحاسب', sub: 'الكيمياء أو البرمجة والذكاء الاصطناعي', icon: '<path d="M12 2l2 3 3.5-.5.5 3.5 3 2-2 3 1 3.5-3.5 1-1.5 3.5-3-2-3 2L7.5 20.5 4 19.5l1-3.5-2-3 3-2 .5-3.5L10 7z M12 9a3 3 0 100 6 3 3 0 000-6z" fill="currentColor" fill-rule="evenodd"/>', electives: ['كيمياء', 'برمجة'] },
  biz: { name: 'الأعمال', sub: 'المحاسبة أو إدارة الأعمال', icon: '<path d="M3 20h18v2H3zM5 11h3v8H5zM10.5 6h3v13h-3zM16 13h3v6h-3z" fill="currentColor"/>', electives: ['محاسبة', 'إدارة أعمال'] },
  arts: { name: 'الآداب والفنون', sub: 'علم النفس أو لغة أجنبية ثانية', icon: '<path d="M4 4h7a3 3 0 013 3v13a3 3 0 00-3-3H4zM20 4h-3a3 3 0 00-3 3v13a3 3 0 013-3h3z" fill="currentColor"/>', electives: ['علم نفس', 'لغة أجنبية ثانية'] },
};
const COMMON = [
  { id: 'arabic', name: 'اللغة العربية', sub: 'مادة أساسية · في المجموع' },
  { id: 'english', name: 'اللغة الأجنبية الأولى', sub: 'مادة أساسية · في المجموع' },
  { id: 'history', name: 'التاريخ المصري', sub: 'مادة أساسية · في المجموع' }
];
const ELECTIVE_SUBJECT = { 'فيزياء': 'physics', 'كيمياء': 'chem', 'إدارة أعمال': 'biz', 'رياضيات': 'math', 'برمجة': 'prog', 'علم النفس': 'psych', 'محاسبة': 'acct', 'فرنساوي': 'fr', 'لغة أجنبية ثانية': 'fr' };
const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ar = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const en = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');
const __bkCss = `
<style>
html,body{overflow-x:hidden}
.chat,.chat *{max-width:100%}
.pdfbtns{flex-wrap:wrap;overflow:hidden}
.pdfbtns .btn{flex:0 0 auto;white-space:nowrap}
.dial{display:flex;gap:6px;justify-content:flex-start;align-items:center;padding:6px 2px}
.dial button{font:inherit;font-size:12.5px;padding:6px 16px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--mut);cursor:pointer;transition:.15s}
.dial button.on{background:var(--gold);color:var(--gold-ink);border-color:var(--gold);font-weight:600}
.mbtn{display:inline-flex;align-items:center;gap:6px;margin:10px 0 0;padding:8px 16px;font-size:13px;border:1px solid var(--gold);color:var(--gold);background:transparent;border-radius:999px;cursor:pointer}
.mbtn:active{transform:scale(.97)}
.msg.a .body{padding:4px 12px 6px}
.msg .body h2{font-size:17px;line-height:1.8;margin:10px 0 8px;padding-top:2px;overflow:visible}
.msg .body p{margin:0 0 8px}
.pdfbtns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%;margin-top:10px}
.pdfbtns .btn{width:100%;min-width:0;justify-content:center;white-space:normal;text-align:center}
.pdfbtns .btn:only-child{grid-column:1/-1}

</style>`;
try { if (!document.getElementById('bk-css')) { const d = document.createElement('div'); d.id = 'bk-css'; d.innerHTML = __bkCss; document.head.append(...d.childNodes); } } catch (e) {}
const dialect = () => localStorage.getItem('bk:dialect') || 'ammiya';

function chrome(inner, opts = {}) {
  const t = S.track ? TRACKS[S.track] : null;
  const f = currentLesson();
  const pill = opts.pill || (f ? f.l.title : (t ? t.name : 'بكالوريا'));
  const pillHref = opts.pillHref || (f ? '#/subject/' + S.subject : '#/');
  const here = (location.hash || '#/').replace(/^#/, '');
  const cur = here.split('/')[1] || '';
  app.innerHTML = `<div class="page${opts.full ? ' full' : ''}">
    <header class="top">
      <button class="icon-btn" id="menu" aria-label="القائمة">${icon('<path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>')}</button>
      <a class="brandpill" href="${pillHref}"><i>ب</i><span>${esc(pill)}</span></a>
      <button class="icon-btn" id="th" aria-label="الوضع الليلي والنهاري"></button>
    </header>
    ${inner}
    ${opts.bare ? '' : `<footer class="foot">بكالوريا · تانية بكالوريا</footer>`}
  </div>
  <div class="dr-scrim" id="ds"></div>
  <aside class="drawer" id="dr" aria-hidden="true">
    <div class="dr-h"><img class="drl" src="/icons/icon-96.png" alt="بكالوريا" width="38" height="38"><div><b>بكالوريا</b><span>تانية بكالوريا</span></div></div>
    <nav>
      <a href="#" id="bkRateLink"><span>قيّم التطبيق</span></a>
      <a href="#/" class="${cur === '' ? 'on' : ''}">الشات${icon(ICONS.chat)}</a>
      <a href="#/subjects" class="${['subjects', 'subject', 'lesson'].includes(cur) ? 'on' : ''}">المواد والدروس${icon(ICONS.book)}</a>
      <a href="#/saved" class="${cur === 'saved' ? 'on' : ''}">المحفوظات${icon(ICONS.book)}</a>
      <a href="#/library" class="${cur === 'library' ? 'on' : ''}">المكتبة${icon(ICONS.book)}</a>
      <a href="#/system" class="${cur === 'system' ? 'on' : ''}">نظام البكالوريا${icon(ICONS.info)}</a>
    </nav>
    <div class="dr-sep"></div>
    <div class="dr-ch" id="drCh"></div>
    <div class="dr-sep"></div>
    <button class="dr-row" id="th2">الوضع الليلي<i class="sw" id="sw"><b></b></i></button>
    <button class="dr-row" id="clr">امسح الكاش<span id="csz" style="margin-inline-start:auto;font-size:12px;opacity:.6"></span></button>
    <div class="dr-foot">سلسلة الدراسة: <b>${ar(streakN())}</b> ${streakN() === 1 ? "يوم" : "أيام"}<br>بكالوريا · تانية بكالوريا</div>
  </aside>`;
  const th = $('#th');
  const paintTh = () => { const dark = document.documentElement.dataset.theme !== 'light';
    th.innerHTML = dark ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.6" fill="currentColor"/><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7"/></g></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M20 14.5A8.2 8.2 0 019.5 4 8.5 8.5 0 1020 14.5z" fill="currentColor"/></svg>'; };
  paintTh();
  th.onclick = () => { const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; localStorage.setItem('bk:theme', next); applyTheme(next); paintTh(); };
  const clrB = $('#clr'), cszB = $('#csz');
  if (cszB) { cszB.textContent = window.__bkCacheLabel || ''; try { navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage({ type: 'stats' }); } catch (e) { } }
  if (clrB) clrB.onclick = () => { try { navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage({ type: 'clear' }); } catch (e) { } };
  const dr = $('#dr'), ds = $('#ds');
  const openDr = o => { dr.classList.toggle('on', o); ds.classList.toggle('on', o); dr.setAttribute('aria-hidden', o ? 'false' : 'true'); };
  $('#menu').onclick = () => { try { window.__paintChats && window.__paintChats(); } catch { } openDr(true); };
  ds.onclick = () => openDr(false);
  dr.querySelectorAll('a').forEach(a => a.addEventListener('click', () => openDr(false)));
  const plusSvg = '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
  const bindChats = () => {
    const el = $('#drCh'); if (!el) return;
    el.querySelectorAll('a').forEach(a => a.addEventListener('click', () => openDr(false)));
    const nw = el.querySelector('.dr-new');
    if (nw) nw.addEventListener('click', ev => {
      ev.preventDefault(); openDr(false);
      if ((location.hash || '') === '#/chat/new') viewChat('new'); else location.hash = '#/chat/new';
    });
    el.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', ev => {
      ev.preventDefault(); ev.stopPropagation();
      const id = btn.dataset.del; chatDrop(id);
      if (LS.get('chatcur', '') === id) { try { localStorage.removeItem('bk:chatcur'); } catch { } }
      openDr(false);
      if ((location.hash || '').includes(id)) location.hash = '#/chat/new'; else chromeRefresh();
      toast('اتمسحت المحادثة');
    }));
    const clr = el.querySelector('#clrChats');
    if (clr) clr.onclick = () => {
      if (!confirm('تمسح كل المحادثات؟')) return;
      chatWipe(); openDr(false);
      if ((location.hash || '#/').startsWith('#/chat')) location.hash = '#/chat/new'; else chromeRefresh();
      toast('اتمسحت كل المحادثات');
    };
  };
  const paintChats = () => {
    const el = $('#drCh'); if (!el) return;
    const all = chatsAll();
    const curId = (location.hash || '').split('/')[2] || '';
    el.innerHTML = `<div class="dr-cht"><span>محادثاتي</span><a class="dr-new" href="#/chat/new">جديدة${icon(plusSvg)}</a></div>`
      + (all.length
        ? `<div class="dr-cl">${all.map(c => `<div class="dr-ci${curId === c.id ? ' on' : ''}"><a href="#/chat/${c.id}"><b>${esc(c.title || 'محادثة جديدة')}</b><i>${esc(dayLabel(c.at))}</i></a><button class="dr-cx" data-del="${c.id}" aria-label="امسح المحادثة">×</button></div>`).join('')}</div>
      <button class="dr-clr" id="clrChats">مسح كل المحادثات</button>`
        : '<p class="dr-empty">لسه مفيش محادثات محفوظة. أول سؤال بيفتحلك محادثة.</p>');
    bindChats();
  };
  paintChats();
  window.__paintChats = paintChats;
  const paintSw = () => $('#sw')?.classList.toggle('on', document.documentElement.dataset.theme !== 'light');
  paintSw();
  $('#th2').onclick = () => { th.click(); paintSw(); };
}
const dayLabel = ts => {
  const d = new Date(ts || Date.now()), now = new Date();
  const k = x => x.getFullYear() + '-' + x.getMonth() + '-' + x.getDate();
  const y = new Date(Date.now() - 86400000);
  if (k(d) === k(now)) return 'النهاردة';
  if (k(d) === k(y)) return 'امبارح';
  return `${ar(d.getDate())}/${ar(d.getMonth() + 1)}`;
};
const chromeRefresh = () => { try { route(); } catch { } };
const toast = t => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 2600); };


if ('serviceWorker' in navigator) {
  try {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { }); });
    navigator.serviceWorker.addEventListener('message', ev => {
      const d = ev.data || {};
      if (d.type === 'stats') {
        const b = Number(d.bytes || 0), n = Number(d.n || 0);
        window.__bkCacheLabel = n ? (b > 1048576 ? (b / 1048576).toFixed(1) + ' ميجا' : Math.round(b / 1024) + ' كيلو') : 'فاضي';
        const el = document.getElementById('csz'); if (el) el.textContent = window.__bkCacheLabel;
      } else if (d.type === 'cleared') {
        window.__bkCacheLabel = 'فاضي';
        const el = document.getElementById('csz'); if (el) el.textContent = 'فاضي';
        try { toast('اتمسح الكاش'); } catch (e) { }
      }
    });
  } catch (e) { }
}
try {
  addEventListener('offline', () => { try { toast('انت أوفلاين — الدروس اللي فتحتها شغالة'); } catch (e) { } });
  addEventListener('online', () => { try { toast('رجع النت'); } catch (e) { } });
} catch (e) { }
/* ---------------- screens ---------------- */
function viewTrack() {
  chrome(`<section class="hero">
    <div class="kicker"><span></span>منهج البكالوريا · تانية بكالوريا<span></span></div>
    <h1>ذاكر <em>بذكاء</em>،<br>من صفحات كتابك.</h1>
    <p>اختار شعبتك، افتح الدرس، واسأل. الإجابة بتطلع من صفحات كتابك نفسه.</p>
  </section>
  <div class="sect"><h2>اختار شعبتك</h2><span class="sect-note">٤ مسارات</span></div>
  <div class="tracks">${Object.entries(TRACKS).map(([k, t], i) => `<button class="trk" data-t="${k}">
    <span class="num">${ar(pad(i + 1))}</span>
    <span class="trk-ic">${icon(t.icon)}</span>
    <b>${t.name}</b><small>${t.sub}</small><span class="arrow">←</span></button>`).join('')}</div>`, { change: false });
  app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S.track = b.dataset.t; S.elective = null; localStorage.setItem('bk:track', S.track); localStorage.removeItem('bk:elective'); location.hash = '#/elective'; });
}
function viewElective() {
  const t = TRACKS[S.track]; if (!t) return (location.hash = '#/');
  chrome(`<a class="back" href="#/">→ رجوع</a>
  <section class="hero sm"><div class="kicker"><span></span>شعبة ${t.name}<span></span></div><h1>اختار <em>مادتك</em> الاختيارية</h1>
  <p>معاك ٣ مواد مشتركة، ومادة واحدة بس من شعبتك.</p></section>
  <div class="tracks two">${t.electives.map((e, i) => `<button class="trk" data-e="${e}">
    <span class="num">${ar(pad(i + 1))}</span><span class="trk-ic">${icon(t.icon)}</span>
    <b>${e}</b><small>مادة اختيارية · ${t.name}</small><span class="arrow">←</span></button>`).join('')}</div>`, { change: false });
  app.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { S.elective = b.dataset.e; localStorage.setItem('bk:elective', S.elective); location.hash = '#/subjects'; });
}
const hasContent = sid => { const s = S.cur.subjects[sid]; return !!s && s.books.some(b => b.units.some(u => u.lessons.some(l => l.available))); };
function viewSubjects(all) {
  const t = S.track ? TRACKS[S.track] : null;
  const ic = icon('<path d="M5 3h11a3 3 0 013 3v15H8a3 3 0 01-3-3zM8 7h8M8 11h8" stroke="currentColor" stroke-width="2" fill="none"/>');
  const n = s => s.books.reduce((a, b) => a + b.units.reduce((m, u) => m + u.lessons.filter(l => l.available).length, 0), 0);
  const card = (s, label, sub) => `<a class="sub on" href="#/subject/${s.id}"><span class="state">${ar(n(s))} درس</span><span class="sub-ic">${ic}</span><b>${esc(label || s.title)}</b><small>${esc(sub || (label ? s.title : (s.sub || '')))}</small><span class="arrow">←</span></a>`;
  const core = COMMON.map(c => ({ c, s: S.cur.subjects[c.id] })).filter(x => x.s && hasContent(x.c.id));
  const elecId = t && S.elective ? ELECTIVE_SUBJECT[S.elective] : null;
  const elecS = elecId && S.cur.subjects[elecId] && hasContent(elecId) ? S.cur.subjects[elecId] : null;
  if (all) {
    const subs = Object.values(S.cur.subjects).filter(s => hasContent(s.id));
    return chrome(`<a class="back" href="#/subjects">→ رجوع لموادك</a>
    <section class="hero sm"><div class="kicker"><span></span>كل المنهج<span></span></div><h1>كل <em>المواد</em></h1>
    <p>تصفح لكل مواد تانية بكالوريا — الشات بيرد في أي مادة من غير ما تختار.</p></section>
    <div class="subs">${subs.map(s => card(s)).join('')}</div>`);
  }
  const electBlock = elecS
    ? `<div class="subs">${card(elecS, S.elective, S.elective + ' · مادة تخصصية')}</div>`
    : `<a class="back" href="#/elective">→ اختار مادتك التخصصية</a>`;
  chrome(`<a class="back" href="#/">→ رجوع للشات</a>
  <section class="hero sm"><div class="kicker"><span></span>${t ? 'شعبة ' + esc(t.name) : 'منهج تانية بكالوريا'}<span></span></div><h1>موادك <em>ودروسك</em></h1>
  <p>${t ? 'موادك ظاهرة على حسب شعبتك: ٣ مواد أساسية في المجموع، ومادة تخصصية واحدة.' : 'اختار شعبتك الأول عشان نعرض موادك.'}</p></section>
  <div class="sect"><h2>المواد الأساسية</h2><span class="sect-note">في المجموع</span></div>
  <div class="subs">${core.map(x => card(x.s, x.c.name, x.c.sub)).join('')}</div>
  <div class="sect"><h2>مادتك التخصصية</h2><span class="sect-note">واحدة بس</span></div>
  ${electBlock}
  <p class="note"><a href="#/subjects/all">تصفح كل مواد المنهج ←</a></p>`);
}
function viewSubject(subjectId, bookId) {
  const sid = S.cur.subjects[subjectId] ? subjectId : S.subject;
  const sub = S.cur.subjects[sid]; if (!sub) return (location.hash = '#/subjects');
  S.subject = sid; localStorage.setItem('bk:subject', sid);
  const book = sub.books.find(b => b.id === bookId) || sub.books[0];
  chrome(`<a class="back" href="#/subjects">→ المواد</a>
  <section class="hero sm"><div class="kicker"><span></span>${book.subtitle || sub.title}<span></span></div><h1>${sub.title}</h1></section>
  ${sub.books.length > 1 ? `<div class="seg">${sub.books.map(b => `<a class="${b.id === book.id ? 'on' : ''}" href="#/subject/${sid}/${b.id}">${b.title}</a>`).join('')}</div>` : ''}
  <div class="units">${book.units.map((u, i) => `<div class="unit">
    <div class="unit-h"><span class="med">${ar(i + 1)}</span><div><h3>${u.title}${u.name ? ' · ' + u.name : ''}</h3><small>${u.lessons.length === 1 ? 'درس واحد' : u.lessons.length === 2 ? 'درسان' : ar(u.lessons.length) + ' دروس'}</small></div></div>
    <ul class="lessons">${u.lessons.map(l => l.available
      ? `<li><a class="ls on" href="#/lesson/${l.id}"><span class="ls-t">${esc(l.title)}</span>${l.kind ? `<span class="ls-k">${l.kind}</span>` : ''}<span class="ls-go">افتح ←</span></a></li>`
      : `<li><div class="ls"><span class="ls-t">${esc(l.title)}</span>${l.kind ? `<span class="ls-k">${l.kind}</span>` : ''}<span class="ls-go">قريبًا</span></div></li>`).join('')}</ul>
  </div>`).join('')}</div>
  <div class="offbar"><button class="btn gold-o" id="bOff">نزّل المادة للأوفلاين</button><span class="uphint" id="offInfo"></span></div>
  <p class="note">التقسيم مأخوذ من فهارس الكتب الرسمية نفسها.</p>`);
  const bOff = $('#bOff'), offInfo = $('#offInfo');
  if (bOff) {
    const doneKey = 'bk:off:' + book.id;
    const prev = localStorage.getItem(doneKey);
    if (prev) offInfo.textContent = 'متاحة أوفلاين: ' + ar(+prev) + ' درس';
    bOff.onclick = async () => {
      const ls = book.units.reduce((a, u) => a.concat(u.lessons.filter(x => x.available)), []);
      const urls = [];
      ls.forEach(l => { urls.push('/data/study/' + l.id + '.json'); (l.pages || []).forEach(p => urls.push(p)); });
      bOff.disabled = true; offInfo.textContent = 'بنزّل… ' + ar(0) + ' من ' + ar(urls.length);
      const swr = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (swr) {
        swr.postMessage({ type: 'prefetch', urls, key: book.id });
        const onMsg = ev => {
          const d = ev.data || {};
          if (d.type !== 'prefetch' || d.key !== book.id) return;
          offInfo.textContent = 'بنزّل… ' + ar(d.done) + ' من ' + ar(d.total);
          if (d.done >= d.total || d.finished) {
            navigator.serviceWorker.removeEventListener('message', onMsg);
            bOff.disabled = false;
            offInfo.textContent = 'متاحة أوفلاين: ' + ar(ls.length) + ' درس';
            localStorage.setItem(doneKey, String(ls.length));
            toast('المادة بقت متاحة بدون نت');
          }
        };
        navigator.serviceWorker.addEventListener('message', onMsg);
      } else {
        let n = 0;
        const c = await caches.open('bk3-data'), cp = await caches.open('bk3-pages');
        for (const u of urls) {
          try { const r = await fetch(u, { cache: 'no-store' }); if (r.ok) await (/\.(jpg|jpeg|png|webp)$/i.test(u) ? cp : c).put(u, r.clone()); } catch (e) { }
          n++; if (n % 5 === 0) offInfo.textContent = 'بنزّل… ' + ar(n) + ' من ' + ar(urls.length);
        }
        bOff.disabled = false; offInfo.textContent = 'متاحة أوفلاين: ' + ar(ls.length) + ' درس';
        localStorage.setItem(doneKey, String(ls.length));
        toast('المادة بقت متاحة بدون نت');
      }
    };
  }
}
const findLesson = id => { for (const s of Object.values(S.cur.subjects)) for (const b of s.books) for (const u of b.units) for (const l of u.lessons) if (l.id === id) return { s, b, u, l }; };
const subjOf = () => S.cur.subjects[S.subject] || S.cur.subjects.arabic;
const firstAvailable = () => { const s = subjOf(); for (const b of s.books) for (const u of b.units) for (const l of u.lessons) if (l.available) return l.id; return null; };
function currentLesson() {
  const saved = localStorage.getItem('bk:lesson');
  const f = saved ? findLesson(saved) : null;
  if (f && f.l.available) { S.subject = f.s.id; return f; }
  const id = firstAvailable(); return id ? findLesson(id) : null;
}
const ICONS = {
  chat: '<path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  book: '<path d="M5 3h11a3 3 0 013 3v15H8a3 3 0 01-3-3zM8 7h8M8 11h8" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  timer: '<circle cx="12" cy="13" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 9v4l2.5 2M9 2h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  path: '<path d="M5 19c0-7 4-12 14-14-2 10-7 14-14 14z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  info: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v6M12 7.6v.9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  list: '<path d="M5 7h14M5 12h14M5 17h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  dl: '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
};
const navBar = active => {
  const cur = currentLesson();
  return `<nav class="nav">
    <a class="${active === 'chat' ? 'on' : ''}" href="#/">${icon(ICONS.chat)}<span>الشات</span></a>
    <a class="${active === 'lessons' ? 'on' : ''}" href="#/subject/${S.subject}">${icon(ICONS.book)}<span>الدروس</span></a>
    <a class="${active === 'exam' ? 'on' : ''}" href="#/exam/${cur ? cur.l.id : ''}">${icon(ICONS.timer)}<span>امتحان</span></a>
    <a class="${active === 'path' ? 'on' : ''}" href="#/tracks">${icon(ICONS.path)}<span>المسار</span></a>
  </nav>`;
};

/* ---------------- reading the student's own pages ---------------- */
function mountUpload(getExtra, setExtra, onRead) {
  const btn = $('#bUp'); if (!btn) return;
  const fi = document.createElement('input');
  fi.type = 'file'; fi.accept = 'image/*,application/pdf,.pdf'; fi.multiple = true; fi.hidden = true; app.append(fi);
  const host = btn.closest('.pane') || btn.closest('.chatwrap') || app;
  const strip = document.createElement('div'); strip.className = 'upth'; host.append(strip);
  const chat = $('#chat');
  const toData = fl => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(fl); });
  const MAX_PAGES = 1000;

  async function shrink(file) {
    const url = await toData(file);
    if (/^data:application\/pdf/i.test(url)) return { mime: 'application/pdf', data: url.split(',')[1] };
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) throw new Error('الصورة مش مقروءة، جرّب صورة تانية.');
    const max = 2200, sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const jpeg = c.toDataURL('image/jpeg', 0.92);
    return { mime: 'image/jpeg', data: jpeg.split(',')[1], thumb: jpeg };
  }

  // a PDF is read on the device: text pages become text, scanned pages become page images
  async function readPdf(file, say) {
    const lib = await ensurePdfJs().catch(() => null);
    if (!lib) throw new Error('حاول تاني بعد شوية.');
    const doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    const n = doc.numPages;
    if (n > MAX_PAGES) throw new Error('الملف أكبر من الحد، جرّب ملف لحد ١٠٠٠ صفحة.');
    const texts = [];
    for (let p = 1; p <= n; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      texts.push(tc.items.map(it => it.str).join(' ').replace(/\s+/g, ' ').trim());
      if (p % 10 === 0 || p === n) say(`بقرا الملف… ${ar(p)} من ${ar(n)} صفحة`);
    }
    const totalChars = texts.join('').length;
    if (totalChars > 400 * n) {
      const text = texts.map((t, k) => `[صفحة ${k + 1}] ${t}`).join('\n');
      return { kind: 'text', text, pages: n };
    }
    // a scanned PDF is read page by page as images
    const cap = Math.min(n, 36);
    const images = [];
    for (let p = 1; p <= cap; p += 6) {
      const batch = [];
      for (let q = p; q < Math.min(p + 6, cap + 1); q++) {
        const page = await doc.getPage(q);
        const vp = page.getViewport({ scale: 1.5 });
        const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        batch.push(c.toDataURL('image/jpeg', 0.82).split(',')[1]);
      }
      images.push(...batch);
      say(`بقرا صفحات الملف… ${ar(Math.min(p + 5, cap))} من ${ar(cap)}`);
    }
    return { kind: 'images', images, pages: n, capped: cap };
  }

  async function readImages(images, say) {
    const out = [];
    for (let i = 0; i < images.length; i += 6) {
      say(`بقرا الصور… ${ar(Math.min(i + 6, images.length))} من ${ar(images.length)}`);
      const j = await api('/api/read', { files: images.slice(i, i + 6).map(d => ({ mime: 'image/jpeg', data: d })) });
      out.push(j.text);
    }
    return out.join('\n\n');
  }

  btn.onclick = () => fi.click();
  fi.onchange = async () => {
    const files = [...fi.files].slice(0, 4); fi.value = '';
    if (!files.length) return;
    btn.classList.add('busy');
    const box = document.createElement('div'); box.className = 'msg a';
    box.innerHTML = '<span class="ava">ب</span><div class="body"><span class="typing"><i></i><i></i><i></i></span></div>';
    const body = box.querySelector('.body');
    const say = t => { body.innerHTML = esc(t); if (chat) chat.scrollTop = chat.scrollHeight; };
    if (chat) { chat.append(box); chat.scrollTop = chat.scrollHeight; }
    let note = '';
    try {
      const texts = [], pics = [];
      for (const fl of files) {
        if (/pdf$/i.test(fl.type) || /\.pdf$/i.test(fl.name)) {
          say('بفتح الملف…');
          const r = await readPdf(fl, say);
          if (r.kind === 'text') {
            let t = r.text;
            if (t.length > 20000) { say('بقرا الملف وألخصه…'); t = (await api('/api/digest', { text: t })).text; }
            texts.push(t);
          } else if (r.kind === 'pdf') {
            say('بقرا الملف…');
            const b64pdf = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(fl); });
            const j = await api('/api/read', { files: [{ mime: 'application/pdf', data: b64pdf }] });
            texts.push(j.text);
          } else {
            pics.push(...r.images);
            if (r.capped < r.pages) note = ` (الملف ${ar(r.pages)} صفحة، قريت أول ${ar(r.capped)})`;
          }
        } else {
          const sp = await shrink(fl);
          if (sp.thumb) { const im = document.createElement('img'); im.src = sp.thumb; strip.append(im); }
          pics.push(sp.data);
        }
      }
      if (pics.length) texts.push(await readImages(pics, say));
      const all = texts.filter(Boolean).join('\n\n').slice(0, 60000);
      if (!all) throw new Error('الملفات مش مقروءة، جرّب صور أو ملف تاني.');
      setExtra((getExtra() + '\n\n' + all).slice(-60000));
      body.innerHTML = `تمت قراءة ${ar(files.length)} ${files.length === 1 ? 'ملف' : 'ملفات'}${note}.`;
      if (onRead) { onRead(files.length, note); }
      else body.innerHTML = `تمت قراءة ${ar(files.length)} ${files.length === 1 ? 'ملف' : 'ملفات'}${note}.`;
    } catch (e) { body.innerHTML = plain(e); }
    btn.classList.remove('busy'); if (chat) chat.scrollTop = chat.scrollHeight;
  };
}

/* ---------------- model text ---------------- */
// The app checks every answer against the source pages in the background.
// Page numbers and technical details never reach the screen.
const stripPages = s => String(s)
  .replace(/\[[^\]\n]{0,14}?ص\s*[\d٠-٩][^\]\n]{0,14}?\]/g, '')
  .replace(/(?:في\s+)?الصفحة\s+(?:رقم\s+)?[\d٠-٩]{1,3}/g, '')
  .replace(/(^|[\s(«»،.,:؛])ص\s*[\d٠-٩]{1,3}(?![\d٠-٩])/g, '$1')
  .replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([،.,:؛])/g, '$1');
function md(t) {
  const lines = esc(stripPages(t)).split('\n'); let out = '', ul = false;
  const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  for (const ln of lines) {
    const m = ln.match(/^\s*[-*•]\s+(.*)/);
    if (m) { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${inline(m[1])}</li>`; continue; }
    if (ul) { out += '</ul>'; ul = false; }
    if (/^\s*#{1,4}\s*\S/.test(ln)) out += `<h2>${inline(ln.replace(/^\s*#+\s*/, ''))}</h2>`;
    else if (/^\s*«.+»\s*$/.test(ln)) out += `<div class="qt">${inline(ln.trim())}</div>`;
    else if (ln.trim()) out += `<p>${inline(ln)}</p>`;
  }
  return out + (ul ? '</ul>' : '');
}
async function api(path, body) {
  try { body = body || {}; body.dev = __bkDev(); body.subj = (typeof S !== 'undefined' && S && S.subject) || ''; } catch (e) {}
  for (let attempt = 0; attempt < 2; attempt++) {
    const ac = new AbortController();
    const tm = setTimeout(() => ac.abort(), attempt === 0 ? 75000 : 45000);
    let r;
    try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal }); }
    catch (e) {
      clearTimeout(tm);
      if (attempt === 0) { await new Promise(s => setTimeout(s, 1200)); continue; }
      throw new Error(ac.signal.aborted ? 'السؤال خد وقت أطول من المعتاد. جرّب تبعته تاني، ولو حصل تاني اختصره شوية.' : 'مفيش اتصال، جرّب تاني.');
    }
    clearTimeout(tm);
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    if ((r.status === 503 || r.status === 429) && attempt === 0) { await new Promise(s => setTimeout(s, 2500)); continue; }
    throw new Error(j.error || 'بنجهّز الدرس دلوقتي… استنى ثانية وجرّب تاني.');
  }
}
const plain = e => { const m = String(e && e.message || ''); return esc(/[\u0600-\u06FF]/.test(m) ? m : 'حاول تاني بعد شوية.'); };
const cache = (id, k, v) => { try { localStorage.setItem(`bk:${k}:${id}`, JSON.stringify(v)); } catch { } };
const cached = (id, k) => { try { return JSON.parse(localStorage.getItem(`bk:${k}:${id}`)); } catch { } };

/* ---------------- أزرار PDF على أي إجابة ---------------- */
const cpStore = new Map(); let cpSeq = 0;
function pdfBtn(q, a) { const id = String(++cpSeq); cpStore.set(id, { q, a }); return `<button class="mbtn" data-cpdf="${id}">حفظ PDF</button>`; }
function onPdfAction(e) {
  const dl = e.target.closest('[data-dl]');
  if (dl) { const it = fileStore.get(dl.dataset.dl); if (it) downloadViaForm(it.blob, it.name); return true; }
  const sh = e.target.closest('[data-share]');
  if (sh) { const it = fileStore.get(sh.dataset.share); if (it) sharePdf(it.blob, it.name); return true; }
  const pb = e.target.closest('[data-cpdf]');
  if (pb) {
    const it = cpStore.get(pb.dataset.cpdf);
    if (it) { const holder = pb.closest('.body') || pb.parentElement; makeChatPdf(holder, it.q, it.a); }
    return true;
  }
  return false;
}

/* ---------------- chat-first home ---------------- */
const PDF_INTENT = /(بي\s*دي\s*اف|pdf|بيدياف|ملف الدرس|نزّل|نزّللي|حمّل|اطبع|طباعة)/i;
const EXAM_INTENT = /(امتحان|امتحانات|اختبرني|اختبر|كويز)/;
function viewChat(cid) {
  // الشات الرئيسي مفتوح دايمًا من غير سياق درس — السياق بيتفتح بس من جوه الدرس
  const l = null;
  bumpDay();
  let conv;
  if (cid === 'new') conv = null;
  else if (cid) conv = chatGet(cid);
  else conv = chatGet(LS.get('chatcur', '')) || chatsAll()[0] || null;
  if (!conv) conv = { id: newChatId(), title: '', at: Date.now(), items: [] };
  LS.set('chatcur', conv.id);
  const hist = []; let busy = false, extra = conv.ex || ''; let lastQA = null;
  const keep = () => {
    try {
      chatUpsert(chatTrim(conv));
      if ((location.hash || '').startsWith('#/chat/')) history.replaceState(null, '', '#/chat/' + conv.id);
      window.__paintChats && window.__paintChats();
    } catch { }
  };
  chrome(`<div class="chatwrap">
      <div class="ctxbar" id="ctxbar">${l ? `<span class="ctxpill">السياق: ${esc(l.title)}<button id="ctxx" aria-label="شيل السياق">×</button></span>` : `<span class="ctxpill soft">شات مفتوح · اسأل في أي مادة</span>`}</div>
      <div class="chat" id="chat"><div class="welcome"><div class="wmark">ب</div><h2>مساعد بكالوريا</h2><p>اسأل في أي مادة: عربي، إنجليزي، رياضة، فيزياء، كيمياء، تاريخ… والإجابة تيجي على طول.</p><p class="wsub">ارفع صورة من كتابك لو حبيت، وحوّل أي إجابة لملف PDF من زرار «حفظ PDF».</p></div></div>
      <div class="dial" id="dial"><button type="button" data-d="ammiya" class="${dialect() === 'ammiya' ? 'on' : ''}">عامية</button><button type="button" data-d="fusha" class="${dialect() === 'fusha' ? 'on' : ''}">فصحى</button></div>
      <form class="compose" id="f"><button type="button" class="attach" id="bUp" aria-label="صوّر أو ارفع ملف"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button><textarea id="in" placeholder="اسأل في أي مادة…" rows="1"></textarea><button class="send" aria-label="إرسال"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></form>
    </div>`, { bare: true, full: true, pill: l ? l.title : 'بكالوريا' });

  const chat = $('#chat');
  const cx = document.getElementById('ctxx');
  if (cx) cx.onclick = () => { localStorage.removeItem('bk:lesson'); viewChat(); };
  const add = (cls, html) => { const h = chat.querySelector('.welcome, .empty-hint'); if (h) h.remove(); const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; };
  const typing = () => add('a', '<span class="ava">ب</span><div class="body"><span class="typing"><i></i><i></i><i></i></span></div>');
  const bubble = html => `<span class="ava">ب</span><div class="body">${html}</div>`;
  const streamInto = (el, text, done) => {
    let i = 0; const step = Math.max(10, Math.ceil(text.length / 55));
    const tick = () => {
      i = Math.min(text.length, i + step);
      el.innerHTML = bubble(md(text.slice(0, i)));
      if (chat) chat.scrollTop = chat.scrollHeight;
      if (i < text.length) setTimeout(tick, 24); else if (done) done();
    };
    tick();
  };
  const actRow = (q, a) => `<div class="mact">${pdfBtn(q, a)}${l ? saveBtn(l.id, l.title, q, a) : ''}</div>`;
  // استرجاع المحادثة زي ما كانت (نص كامل، بنفس الترتيب)
  if (conv.items && conv.items.length) {
    conv.items.forEach(it => {
      if (it.r === 'u') add('u', `<div class="body">${esc(it.t)}</div>`);
      else if (it.k === 'exam') add('a', bubble(`<h2>امتحان جاهز</h2><p>${esc(it.t)}</p><div class="pdfbtns"><a class="btn gold" href="${esc(it.href || '#/')}">افتح الامتحان</a></div>`));
      else add('a', bubble(md(it.t)));
    });
    conv.items.filter(x => x.r === 'u' || (x.r === 'a' && x.k !== 'exam')).slice(-8)
      .forEach(x => hist.push({ role: x.r === 'u' ? 'user' : 'assistant', text: x.t }));
    while (hist.length && hist[hist.length - 1].role === 'user') hist.pop();
    const lastA = [...conv.items].reverse().find(x => x.r === 'a' && x.k !== 'exam');
    const lastU = [...conv.items].reverse().find(x => x.r === 'u');
    if (lastA && lastU) lastQA = { q: lastU.t, a: lastA.t };
  }
  const ask = async q => {
    if (busy) return; busy = true;
    add('u', `<div class="body">${esc(q)}</div>`);
    conv.items.push({ r: 'u', t: q });
    if (!conv.title) conv.title = chatTitle(q);
    keep();
    const t = typing();
    if (!l && EXAM_INTENT.test(q)) {
      try {
        const j = await api('/api/exam', { topic: q, history: hist, ctx: (lastQA ? lastQA.a : '') });
        const url = location.origin + j.path;
        const line = `${ar(j.count)} أسئلة${j.subject ? ' في ' + j.subject : ''}${j.title ? ' · ' + j.title : ''}. افتحه، حلّه، وشوف نتيجتك في الآخر، وتقدر تبعته لأي حد.`;
        conv.items.push({ r: 'a', t: line, k: 'exam', href: j.path }); keep();
        t.innerHTML = bubble(`<h2>امتحان جاهز</h2><p>${esc(line)}</p><div class="pdfbtns"><a class="btn gold" href="${j.path}">افتح الامتحان</a><button class="btn ghost" data-copy="${url}">انسخ الرابط</button></div>`);
      } catch (e) { t.innerHTML = bubble(plain(e)); }
    } else if (EXAM_INTENT.test(q)) {
      try {
        const j = await api('/api/exam', { lessonId: l.id });
        const url = location.origin + j.path;
        t.innerHTML = bubble(`<h2>امتحان جاهز</h2><p>${ar(j.count)} أسئلة من درس «${esc(l.title)}». افتحه من اللينك ده، وحلّه، وهتلاقي نتيجتك في الآخر، وتقدر تبعته لأي حد.</p><div class="pdfbtns"><a class="btn gold" href="${j.path}">افتح الامتحان</a><button class="btn ghost" data-copy="${url}">انسخ الرابط</button></div>`);
      } catch (e) { t.innerHTML = bubble(plain(e)); }
    } else if (PDF_INTENT.test(q)) {
      const CHATPDF = /(المحادث|الشات|الاجاب|الإجاب|اللي فوق|الرد ده|الرد دا|الرد دي)/;
      try {
        let rs = l ? { lessonId: l.id } : await api('/api/resolve', { message: q, history: hist.slice(-4) });
        if (rs.lessonId) {
          t.innerHTML = bubble('<span class="typing"><i></i><i></i><i></i></span>');
          const fl = findLesson(rs.lessonId);
          const blob = await buildLessonPdfText(rs.lessonId);
          t.innerHTML = bubble(pdfCardHtml('ملخص: ' + (fl ? fl.l.title : ''), keepFile(blob, (fl ? fl.l.title : 'درس') + '.pdf'), blob.size));
        } else if (rs.ask || rs.lessons) {
          const opts = rs.ask ? rs.options : rs.lessons.map(x => x.title);
          t.innerHTML = bubble(`<p>تقصد أنهي واحد؟ ${opts.map(esc).join(' · ')}</p><p>اكتب اسم الدرس أو المادة ورقم الدرس وهعملك ملفه.</p>`);
        } else if (lastQA && CHATPDF.test(q)) {
          await makeChatPdf(t, lastQA.q, lastQA.a);
        } else {
          t.innerHTML = bubble(`<p>مفهمتش أنهي درس تقصد. اكتب اسم الدرس أو المادة ورقم الدرس (مثلًا «ملف PDF للدرس الثاني برمجة»). ولو عايز ملف من المحادثة نفسها اكتب «ملف من المحادثة».</p>`);
        }
      } catch (e) { t.innerHTML = bubble(plain(e)); }
    } else {
      hist.push({ role: 'user', text: q });
      try {
        const body = { message: q, history: hist.slice(0, -1), extra, dialect: dialect(), subject: (S.subject || localStorage.getItem('bk:subject') || '') }; if (l) body.lessonId = l.id;
        const j = await api('/api/chat', body);
        hist.push({ role: 'assistant', text: j.text }); lastQA = { q, a: j.text };
        conv.items.push({ r: 'a', t: j.text }); keep();
        streamInto(t, j.text, () => { t.innerHTML = bubble(md(j.text) + actRow(q, j.text)); });
      }
      catch (e) { t.innerHTML = bubble(plain(e)); }
    }
    busy = false; chat.scrollTop = chat.scrollHeight;
  };
  const dl = $('#dial');
  if (dl) dl.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { localStorage.setItem('bk:dialect', b.dataset.d); dl.querySelectorAll('[data-d]').forEach(x => x.classList.toggle('on', x === b)); toast(b.dataset.d === 'fusha' ? 'هرد عليك بالفصحى' : 'هرد عليك بالعامية'); });
  $('#f').onsubmit = e => { e.preventDefault(); const q = $('#in').value.trim(); if (q.length < 2) return; $('#in').value = ''; ask(q); };
  $('#in').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#f').requestSubmit(); } };
  chat.addEventListener('click', e => {
    if (onPdfAction(e)) return;
    const cp = e.target.closest('[data-copy]');
    if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); toast('اتنسخ الرابط'); return; }

  });
  mountUpload(() => extra, t => { extra = t; conv.ex = String(t || '').slice(-20000); keep(); },
    n => { ask(n > 1 ? 'حل الأسئلة اللي في الملفات دي أو اشرحها بالتفصيل' : 'حل الأسئلة اللي في الصورة دي أو اشرحها بالتفصيل، ولو فيها تمرين جاوب كل فقراته'); });
}

async function questionsFor(id) {
  try {
    const r = await fetch('/data/study/' + id + '.json', { cache: 'force-cache' });
    if (r.ok) { const j0 = await r.json(); if (Array.isArray(j0.qa) && j0.qa.length >= 4) return j0.qa; }
  } catch (e0) { }
  const j = await api('/api/questions', { lessonId: id });
  return j.questions || [];
}

/* ---------------- lesson ---------------- */
function viewLesson(id) {
  const f = findLesson(id); if (!f || !f.l.available) return (location.hash = '#/subject/' + S.subject);
  const { s, b, u, l } = f; bumpDay(); S.subject = s.id; localStorage.setItem('bk:subject', s.id); localStorage.setItem('bk:lesson', l.id); let page = 0; const hist = []; let busy = false; let extra = '';
  const flat = b.units.reduce((a, x) => a.concat(x.lessons.filter(y => y.available)), []);
  const ix = flat.findIndex(y => y.id === l.id);
  const pvL = ix > 0 ? flat[ix - 1] : null, nxL = ix >= 0 && ix < flat.length - 1 ? flat[ix + 1] : null;
  const lnav = (pvL || nxL) ? `<div class="lnav">${pvL ? `<a class="back" href="#/lesson/${pvL.id}">→ ${esc(pvL.title)}</a>` : '<span></span>'}${nxL ? `<a class="back" href="#/lesson/${nxL.id}">${esc(nxL.title)} ←</a>` : ''}</div>` : '';
  chrome(`<div class="lesson-h">
    <a class="back" href="#/subject/${s.id}/${b.id}">→ ${b.title}</a>
    <div class="kicker"><span></span>${u.title}${u.name ? ' · ' + u.name : ''}<span></span></div>
    <h1>${esc(l.title)}</h1>
    <div class="meta"><span>${ar(l.pages.length)} صفحات</span>${l.kind ? `<span>${l.kind}</span>` : ''}<span>${s.title}</span></div>
  </div>
  ${lnav}
  <div class="seg2"><button class="on" data-m="pages">صفحات الدرس</button><button data-m="chat">المساعد</button></div>
  <div class="lv">
    <section class="pane pp" id="pp">
      <div class="viewer"><img id="pi" alt="صفحة من الدرس"></div>
      <div class="viewer-bar"><div class="pager"><button id="pv" aria-label="السابق">→</button><span id="pn"></span><button id="nx" aria-label="التالي">←</button></div><div class="thumbs" id="thumbs"></div></div>
      <div class="upl"><button class="ghost" id="bUp">صوّر صفحة من كتابك أو ارفع ملف</button><span class="uphint" id="upInfo"></span></div>
      <div class="upth" id="upTh"></div>
    </section>
    <section class="pane cp" id="cp">
      <div class="acts" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;overflow:visible"><button class="btn gold" id="bEx">${icon(ICONS.spark)}<span>اشرح</span></button><button class="btn gold-o" id="bSum">${icon(ICONS.list)}<span>ملخص</span></button><button class="btn gold-o" id="bMap">${icon(ICONS.path)}<span>خريطة ذهنية</span></button><button class="btn ghost" id="bQ">${icon(ICONS.list)}<span>أسئلة</span></button><button class="btn ghost" id="bXm">${icon(ICONS.timer)}<span>امتحان</span></button><button class="btn gold-o" id="bSt">${icon(ICONS.list)}<span>مذاكرة</span></button><button class="btn ghost" id="bDl">${icon(ICONS.dl)}<span>ملف</span></button></div>
      <div class="chat" id="chat"><div class="empty-hint">اسأل عن أي حاجة في الدرس،<br>أو ابدأ بـ<b>اشرح</b> عشان تاخد الشرح كامل.</div></div>
      <form class="compose" id="f"><textarea id="in" placeholder="اكتب سؤالك عن الدرس…" rows="1"></textarea><button class="send" aria-label="إرسال"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></form>
    </section>
  </div>`, { full: true });
  const img = $('#pi'), pn = $('#pn'), th = $('#thumbs'), chat = $('#chat');
  th.innerHTML = l.pages.map((p, i) => `<img data-src="${p}" data-i="${i}" loading="lazy" alt="">`).join('');
  const loadTh = i => { const t = th.children[i]; if (t && !t.src) t.src = t.dataset.src; };
  const show = i => {
    page = Math.max(0, Math.min(l.pages.length - 1, i)); img.src = l.pages[page];
    pn.innerHTML = `${ar(page + 1)} من ${ar(l.pages.length)}`;
    $('#pv').disabled = page === 0; $('#nx').disabled = page === l.pages.length - 1;
    [page - 2, page - 1, page, page + 1, page + 2].forEach(k => { if (k >= 0 && k < l.pages.length) loadTh(k); });
    th.querySelectorAll('img').forEach((t, k) => t.classList.toggle('on', k === page));
    th.children[page]?.scrollIntoView({ inline: 'center', block: 'nearest' });
  };
  $('#nx').onclick = () => show(page + 1); $('#pv').onclick = () => show(page - 1);
  th.onclick = e => { if (e.target.dataset.i) show(+e.target.dataset.i); };
  th.addEventListener('scroll', () => { const r = th.getBoundingClientRect(); for (const t of th.children) { const b = t.getBoundingClientRect(); if (b.right > r.left - 240 && b.left < r.right + 240) loadTh(+t.dataset.i); } }, { passive: true });
  img.onclick = () => { const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = `<img src="${img.src}">`; z.onclick = () => z.remove(); document.body.append(z); };

  mountUpload(() => extra, t => { extra = t; },
    n => { const q = n > 1 ? 'حل الأسئلة اللي في الملفات دي أو اشرحها واربطها بالدرس' : 'حل الأسئلة اللي في الصورة دي أو اشرحها واربطها بالدرس'; hist.push({ role: 'user', text: q }); run(q, '/api/chat', { message: q, history: hist.slice(0, -1), extra }, j => { hist.push({ role: 'assistant', text: j.text }); return md(j.text) + `<div class="mact">${pdfBtn(q, j.text)}${saveBtn(id, l.title, q, j.text)}</div>`; }); });

  const add = (cls, html) => { const h = chat.querySelector('.empty-hint'); if (h) h.remove(); const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; };
  const typing = () => add('a', '<span class="ava">ب</span><div class="body"><span class="typing"><i></i><i></i><i></i></span></div>');
  const bubble = html => `<span class="ava">ب</span><div class="body">${html}</div>`;
  const stEsc = x => esc(String(x == null ? '' : x));
  function studyHTML(r) {
    const sm = r.summary || {}, mp = r.map || {}, qa = r.qa || [];
    const out = [];
    out.push(`<div class="st-h"><b>مذاكرة الدرس</b><small>شغال بدون نت بعد أول فتح</small></div>`);
    if (r.source) out.push(`<div class="st-src">${stEsc(r.source)}</div>`);
    if (Array.isArray(r.pages) && r.pages.length) {
      const pj = stEsc(JSON.stringify(r.pages));
      out.push(`<div class="st-t">صفحات الكتاب</div><div class="st-pgs" data-pages="${pj}">${r.pages.map((p, i) => `<button class="st-pg" data-pg="${i}"><img src="${stEsc(p)}" loading="lazy" alt="صفحة ${ar(i + 1)}"><span>${ar(i + 1)}</span></button>`).join('')}</div>`);
    }
    if (r.explain) out.push(`<div class="st-sec">${md(r.explain)}</div>`);
    else if (r.partial) out.push('<div class="note">الشرح المكتوب للدرس ده لسه بيتجهز — استخدم زرار «اشرح» فوق دلوقتي.</div>');
    if (Array.isArray(sm.points) && sm.points.length) {
      out.push(`<div class="st-t">أهم النقاط</div><ul class="st-ul">${sm.points.map(x => `<li>${stEsc(x)}</li>`).join('')}</ul>`);
    }
    if (Array.isArray(sm.terms) && sm.terms.length) {
      out.push(`<div class="st-t">مصطلحات</div><div class="st-terms">${sm.terms.map(x => `<div class="st-term"><b>${stEsc(x.t)}</b><span>${stEsc(x.d)}</span></div>`).join('')}</div>`);
    }
    if (Array.isArray(sm.laws) && sm.laws.length) out.push(`<div class="st-t">قوانين وقواعد</div><ul class="st-ul">${sm.laws.map(x => `<li>${stEsc(x)}</li>`).join('')}</ul>`);
    if (Array.isArray(sm.dates) && sm.dates.length) out.push(`<div class="st-t">تواريخ</div><ul class="st-ul">${sm.dates.map(x => `<li>${stEsc(x.d)} — ${stEsc(x.e)}</li>`).join('')}</ul>`);
    if (Array.isArray(mp.branches) && mp.branches.length) {
      out.push(`<div class="st-t">خريطة ذهنية</div><div class="st-map"><b>${stEsc(mp.root || r.title || '')}</b>${mp.branches.map(b => `<div class="st-br"><span>${stEsc(b.name)}</span><ul>${(b.items || []).map(i => `<li>${stEsc(i)}</li>`).join('')}</ul></div>`).join('')}</div>`);
    }
    if (qa.length) {
      out.push(`<div class="st-t">أسئلة وإجابات (${ar(qa.length)})</div>`);
      qa.forEach((q, i) => {
        const ch = Array.isArray(q.choices) && q.choices.length
          ? `<ol class="st-ch">${q.choices.map((c, k) => `<li class="${k === q.answer ? 'ok' : ''}">${stEsc(c)}${k === q.answer ? ' ✓' : ''}</li>`).join('')}</ol>`
          : '';
        const openA = (!ch && typeof q.answer === 'string' && q.answer.trim()) ? `<div class="st-why"><b>الإجابة:</b> ${stEsc(q.answer)}</div>` : '';
        out.push(`<details class="st-q"><summary>${ar(i + 1)}. ${stEsc(q.q)}</summary>${ch}${openA}${q.why ? `<div class="st-why">${stEsc(q.why)}</div>` : ''}</details>`);
      });
    }
    if (!r.qa || !r.qa.length) out.push('<div class="note">أسئلة الدرس لسه بتتجهز.</div>');
    if (!out.length) out.push('<div class="note">مفيش محتوى للدرس ده.</div>');
    return out.join('');
  }
  function openPg(pages, i) {
    let cur = i, z = 1;
    const o = document.createElement('div');
    o.className = 'pgv';
    o.innerHTML = '<div class="pgv-top"><button class="pgv-x" aria-label="قفل">✕</button><span class="pgv-n"></span><button class="pgv-z">تكبير</button></div><div class="pgv-body"><img class="pgv-i" alt=""></div><div class="pgv-bot"><button class="pgv-p">‹ السابقة</button><button class="pgv-nx">التالية ›</button></div>';
    document.body.appendChild(o);
    const img = o.querySelector('.pgv-i'), num = o.querySelector('.pgv-n'), body = o.querySelector('.pgv-body');
    const bp = o.querySelector('.pgv-p'), bn = o.querySelector('.pgv-nx');
    const draw = () => {
      img.src = pages[cur];
      num.textContent = ar(cur + 1) + ' / ' + ar(pages.length);
      img.style.width = (z * 100) + '%';
      bp.disabled = cur === 0; bn.disabled = cur === pages.length - 1;
      if (z === 1) { body.scrollTop = 0; body.scrollLeft = 0; }
    };
    const close = () => { o.remove(); document.documentElement.classList.remove('pgv-lock'); };
    o.querySelector('.pgv-x').onclick = close;
    bp.onclick = () => { if (cur > 0) { cur--; draw(); } };
    bn.onclick = () => { if (cur < pages.length - 1) { cur++; draw(); } };
    o.querySelector('.pgv-z').onclick = () => { z = z === 1 ? 2.2 : 1; draw(); };
    img.onclick = () => { z = z === 1 ? 2.2 : 1; draw(); };
    draw();
    document.documentElement.classList.add('pgv-lock');
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.st-pg');
    if (!b) return;
    const w = b.closest('.st-pgs');
    let pages = [];
    try { pages = JSON.parse(w.getAttribute('data-pages') || '[]'); } catch (err) { }
    if (pages.length) openPg(pages, +b.getAttribute('data-pg') || 0);
  });
  $('#bSt').onclick = async () => {
    add('u', '<div class="body">مذاكرة</div>');
    const t = typing();
    try {
      const res = await fetch('/data/study/' + id + '.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('missing');
      const rec = await res.json();
      t.innerHTML = bubble(studyHTML(rec));
      if (Array.isArray(rec.pages) && rec.pages.length && navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'prefetch', urls: rec.pages, key: 'pg:' + id });
      }
    } catch (e) {
      t.innerHTML = bubble('<div class="note">المذاكرة الأوفلاين للدرس ده لسه بتتجهز. جرّب «اشرح» أو «ملخص» دلوقتي.</div>');
    }
  };
  async function run(label, path, body, render) {
    if (busy) return; busy = true; app.querySelectorAll('.btn').forEach(x => x.disabled = true);
    if (label) add('u', `<div class="body">${esc(label)}</div>`);
    const t = typing();
    try {
      const req = api(path, { lessonId: id, ...body });
      const res = path === '/api/explain'
        ? await Promise.race([req, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 20000))])
        : await req;
      t.innerHTML = bubble(render(res));
    }
    catch (e) {
      if (path === '/api/explain') {
        // الشرح الطويل ممكن ياخد وقت أو يفشل؛ الشات بيرد أسرع، فنجرّبه بدل رسالة الخطأ
        try {
          const j = await api('/api/chat', { lessonId: id, message: 'اشرح الدرس ده' });
          cache(id, 'ex', j.text);
          t.innerHTML = bubble(md(j.text));
          busy = false; app.querySelectorAll('.btn').forEach(x => x.disabled = false); chat.scrollTop = chat.scrollHeight;
          return;
        } catch (e2) { }
      }
      t.innerHTML = bubble(plain(e));
    }
    busy = false; app.querySelectorAll('.btn').forEach(x => x.disabled = false); chat.scrollTop = chat.scrollHeight;
  }
  let lastExport = 'lesson';
  const ask = q => { lastExport = /امتحان|امتحانات/.test(q) ? 'exam' : 'lesson'; hist.push({ role: 'user', text: q }); return run(q, '/api/chat', { message: q, history: hist.slice(0, -1), extra }, j => { hist.push({ role: 'assistant', text: j.text }); return md(j.text) + `<div class="mact">${pdfBtn(q, j.text)}${saveBtn(id, l.title, q, j.text)}</div>`; }); };
  $('#f').onsubmit = e => { e.preventDefault(); const q = $('#in').value.trim(); if (q.length < 2) return; $('#in').value = ''; ask(q); };
  $('#in').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#f').requestSubmit(); } };
  $('#bEx').onclick = () => run('اشرح الدرس', '/api/explain', { extra }, j => { cache(id, 'ex', j.text); return md(j.text); });
  const sumHTML = j => {
    const sm = j.summary || {}, mp = j.map || {};
    const li = a => a.map(x => `<li>${esc(x)}</li>`).join('');
    const terms = (sm.terms || []).map(t => `<div class="tm" style="margin:8px 0;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.03)"><b style="display:block;margin-bottom:3px">${esc(t.t)}</b><span>${esc(t.d)}</span></div>`).join('');
    const laws = (sm.laws || []).map(x => `<span class="law" style="display:block;margin:6px 0;padding:8px 10px;border-radius:10px;background:rgba(176,132,32,.10);font-weight:600">${esc(x)}</span>`).join('');
    const dates = (sm.dates || []).map(x => `<div class="tm" style="margin:6px 0"><b>${esc(x.d)}</b> — <span>${esc(x.e)}</span></div>`).join('');
    return `<h2>${esc(j.title || '')}</h2>
      ${(sm.points || []).length ? `<h3>أهم النقاط</h3><ul>${li(sm.points)}</ul>` : ''}
      ${terms ? `<h3>مصطلحات وتعريفات</h3>${terms}` : ''}
      ${laws ? `<h3>قوانين وقواعد</h3><div class="laws">${laws}</div>` : ''}
      ${dates ? `<h3>تواريخ</h3>${dates}` : ''}
      <div class="src">${esc(j.source || '')}</div>`;
  };
  const mapHTML = j => {
    const mp = j.map || {};
    const br = (mp.branches || []).map(b => `<div class="mm-b" style="margin:8px 0;padding:10px 12px;border-radius:12px;border-right:4px solid #b08420;background:rgba(176,132,32,.06)"><b style="display:block;margin-bottom:6px">${esc(b.name)}</b>${(b.items || []).map(i => `<span style="display:block;margin:3px 0;opacity:.9">• ${esc(i)}</span>`).join('')}</div>`).join('');
    return `<h2>خريطة ذهنية: ${esc(mp.root || '')}</h2><div class="mm"><div class="mm-root" style="margin:10px auto;padding:10px 14px;border-radius:14px;background:#b08420;color:#fff;text-align:center;font-weight:700">${esc(mp.root || '')}</div><div class="mm-row">${br}</div></div><div class="src">${esc(j.source || '')}</div>`;
  };
  const sumFetch = () => api('/api/summary', { lessonId: id });
  $('#bSum').onclick = async () => {
    const t = add('a', bubble('<span class="typing"><i></i><i></i><i></i></span>'));
    try { const j = await sumFetch(); t.querySelector('.body').innerHTML = sumHTML(j); }
    catch (e) { t.querySelector('.body').innerHTML = plain(e); }
    chat.scrollTop = chat.scrollHeight;
  };
  $('#bMap').onclick = async () => {
    const t = add('a', bubble('<span class="typing"><i></i><i></i><i></i></span>'));
    try { const j = await sumFetch(); t.querySelector('.body').innerHTML = mapHTML(j); }
    catch (e) { t.querySelector('.body').innerHTML = plain(e); }
    chat.scrollTop = chat.scrollHeight;
  };
  $('#bQ').onclick = async () => {
    if (busy) return;
    try {
      const r0 = await fetch('/data/study/' + id + '.json', { cache: 'force-cache' });
      if (r0.ok) {
        const j0 = await r0.json();
        if (Array.isArray(j0.qa) && j0.qa.length >= 4) {
          add('u', '<div class="body">' + esc('اعملي أسئلة من الدرس') + '</div>');
          cache(id, 'q', j0.qa);
          add('a', bubble(quizHTML(j0.qa)));
          return;
        }
      }
    } catch (e0) { }
    run('اعملي أسئلة من الدرس', '/api/questions', { extra }, j => { cache(id, 'q', j.questions); return quizHTML(j.questions); });
  };
  $('#bXm').onclick = () => location.hash = '#/exam/' + id;
  $('#bDl').onclick = async () => { const btn = $('#bDl'); if (btn.disabled) return; btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = '<span>بيتجهز…</span>'; try { if (lastExport === 'exam') await deliverExamPdf(id); else await deliverPdf(id); } finally { btn.innerHTML = old; btn.disabled = false; } };

  app.querySelectorAll('[data-m]').forEach(t => t.onclick = () => {
    app.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('on', x === t));
    $('#pp').classList.toggle('hide', t.dataset.m !== 'pages'); $('#cp').classList.toggle('hide', t.dataset.m !== 'chat');
  });
  $('#cp').classList.add('hide'); if (matchMedia('(min-width:980px)').matches) $('#cp').classList.remove('hide');
  addEventListener('resize', () => { if (matchMedia('(min-width:980px)').matches) { $('#cp').classList.remove('hide'); $('#pp').classList.remove('hide'); } });

  chat.addEventListener('click', e => {
    if (onPdfAction(e)) return;
    const o = e.target.closest('.opt'); if (o) { const q = o.closest('.q'); if (q.dataset.done) return; q.dataset.done = 1; const right = +q.dataset.a; q.querySelectorAll('.opt').forEach((x, i) => { if (i === right) x.classList.add('right'); else if (x === o) x.classList.add('wrong'); }); q.querySelector('.rev').hidden = false; return; }
    const r = e.target.closest('.show'); if (r) { r.nextElementSibling.hidden = false; r.hidden = true; }
  });
  show(0);
}

const LV = { basic: 'أساسي', mid: 'متوسط', advanced: 'متقدم' };
const lvlChip = q => q.level && LV[q.level] ? `<span class="lvl lvl-${q.level}">${LV[q.level]}</span> ` : '';
function quizHTML(qs) {
  return `<h2>أسئلة من الدرس</h2>` + qs.map((q, i) => q.type === 'mcq' && Array.isArray(q.choices)
    ? `<div class="q" data-a="${+q.answer}">${lvlChip(q)}<b>${ar(i + 1)}. ${esc(q.q)}</b><div class="opts">${q.choices.map(c => `<button class="opt">${esc(c)}</button>`).join('')}</div><div class="rev" hidden>الإجابة الصحيحة: ${esc(q.choices[+q.answer] ?? '')}${q.status === 'derived' ? ' <span style="font-size:11px;color:#8a6d3b;border:1px solid #d9c48a;border-radius:6px;padding:1px 6px;margin-inline-start:6px">إجابة مستنتجة</span>' : ''}${q.why ? ' — ' + esc(stripPages(q.why)) : ''}</div></div>`
    : `<div class="q">${lvlChip(q)}<b>${ar(i + 1)}. ${esc(q.q)}</b><div><button class="chip show" style="margin-top:10px">أظهر الإجابة</button><div class="rev" hidden>${esc(stripPages(q.answer))}${q.status === 'derived' ? ' <span style="font-size:11px;color:#8a6d3b;border:1px solid #d9c48a;border-radius:6px;padding:1px 6px;margin-inline-start:6px">إجابة مستنتجة</span>' : ''}</div></div></div>`).join('');
}

/* ---------------- shared exam link ---------------- */
async function viewExamLink(id) {
  chrome(`<a class="back" href="#/">→ التطبيق</a>
  <section class="hero sm"><div class="kicker"><span></span>امتحان بكالوريا<span></span></div><h1 id="ext">جاري تجهيز الامتحان…</h1>
  <p id="exs"></p></section>
  <div class="exambar"><span class="timer" id="tm">٠٠:٠٠</span><span class="exmeta" id="exm"></span></div>
  <div id="ex"><div class="loading"><i></i><i></i><i></i></div></div>`, { change: false });
  let ex;
  try { const r = await fetch('/api/exam?id=' + encodeURIComponent(id)); ex = await r.json(); } catch { }
  if (!ex || !Array.isArray(ex.questions) || !ex.questions.length) { $('#ex').innerHTML = '<p class="note">الامتحان مش موجود أو انتهت صلاحيته.</p>'; $('#ext').textContent = 'امتحان'; return; }
  $('#ext').textContent = ex.title || 'امتحان';
  $('#exs').textContent = `${ex.unit || ''} · ${ar(ex.questions.length)} أسئلة`;
  $('#exm').textContent = 'اختار الإجابة الصح';
  const t0 = Date.now(), tm = $('#tm');
  const tick = () => { const s2 = Math.floor((Date.now() - t0) / 1000); tm.textContent = `${ar(pad(Math.floor(s2 / 60)))}:${ar(pad(s2 % 60))}`; };
  tick(); const iv = setInterval(tick, 1000);
  $('#ex').innerHTML = ex.questions.map((q, i) => `<div class="exq" data-i="${i}">
    <b>${ar(i + 1)}. ${esc(q.q)}</b>
    ${q.choices ? `<div class="opts">${q.choices.map((c, k) => `<button class="opt" data-k="${k}">${esc(c)}</button>`).join('')}</div>` : `<textarea class="exin" rows="3" placeholder="اكتب إجابتك…"></textarea>`}
  </div>`).join('') + `<button class="btn gold wide" id="sub">سلّم الامتحان</button>`;
  $('#ex').addEventListener('click', e => { const o = e.target.closest('.opt'); if (!o || o.closest('.exq').dataset.done) return; o.closest('.exq').querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === o)); });
  { const d = $('#exdl'); if (d) d.onclick = () => deliverExamPdf(id); }
  const exdl = $('#exdl'); if (exdl) exdl.onclick = () => deliverExamPdf(id);
  $('#sub').onclick = async () => {
    clearInterval(iv);
    const boxes = [...app.querySelectorAll('.exq')];
    const answers = boxes.map(b => { const sel = b.querySelector('.opt.sel'); return sel ? +sel.dataset.k : -1; });
    let res;
    try { res = await api('/api/exam/grade', { id, answers }); } catch (e) { toast('حاول تاني بعد شوية.'); return; }
    boxes.forEach((box, i) => {
      const r = res.review[i]; box.classList.add('locked');
      if (r && r.type === 'mcq') box.querySelectorAll('.opt').forEach((x, k) => { if (k === r.correct) x.classList.add('right'); else if (x.classList.contains('sel')) x.classList.add('wrong'); });
      if (r && r.type === 'short') { const ta = box.querySelector('.exin'); if (ta) ta.disabled = true; const d = document.createElement('div'); d.className = 'model'; d.innerHTML = 'الإجابة النموذجية: ' + esc(stripPages(r.answer || '')); box.append(d); }
    });
    const pct = res.pct || 0;
    const label = pct >= 85 ? 'ممتاز' : pct >= 70 ? 'جيد جدًا' : pct >= 50 ? 'مقبول' : 'محتاج مراجعة';
    const card = document.createElement('div'); card.className = 'result';
    card.innerHTML = `<div class="ring" style="--p:${pct}"><span>${ar(pct)}٪</span></div><div><h2>${label}</h2><p>${ar(res.score)} صح من ${ar(res.total)} · الوقت ${tm.textContent}</p><a class="btn gold" href="#/">رجوع للتطبيق</a></div>`;
    $('#ex').before(card); const d2 = card.querySelector('#exdl2'); if (d2) d2.onclick = () => deliverExamPdf(id); card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
}

/* ---------------- quick exam ---------------- */
async function viewExam(id) {
  const f = findLesson(id); if (!f || !f.l.available) return (location.hash = '#/subject/' + S.subject);
  const { l, u } = f;
  chrome(`<a class="back" href="#/lesson/${id}">→ الدرس</a>
  <section class="hero sm"><div class="kicker"><span></span>${u.title}<span></span></div><h1>امتحان <em>سريع</em></h1>
  <p>${esc(l.title)} · ٦ أسئلة من الدرس</p></section>
  <div class="exambar"><span class="timer" id="tm">٠٠:٠٠</span><span class="exmeta" id="exm">جاري تجهيز الأسئلة…</span></div>
  <div id="ex"><div class="loading"><i></i><i></i><i></i></div></div>`);
  let qs;
  try { qs = cached(id, 'q') || (await questionsFor(id)); cache(id, 'q', qs); }
  catch (e) { $('#ex').innerHTML = `<p class="note">${plain(e)}</p>`; return; }
  if (!Array.isArray(qs) || !qs.length) { $('#ex').innerHTML = `<p class="note">حاول تاني بعد شوية.</p>`; return; }
  const t0 = Date.now(), tm = $('#tm');
  const tick = () => { const s = Math.floor((Date.now() - t0) / 1000); tm.textContent = `${ar(pad(Math.floor(s / 60)))}:${ar(pad(s % 60))}`; };
  tick(); const iv = setInterval(tick, 1000);
  $('#exm').textContent = 'اختار الإجابة الصح';
  $('#ex').innerHTML = qs.map((q, i) => `<div class="exq" data-i="${i}" data-a="${q.type === 'mcq' ? +q.answer : -1}">
    <b>${ar(i + 1)}. ${esc(q.q)}</b>
    ${q.choices ? `<div class="opts">${q.choices.map((c, k) => `<button class="opt" data-k="${k}">${esc(c)}</button>`).join('')}</div>` : `<textarea class="exin" rows="3" placeholder="اكتب إجابتك…"></textarea><div class="model" hidden>${esc(stripPages(q.answer))}</div>`}
  </div>`).join('') + `<button class="btn gold wide" id="sub">سلّم الامتحان</button><button class="btn ghost wide" id="exdl" style="margin-top:8px">ملف الامتحان (PDF)</button>`;
  $('#ex').addEventListener('click', e => { const o = e.target.closest('.opt'); if (!o || o.closest('.exq').dataset.done) return; const box = o.closest('.exq'); box.querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === o)); });
  { const d = $('#exdl'); if (d) d.onclick = () => deliverExamPdf(id); }
  $('#sub').onclick = () => {
    clearInterval(iv);
    const boxes = [...app.querySelectorAll('.exq')];
    let right = 0, mcq = 0;
    boxes.forEach(box => {
      const a = +box.dataset.a; if (a < 0) return; mcq++;
      const sel = box.querySelector('.opt.sel');
      box.querySelectorAll('.opt').forEach((x, i) => { if (i === a) x.classList.add('right'); else if (x === sel) x.classList.add('wrong'); });
      if (sel && +sel.dataset.k === a) right++;
    });
    const pct = mcq ? Math.round(right / mcq * 100) : 0;
    const label = pct >= 85 ? 'ممتاز' : pct >= 70 ? 'جيد جدًا' : pct >= 50 ? 'مقبول' : 'محتاج مراجعة';
    const card = document.createElement('div'); card.className = 'result';
    card.innerHTML = `<div class="ring" style="--p:${pct}"><span>${ar(pct)}٪</span></div>
      <div><h2>${label}</h2><p>${ar(right)} صح من ${ar(mcq)} اختيار · الوقت ${tm.textContent}</p>
      <button class="btn gold" id="again">امتحان تاني</button><button class="btn ghost" id="exdl2">نزّل الامتحان PDF</button></div>`;
    $('#ex').before(card); card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    $('#again').onclick = () => location.hash = '#/'; setTimeout(() => location.hash = '#/exam/' + id, 60);
    $('#exdl').onclick = () => deliverExamPdf(id);
    app.querySelectorAll('.exq').forEach(b => b.classList.add('locked'));
  };
}

/* ---------------- lesson PDF ---------------- */
function docHTML(id, kind = 'lesson') {
  const f = findLesson(id); const { b, u, l } = f;
  const ex = cached(id, 'ex') || '', qs = cached(id, 'q') || [];
  const L = 'أبجد'.split('');
  const cover = `<div class="cv">
    <div class="cv-top"><span class="cv-m">ب</span><span class="cv-name">بكالوريا</span><span class="cv-tag">${kind === 'exam' ? 'امتحان' : 'ملخص'}</span></div>
    <h1>${esc(l.title)}</h1>
    <div class="cv-meta">اللغة العربية · ${u.title}${u.name ? ' · ' + u.name : ''}</div>
    <div class="cv-meta2">تانية بكالوريا · بكالوريا</div>
    <div class="cv-rule"></div>
  </div>`;
  const qsHtml = qs.map((q, i) => `<div class="qq"><b>${ar(i + 1)}. ${esc(q.q)}</b>${q.choices ? '<div class="ch">' + q.choices.map((c, k) => `<div>${L[k]}) ${esc(c)}</div>`).join('') + '</div>' : '<div class="dots">………………………………………………………</div>'}</div>`).join('');
  const model = qs.map((q, i) => `<div class="qq"><b>${ar(i + 1)}.</b> ${q.choices ? L[+q.answer] + ') ' + esc(q.choices[+q.answer] ?? '') : esc(stripPages(q.answer))}</div>`).join('');
  const body = kind === 'exam'
    ? `<h2>أسئلة الامتحان</h2><div class="sec">${qsHtml}</div><h2>نموذج الإجابة</h2><div class="sec">${model}</div>`
    : `<h2>ملخص الدرس</h2><div class="sec msg">${md(ex)}</div><h2>أسئلة على الدرس</h2><div class="sec">${qsHtml}</div><h2>نموذج الإجابة</h2><div class="sec">${model}</div>`;
  return `${cover}${body}<div class="dfoot"><span>بكالوريا</span><span>${kind === 'exam' ? 'امتحان' : 'ملخص'} من إعداد التطبيق</span></div>`;
}
async function ensureLessonText(id) {
  let ex = cached(id, 'ex'), qs = cached(id, 'q');
  if (!ex) { try { ex = (await api('/api/explain', { lessonId: id })).text; } catch (e) { ex = (await api('/api/chat', { lessonId: id, message: 'اشرح الدرس ده' })).text; } cache(id, 'ex', ex); }
  if (!qs) { qs = (await questionsFor(id)); cache(id, 'q', qs); }
}
// The file is the app's own summary of the lesson: cover, summary, questions, model answers.
async function renderDoc(html, raw) {
  await ensurePdfTools();
  if (!window.html2canvas || !window.jspdf) throw new Error('حاول تاني بعد شوية.');
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;top:0;left:0;width:794px;direction:ltr;z-index:-1;background:#fff';
  const host = document.createElement('div'); host.className = 'doc pdfdoc'; host.setAttribute('dir', 'rtl');
  host.innerHTML = raw ? html : `<div class="pdfin">${html}</div>`;
  host.style.cssText = 'width:794px;max-width:none;margin:0;padding:0';
  wrap.append(host); document.body.append(wrap);
  const sy = window.scrollY, sx = window.scrollX; window.scrollTo(0, 0);
  try {
    await Promise.all([...host.querySelectorAll('img')].map(im => im.complete && im.naturalWidth ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const canvas = await window.html2canvas(host, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 794, windowHeight: host.scrollHeight, scrollX: 0, scrollY: 0 });
    const sliceH = Math.floor(canvas.width * ph / pw);
    let y = 0, first = true;
    while (y < canvas.height) {
      const h = Math.min(sliceH, canvas.height - y);
      const c = document.createElement('canvas'); c.width = canvas.width; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, h); g.drawImage(canvas, 0, -y);
      if (!first) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pw, h * pw / canvas.width, undefined, 'FAST');
      first = false; y += h;
    }
  } finally { wrap.remove(); window.scrollTo(sx, sy); }
  return pdf.output('blob');
}
async function buildPdf(id, kind = 'lesson') {
  const f = findLesson(id); if (!f) throw new Error('حاول تاني بعد شوية.');
  return buildLessonPdfText(id, kind);
}
const arDate = () => { const d = new Date(); return `${ar(d.getDate())}/${ar(d.getMonth() + 1)}/${ar(d.getFullYear())}`; };
function chatDocHTML(q, a) {
  const title = String(q).replace(/\s+/g, ' ').trim().slice(0, 80);
  const cover = `<div class="cv">
    <div class="cv-top"><span class="cv-m">ب</span><span class="cv-name">بكالوريا</span><span class="cv-tag">ملخص</span></div>
    <h1>${esc(title)}</h1>
    <div class="cv-meta">مساعد بكالوريا · تانية بكالوريا</div>
    <div class="cv-meta2">${arDate()}</div>
    <div class="cv-rule"></div>
  </div>`;
  return `${cover}<h2>السؤال</h2><div class="sec">${md(q)}</div><h2>الإجابة</h2><div class="sec msg">${md(a)}</div>
  <div class="dfoot"><span>بكالوريا</span><span>ملخص من إعداد التطبيق</span></div>`;
}
async function buildChatPdf(q, a) { return renderDoc(chatDocHTML(q, a)); }
const fileStore = new Map(); let fileSeq = 0;
function keepFile(blob, name) { const id = String(++fileSeq); fileStore.set(id, { blob, name }); return id; }
function pdfCardHtml(title, id, size) {
  const kb = size ? `${ar(Math.max(1, Math.round(size / 1024)))} كيلوبايت` : '';
  return `<div class="pdfcard"><div class="pc-t">${esc(title)}</div><div class="pc-s">PDF${kb ? ' · ' + kb : ''}</div>
  <div class="pdfbtns"><button class="btn gold" data-dl="${id}">نزّل الملف</button><button class="btn ghost" data-share="${id}">مشاركة</button></div>
  <div class="pc-h">لو التحميل مفتحش، اضغط «مشاركة» واختار «حفظ في الملفات».</div></div>`;
}
function blobToB64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
}
// التنزيل بيتبعت كـ form POST والسيرفر بيرجّع الملف نفسه — أضمن طريقة على أندرويد
async function downloadViaForm(blob, name) {
  const data = await blobToB64(blob);
  const f = document.createElement('form');
  f.method = 'POST'; f.action = '/api/pdf'; f.target = '_blank'; f.acceptCharset = 'UTF-8'; f.style.display = 'none';
  const add = (k, v) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i); };
  add('name', name); add('data', data);
  document.body.append(f);
  f.submit();
  setTimeout(() => f.remove(), 4000);
}
async function sharePdf(blob, name) {
  try {
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  await savePdf(blob, name);
}
function showFileCard(title, blob, name) {
  const chat = document.getElementById('chat');
  if (!chat) return;
  const d = document.createElement('div'); d.className = 'msg a';
  d.innerHTML = `<span class="ava">ب</span><div class="body">${pdfCardHtml(title, keepFile(blob, name), blob.size)}</div>`;
  chat.append(d); chat.scrollTop = chat.scrollHeight;
}
async function savePdf(blob, name) {
  // 1) تطبيق أندرويد: الملف بيتسلم للجهاز مباشرة
  try {
    if (window.Bakaloria && window.Bakaloria.savePdf) {
      const b64 = await blobToB64(blob);
      if (window.Bakaloria.savePdf(b64, name)) { toast('الملف اتحفظ في التنزيلات'); return; }
    }
  } catch (e) { }
  // 2) تنزيل مباشر من السيرفر
  try { await downloadViaForm(blob, name); } catch (e) { }
  showFileCard(name, blob, name);
  toast('الملف بينزل…');
}
async function deliverPdf(id) {
  const f = findLesson(id); if (!f) return;
  toast('بجهز ملف الدرس…');
  try { const blob = await buildPdf(id); await savePdf(blob, f.l.title + '.pdf'); }
  catch (e) { toast('حاول تاني بعد شوية.'); }
}
async function deliverExamPdf(id) {
  const f = findLesson(id); if (!f) return;
  toast('بجهز ملف الامتحان…');
  try { const blob = await buildPdf(id, 'exam'); await savePdf(blob, 'امتحان ' + f.l.title + '.pdf'); }
  catch (e) { toast('حاول تاني بعد شوية.'); }
}
async function makeChatPdf(target, q, a) {
  let box = target || document.getElementById('chat');
  if (!box) return;
  if (!box.classList || !box.classList.contains('body')) {
    box.innerHTML = '<span class="ava">ب</span><div class="body"></div>';
    box = box.querySelector('.body') || box;
  }
  box.querySelectorAll('.pdfslot,.pdfnote').forEach(x => x.remove());
  const slot = document.createElement('div');
  slot.className = 'pdfslot';
  slot.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
  box.append(slot);
  const chat = document.getElementById('chat'); if (chat) chat.scrollTop = chat.scrollHeight;
  try {
    const blob = await buildChatPdfText(q, a);
    const name = 'ملخص بكالوريا.pdf';
    slot.innerHTML = pdfCardHtml('ملخص من الشات', keepFile(blob, name), blob.size);
  } catch (e) {
    const nid = String(++cpSeq); cpStore.set(nid, { q, a });
    slot.className = 'pdfnote';
    slot.innerHTML = `<span>مقدرتش أجهّز ملف PDF دلوقتي — الإجابة فوق زي ما هي. </span><button class="btn ghost" data-cpdf="${nid}">جرّب تاني</button>`;
  }
  if (chat) chat.scrollTop = chat.scrollHeight;
}

/* ---------- PDF: نص عربي مرسوم بالخط، بتشكيل المتصفح نفسه ---------- */
const PDF_W = 595.28, PDF_H = 841.89, PDF_M = 54, PDF_CW = PDF_W - PDF_M * 2, PDF_S = 3;
let _pdfCtx = null, _pdfFonts = null;
function pdfMeasure() { if (!_pdfCtx) { const c = document.createElement('canvas'); _pdfCtx = c.getContext('2d'); } return _pdfCtx; }
function pdfSetFont(g, size, bold) { g.font = `${bold ? '700' : '400'} ${size * PDF_S}px Amiri, serif`; }
async function pdfFontsReady() {
  if (_pdfFonts) return _pdfFonts;
  _pdfFonts = (async () => {
    try {
      if (document.fonts) {
        await Promise.all([document.fonts.load('400 20px Amiri'), document.fonts.load('700 20px Amiri')]);
        await document.fonts.ready;
      }
    } catch (e) { }
  })();
  return _pdfFonts;
}
function pdfWrapLines(text, size, bold, maxW) {
  const g = pdfMeasure(); pdfSetFont(g, size, bold);
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
  const out = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (g.measureText(t).width / PDF_S > maxW && cur) { out.push(cur); cur = w; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
function pdfLineImg(text, size, bold, color, maxW, align) {
  const w = Math.max(20, Math.ceil(maxW)), h = Math.ceil(size * 1.66);
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * PDF_S); c.height = Math.ceil(h * PDF_S);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  pdfSetFont(g, size, bold); g.fillStyle = color; g.textBaseline = 'middle';
  g.direction = 'rtl'; g.textAlign = align === 'left' ? 'left' : 'right';
  g.fillText(text, align === 'left' ? 0 : c.width, c.height * 0.55);
  return { img: c.toDataURL('image/png'), w, h };
}
function pdfNew(st) { st.y = PDF_M + 10; return st; }
function pdfBreak(pdf, st, need) { if (st.y > PDF_H - PDF_M - (need || 28)) { pdf.addPage(); st.y = PDF_M + 10; } }
function pdfText(pdf, st, txt, o) {
  o = o || {};
  const size = o.size || 12.4, bold = !!o.bold, color = o.color || '#232428';
  const width = o.width || PDF_CW, align = o.align || 'right', gap = o.gap || 1.92;
  for (const ln of pdfWrapLines(txt, size, bold, width)) {
    pdfBreak(pdf, st, size * 2);
    const im = pdfLineImg(ln, size, bold, color, width, align);
    const x = align === 'left' ? PDF_M : PDF_W - PDF_M - im.w;
    pdf.addImage(im.img, 'PNG', x, st.y - size * 1.1, im.w, im.h);
    st.y += size * gap;
  }
}
function pdfRule(pdf, st, color) { pdf.setDrawColor((color || [228, 225, 218])[0], (color || [228, 225, 218])[1], (color || [228, 225, 218])[2]); pdf.setLineWidth(0.9); pdf.line(PDF_M, st.y, PDF_W - PDF_M, st.y); st.y += 16; }
function pdfHead(pdf, st, txt) {
  pdfBreak(pdf, st, 60);
  pdf.setFillColor(217, 183, 117); pdf.rect(PDF_W - PDF_M + 5, st.y - 11, 2.6, 14, 'F');
  pdfText(pdf, st, txt, { size: 15.5, bold: true, color: '#0E0F11', gap: 1.75 });
  st.y += 4;
}
function pdfBrand(pdf, st, right, left) {
  pdf.setFillColor(217, 183, 117); pdf.roundedRect(PDF_W - PDF_M - 24, st.y - 15, 24, 24, 7, 7, 'F');
  const mark = pdfLineImg('ب', 13, true, '#1B1305', 18, 'right');
  pdf.addImage(mark.img, 'PNG', PDF_W - PDF_M - 21, st.y - 12, 18, 18);
  const r = pdfLineImg(right, 13, true, '#141518', 120, 'right');
  pdf.addImage(r.img, 'PNG', PDF_W - PDF_M - 30 - r.w, st.y - 13 * 1.1, r.w, r.h);
  const l = pdfLineImg(left, 9, false, '#82838A', 240, 'left');
  pdf.addImage(l.img, 'PNG', PDF_M, st.y - 9 * 1.1, l.w, l.h);
  st.y += 20;
}
function pdfFooter(pdf, right, left) {
  const y = PDF_H - PDF_M;
  pdf.setDrawColor(228, 225, 218); pdf.setLineWidth(0.8); pdf.line(PDF_M, y - 14, PDF_W - PDF_M, y - 14);
  const r = pdfLineImg(right, 8.5, false, '#8C8D92', 200, 'right');
  pdf.addImage(r.img, 'PNG', PDF_W - PDF_M - r.w, y - 9, r.w, r.h);
  const l = pdfLineImg(left, 8.5, false, '#8C8D92', 200, 'left');
  pdf.addImage(l.img, 'PNG', PDF_M, y - 9, l.w, l.h);
}
function pdfBlocks(pdf, st, text) {
  for (const ln of String(text).split('\n')) {
    const t = ln.trim(); if (!t) { st.y += 5; continue; }
    if (/^#{1,4}\s/.test(t)) { st.y += 8; pdfText(pdf, st, t.replace(/^#+\s*/, ''), { size: 13.5, bold: true, color: '#8A6516', gap: 1.8 }); st.y += 2; continue; }
    if (/^\s*[-*•]\s+/.test(ln)) {
      const clean = t.replace(/^\s*[-*•]\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1');
      const lines = pdfWrapLines(clean, 12.4, false, PDF_CW - 22);
      let first = true;
      for (const l of lines) {
        pdfBreak(pdf, st, 26);
        if (first) { pdf.setFillColor(201, 162, 78); pdf.circle(PDF_W - PDF_M - 5, st.y - 4, 2.1, 'F'); first = false; }
        const im = pdfLineImg(l, 12.4, false, '#232428', PDF_CW - 22, 'right');
        pdf.addImage(im.img, 'PNG', PDF_W - PDF_M - 22 - im.w, st.y - 12.4 * 1.1, im.w, im.h);
        st.y += 12.4 * 1.92;
      }
      continue;
    }
    pdfText(pdf, st, t.replace(/\*\*(.+?)\*\*/g, '$1'), { size: 12.4 });
  }
}
async function buildChatPdfText(q, a) {
  await ensurePdfTools(); await pdfFontsReady();
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const st = pdfNew({});
  pdfBrand(pdf, st, 'بكالوريا', 'ملخص من إعداد التطبيق · ' + arDate());
  pdfRule(pdf, st, [217, 183, 117]);
  st.y += 6;
  pdfText(pdf, st, String(q).replace(/\s+/g, ' ').trim().slice(0, 90), { size: 21, bold: true, color: '#0E0F11', gap: 1.7 });
  st.y += 2;
  pdfText(pdf, st, 'مساعد بكالوريا · تانية بكالوريا · البكالوريا المصرية', { size: 9.5, color: '#8C8D92', gap: 1.9 });
  st.y += 14;
  pdfHead(pdf, st, 'السؤال');
  pdfText(pdf, st, q, { size: 12.4 }); st.y += 12;
  pdfHead(pdf, st, 'الإجابة');
  pdfBlocks(pdf, st, stripPages(String(a)));
  pdfFooter(pdf, 'بكالوريا', 'ملخص من إعداد التطبيق');
  return pdf.output('blob');
}
async function buildLessonPdfText(id, kind) {
  const f = findLesson(id); if (!f) throw new Error('حاول تاني بعد شوية.');
  const { u, l } = f;
  const [sum, qr, exr] = await Promise.all([
    api('/api/summary', { lessonId: id }),
    cached(id, 'q') ? Promise.resolve({ questions: cached(id, 'q') }) : questionsFor(id).then(q => ({ questions: q })),
    cached(id, 'ex') ? Promise.resolve({ text: cached(id, 'ex') }) : api('/api/explain', { lessonId: id }).catch(() => ({ text: '' }))
  ]);
  const qs = (qr.questions || []).filter(q => q && q.q); if (qr.questions) cache(id, 'q', qr.questions);
  const ex = String(exr.text || ''); if (ex) cache(id, 'ex', ex);
  const sm = sum.summary || {};
  const L = 'أبجد'.split('');
  await ensurePdfTools(); await pdfFontsReady();
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const st = pdfNew({});
  pdfBrand(pdf, st, 'بكالوريا', (kind === 'exam' ? 'امتحان' : 'ملخص') + ' · ' + arDate());
  pdfRule(pdf, st, [217, 183, 117]);
  st.y += 6;
  pdfText(pdf, st, sum.title || l.title, { size: 21, bold: true, color: '#0E0F11', gap: 1.7 });
  st.y += 2;
  pdfText(pdf, st, `${f.s.title} · ${u.title}`, { size: 9.5, color: '#8C8D92' });
  if (sum.source) pdfText(pdf, st, stripSrcPrefix(sum.source), { size: 9.5, color: '#8C8D92' });
  st.y += 14;
  const list = arr => arr.forEach(p => pdfText(pdf, st, '• ' + p, { size: 12.2 }));
  if (kind !== 'exam') {
    if ((sm.points || []).length) { pdfHead(pdf, st, 'المفاهيم الأساسية'); list(sm.points); st.y += 8; }
    if ((sm.terms || []).length) { pdfHead(pdf, st, 'المصطلحات'); sm.terms.forEach(t => pdfText(pdf, st, `${t.t}: ${t.d}`, { size: 12.2 })); st.y += 8; }
    if ((sm.laws || []).length) { pdfHead(pdf, st, 'القوانين والمعادلات والأكواد'); list(sm.laws); st.y += 8; }
    if ((sm.dates || []).length) { pdfHead(pdf, st, 'التواريخ'); sm.dates.forEach(t => pdfText(pdf, st, `${t.d}: ${t.e}`, { size: 12.2 })); st.y += 8; }
    if (ex.trim()) { pdfHead(pdf, st, 'شرح وأمثلة'); pdfBlocks(pdf, st, stripPages(ex)); st.y += 8; }
  }
  if (qs.length) {
    pdfHead(pdf, st, kind === 'exam' ? 'أسئلة الامتحان' : 'أسئلة مراجعة بإجاباتها');
    qs.forEach((q, i) => {
      pdfText(pdf, st, `${ar(i + 1)}. ${q.q}`, { size: 12.4, bold: true, color: '#0E0F11' });
      if (q.choices) q.choices.forEach((c, k) => pdfText(pdf, st, `${L[k]}) ${c}`, { size: 11.6, color: '#3A3B3F', gap: 1.8 }));
      if (kind !== 'exam') {
        const ans = q.choices ? `${L[+q.answer]}) ${q.choices[+q.answer] || ''}` : stripPages(q.answer || '');
        pdfText(pdf, st, 'الإجابة: ' + ans, { size: 11.8, bold: true, color: '#7A5A12' });
        if (q.why) pdfText(pdf, st, stripPages(String(q.why)), { size: 11, color: '#55565B' });
      }
      st.y += 6;
    });
    if (kind === 'exam') {
      st.y += 8; pdfHead(pdf, st, 'نموذج الإجابة');
      qs.forEach((q, i) => pdfText(pdf, st, `${ar(i + 1)}. ${q.choices ? L[+q.answer] + ') ' + (q.choices[+q.answer] || '') : stripPages(q.answer || '')}`, { size: 12, color: '#232428' }));
    }
  }
  pdfFooter(pdf, 'بكالوريا', (kind === 'exam' ? 'امتحان' : 'ملخص') + ' من إعداد التطبيق');
  return pdf.output('blob');
}
const stripSrcPrefix = s => String(s).replace(/^المصدر:\s*/, 'المصدر: ');

/* ---------------- print ---------------- */
async function viewPrint(id) {
  const f = findLesson(id); if (!f) return (location.hash = '#/');
  const { b, u, l } = f;
  app.innerHTML = `<div class="printbar"><button class="btn gold" id="pb" disabled>جاري تجهيز الدرس…</button><a class="btn ghost" href="#/lesson/${id}">رجوع للدرس</a></div><div class="doc" id="doc"><p>جاري تجهيز ملف الدرس…</p></div>`;
  let ex = cached(id, 'ex'), qs = cached(id, 'q');
  try {
    if (!ex) { try { ex = (await api('/api/explain', { lessonId: id })).text; } catch (e) { ex = (await api('/api/chat', { lessonId: id, message: 'اشرح الدرس ده' })).text; } cache(id, 'ex', ex); }
    if (!qs) { qs = (await questionsFor(id)); cache(id, 'q', qs); }
  } catch (e) { $('#doc').innerHTML = `<p>${plain(e)}</p>`; return; }
  $('#doc').innerHTML = docHTML(id, 'lesson');
  const pb = $('#pb'); pb.disabled = false; pb.textContent = 'طباعة / حفظ كـ PDF'; pb.onclick = () => print();
  document.body.dataset.ready = '1';
}

/* ---------------- المحفوظات ---------------- */
const LIBSUB = { arabic: 'اللغة العربية', math: 'الرياضيات', physics: 'الفيزياء', chem: 'الكيمياء', biz: 'إدارة الأعمال', history: 'التاريخ الوطني', psych: 'علم النفس', prog: 'البرمجة والذكاء الاصطناعي', english: 'اللغة الإنجليزية', acct: 'المحاسبة', lang2: 'اللغة الأجنبية الثانية', fr: 'الفرنسية', de: 'الألمانية', it: 'الإيطالية', es: 'الإسبانية', zh: 'الصينية' };
async function viewLibrary() {
  chrome(`<section class="hero sm"><div class="kicker"><span></span>مكتبتك<span></span></div><h1>المكتبة</h1><p id="libp">بنحمّل الكتب…</p></section><div id="libl"></div>`);
  let books = [];
  try { const r = await fetch('/data/library.json', { cache: 'no-store' }); books = (await r.json()).books || []; } catch { }
  try { const r2 = await fetch('/data/extbooks.json', { cache: 'no-store' }); const ex = (await r2.json()).books || []; books = books.concat(ex); } catch { }
  const box = document.getElementById('libl'); if (!box) return;
  document.getElementById('libp').textContent = books.length ? ar(books.length) + ' ملف' : 'المكتبة مش متاحة دلوقتي، جرّب بعد شوية.';
  const g = {}; books.forEach(b => (g[b.subject] = g[b.subject] || []).push(b));
  const mb = n => ar(Math.max(1, Math.round(n / 1048576))) + ' ميجا';
  box.innerHTML = Object.keys(g).map(k => `<h3 style="margin:18px 4px 8px">${esc(LIBSUB[k] || k)}</h3>` + g[k].map(b => `<a class="ls on" style="display:block;margin:6px 0" href="${esc(b.url)}" target="_blank" rel="noopener"><span class="ls-t">${esc(b.title)}</span><span class="ls-k">${esc(b.publisher || '')} · ${mb(b.size || 0)}${b.rating ? ' · ★ ' + esc(b.rating) : ''}</span><span class="ls-go">افتح ←</span></a>`).join('')).join('');
}
function viewSaved() {
  const all = savedAll();
  chrome(`<section class="hero sm"><div class="kicker"><span></span>مراجعتك<span></span></div><h1>المحفوظات</h1>
  <p>${all.length ? ar(all.length) + ' سؤال محفوظ · سلسلتك ' + ar(streakN()) + ' يوم' : 'لسه مفيش حاجة محفوظة. اسأل في أي درس واضغط «حفظ السؤال».'}</p></section>
  <div class="saved">${all.map((x, i) => `<div class="svrow" data-i="${i}">
    <div class="svh"><a href="#/lesson/${x.lesson}">${esc(x.title || 'درس')}</a><button class="svdel" data-del="${i}">حذف</button></div>
    <b>${esc(x.q)}</b>
    <div class="sva">${md(String(x.a).slice(0, 700))}</div>
  </div>`).join('')}</div>`);
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const all2 = savedAll(); all2.splice(+b.dataset.del, 1); LS.set('saved', all2); viewSaved(); });
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-sv]'); if (!b || b.disabled) return;
  try { const [lid, t, q, a] = JSON.parse(decodeURIComponent(b.dataset.sv)); saveItem(lid, t, q, a); b.textContent = 'اتحفظ ✓'; b.disabled = true; } catch { }
});

/* ---------------- نظام البكالوريا ---------------- */
let SYS = null;

async function viewSystem() {
  if (!SYS) { try { SYS = await (await fetch('/data/system.json')).json(); } catch { SYS = { sections: [] }; } }
  const secs = SYS.sections || [];
  const idx = secs.map((s, i) => '<a class="syx" href="#sys' + i + '">' + esc(s.title) + '</a>').join('');
  const chip = o => (o && o.s && o.s.url) ? '<a class="syc" href="' + esc(o.s.url) + '" target="_blank" rel="noopener">' + esc(o.s.name || 'مصدر') + (o.s.ref ? ' · ' + esc(o.s.ref) : '') + '</a>' : '';
  const body = secs.map((s, i) => {
    const items = (s.items || []).map(o => '<li>' + esc(o.t) + ' ' + chip(o) + '</li>').join('');
    const tab = (s.table && s.table.head) ? '<div class="sytw"><table class="sytab"><thead><tr>' + s.table.head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + (s.table.rows || []).map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : '';
    return '<details class="sec sy syd" id="sys' + i + '"><summary>' + esc(s.title) + '</summary>' + (s.lead ? '<p class="sylead">' + esc(s.lead) + '</p>' : '') + tab + '<ul class="syl">' + items + '</ul>' + (s.note ? '<p class="syn">' + esc(s.note) + '</p>' : '') + '</details>';
  }).join('');
  const srcs = [...new Set(secs.flatMap(s => (s.items || []).map(i => i.s && i.s.url).filter(Boolean)))];
  chrome('<section class="hero sm"><div class="kicker"><span></span>دليل الطالب<span></span></div><h1>نظام البكالوريا</h1>' +
  '<p>قواعد شهادة البكالوريا المصرية للسنة الدراسية ٢٠٢٦/٢٠٢٧. المصدر نص القرار الوزاري ١٥٠ لسنة ٢٠٢٦ وتغطية صحفية، وكل بند جنبه مصدره.</p></section>' +
  '<div class="sec sy"><h2>اسأل عن النظام</h2>' +
  '<form class="sysf" id="sf"><textarea id="sin" rows="2" placeholder="مثال: كام فرصة امتحان في الصف التاني؟ ولا إيه مواد مسار الهندسة؟"></textarea><button class="btn gold" id="sgo" type="submit">اسأل</button></form>' +
  '<div id="sans"></div></div>' +
  '<div class="sec sy"><h2>الفهرس</h2><div class="syidx">' + idx + '</div></div>' + body +
  '<div class="sec sy"><h2>المصادر</h2><ul class="syl syr">' + srcs.map(u => '<li><a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(u.replace(/^https?:\/\//, '').slice(0, 72)) + '</a></li>').join('') + '</ul>' +
  '<p class="syn">آخر تحديث: ' + esc(SYS.updated || '') + '</p></div>');
  const form = document.getElementById('sf'), box = document.getElementById('sans'), btn = document.getElementById('sgo');
  const hist = [];
  form.onsubmit = async e => {
    e.preventDefault();
    const q = document.getElementById('sin').value.trim(); if (q.length < 2) return;
    document.getElementById('sin').value = ''; btn.disabled = true;
    const t = document.createElement('div'); t.className = 'msg'; t.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>'; box.appendChild(t);
    try { const j = await api('/api/system', { message: q, history: hist.slice(0, -1) }); hist.push({ role: 'user', text: q }, { role: 'assistant', text: j.text }); t.innerHTML = md(j.text); }
    catch (err) { t.innerHTML = plain(err); }
    btn.disabled = false;
  };
}
/* ---------------- router ---------------- */
let firstLoad = true;
async function route() {
  const opening = firstLoad; firstLoad = false;
  const path = location.pathname.replace(/\/+$/, '');
  if (path.startsWith('/e/')) {
    if (!S.cur) S.cur = await (await fetch('/vendor/data/curriculum.json')).json();
    return viewExamLink(path.slice(3).replace(/[^a-z0-9]/g, ''));
  }
  if (!S.cur) S.cur = await (await fetch('/vendor/data/curriculum.json')).json();
  const h = location.hash.replace(/^#/, '') || '/'; const p = h.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (!p.length) return viewChat(opening ? 'new' : undefined);
  if (p[0] === 'chat') return viewChat(p[1] || 'new');
  if (p[0] === 'library') return viewLibrary();
  if (p[0] === 'saved') return viewSaved();
  if (p[0] === 'system') return viewSystem();
  if (p[0] === 'tracks') return viewTrack();
  if (p[0] === 'elective') return viewElective();
  if (p[0] === 'subjects') return viewSubjects(p[1] === 'all');
  if (p[0] === 'subject') return viewSubject(p[1] || S.subject, p[2]);
  if (p[0] === 'lesson') return viewLesson(p[1]);
  if (p[0] === 'exam') return viewExam(p[1]);
  if (p[0] === 'print') return viewPrint(p[1]);
  location.hash = '#/';
}
addEventListener('hashchange', route); route();

(function(){try{const st=document.createElement('style');st.textContent='.pdfslot{margin-top:10px}.pdfnote{margin-top:10px;font-size:14px;color:#c9c3b4;display:flex;gap:8px;align-items:center;flex-wrap:wrap}';document.head.append(st);}catch(e){}})();

/* ---------------- شهادة إتمام الامتحان ---------------- */
(function () {
  const toEn = s => String(s || '').replace(/[\u0660-\u0669]/g, d => String('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(d)));
  const numOf = s => { const t = toEn(s).replace(/[^\d.]/g, ''); return t ? parseFloat(t) : 0; };
  function certHTML(o) {
  var G = '#C8A24A', GD = '#6E5214', INK = '#241D12', MU = '#6B5B41', FAINT = '#8C7A5A';
  var nm = String(o.name || '');
  var nfs = nm.length > 26 ? 29 : nm.length > 18 ? 36 : 46;
  var subj = String(o.subject || '');
  var sfs = subj.length > 46 ? 19 : subj.length > 30 ? 22 : 25;
  var pct = ar(o.pct) + '\u066a';
  var grade = (o.score && o.total) ? ('\u0627\u0644\u062f\u0631\u062c\u0629 ' + ar(o.score) + ' \u0645\u0646 ' + ar(o.total)) : '\u0646\u0633\u0628\u0629 \u0627\u0644\u0646\u062c\u0627\u062d';
  var lab = String(o.label || '');
  if (!lab || lab.indexOf('\u0645\u062d\u062a\u0627\u062c') >= 0 || lab.indexOf('\u0636\u0639\u064a\u0641') >= 0 || lab.indexOf('\u0631\u0627\u0633\u0628') >= 0) lab = '\u0625\u062a\u0645\u0627\u0645 \u0627\u0644\u0627\u062e\u062a\u0628\u0627\u0631';
  var br = function (pos) {
    return '<div style="position:absolute;' + pos + ';width:42px;height:42px;border:0;border-color:' + G + ';border-style:solid;border-width:2px;opacity:.85"></div>';
  };
  return '<div dir="rtl" style="width:794px;height:1122px;box-sizing:border-box;position:relative;overflow:hidden;' +
      'background:linear-gradient(165deg,#FFFDF7 0%,#FCF4E0 42%,#F6EBCF 100%);' +
      'font-family:Tajawal,system-ui,-apple-system,sans-serif;color:' + INK + ';letter-spacing:0">' +

    '<div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% -8%,rgba(200,162,74,.20),rgba(255,255,255,0) 58%)"></div>' +
    '<div style="position:absolute;inset:17px;border:2px solid ' + G + '"></div>' +
    '<div style="position:absolute;inset:23px;border:1px solid rgba(200,162,74,.5)"></div>' +
    '<div style="position:absolute;top:34px;right:34px;width:46px;height:46px;border:0;border-color:' + G + ';border-style:solid;border-width:2px;border-left:0;border-bottom:0"></div>' +
    '<div style="position:absolute;top:34px;left:34px;width:46px;height:46px;border:0;border-color:' + G + ';border-style:solid;border-width:2px;border-right:0;border-bottom:0"></div>' +
    '<div style="position:absolute;bottom:34px;right:34px;width:46px;height:46px;border:0;border-color:' + G + ';border-style:solid;border-width:2px;border-left:0;border-top:0"></div>' +
    '<div style="position:absolute;bottom:34px;left:34px;width:46px;height:46px;border:0;border-color:' + G + ';border-style:solid;border-width:2px;border-right:0;border-top:0"></div>' +

    '<div style="position:relative;height:100%;box-sizing:border-box;padding:56px 64px 44px;display:flex;flex-direction:column;align-items:center;text-align:center">' +

      '<div style="width:74px;height:74px;border-radius:50%;border:1.5px solid ' + G + ';display:flex;align-items:center;justify-content:center;background:rgba(200,162,74,.10);font-family:Amiri,serif;font-weight:700;font-size:35px;color:' + GD + '">\u0628</div>' +
      '<div style="margin-top:10px;font-size:14px;font-weight:700;color:' + GD + '">\u0628\u0643\u0627\u0644\u0648\u0631\u064a\u0627</div>' +

      '<div style="margin-top:22px;font-family:Amiri,serif;font-weight:700;font-size:48px;line-height:1.25;color:' + GD + '">\u0634\u0643\u0631 \u0648\u062a\u0642\u062f\u064a\u0631</div>' +
      '<div style="margin-top:4px;font-size:10px;letter-spacing:3.6px;color:#A08A5C">CERTIFICATE OF APPRECIATION</div>' +
      '<div style="margin-top:14px;display:flex;align-items:center;gap:10px;width:280px">' +
        '<span style="flex:1;height:1px;background:rgba(200,162,74,.65)"></span>' +
        '<span style="width:7px;height:7px;background:' + G + ';transform:rotate(45deg)"></span>' +
        '<span style="flex:1;height:1px;background:rgba(200,162,74,.65)"></span>' +
      '</div>' +

      '<div style="flex:1;min-height:14px;display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%">' +
        '<div style="font-size:16px;color:' + MU + '">\u062a\u064f\u0642\u062f\u0650\u0651\u0645 \u0645\u0646\u0635\u0629 \u0628\u0643\u0627\u0644\u0648\u0631\u064a\u0627 \u0647\u0630\u0647 \u0627\u0644\u0634\u0647\u0627\u062f\u0629 \u0625\u0644\u0649</div>' +
        '<div style="margin-top:12px;width:100%;max-width:640px;font-family:Amiri,serif;font-weight:700;font-size:' + nfs + 'px;line-height:1.45;color:' + INK + ';overflow-wrap:break-word">' + esc(nm) + '</div>' +
        '<div style="margin-top:8px;width:100%;max-width:520px;height:1px;background:rgba(200,162,74,.55)"></div>' +
        '<div style="margin-top:20px;font-size:16px;color:' + MU + '">\u062a\u0642\u062f\u064a\u0631\u064b\u0627 \u0644\u0627\u062c\u062a\u064a\u0627\u0632\u0647 \u0627\u062e\u062a\u0628\u0627\u0631 \u0645\u0627\u062f\u0629</div>' +
        '<div style="margin-top:8px;width:100%;max-width:660px;font-family:Amiri,serif;font-weight:700;font-size:' + sfs + 'px;line-height:1.5;color:' + INK + ';overflow-wrap:break-word">' + esc(subj) + '</div>' +
        '<div style="margin-top:22px;display:flex;align-items:stretch;border:1px solid rgba(200,162,74,.7);border-radius:999px;overflow:hidden;background:rgba(255,255,255,.55)">' +
          '<div style="padding:12px 30px;display:flex;flex-direction:column;justify-content:center;align-items:center">' +
            '<span style="font-family:Amiri,serif;font-weight:700;font-size:30px;color:' + GD + ';line-height:1.2">' + pct + '</span>' +
            '<span style="font-size:12px;color:' + FAINT + '">\u0627\u0644\u0646\u062a\u064a\u062c\u0629</span>' +
          '</div>' +
          '<div style="width:1px;background:rgba(200,162,74,.45)"></div>' +
          '<div style="padding:12px 30px;display:flex;flex-direction:column;justify-content:center;align-items:center">' +
            '<span style="font-size:17px;font-weight:700;color:' + INK + '">' + esc(lab) + '</span>' +
            '<span style="font-size:12px;color:' + FAINT + '">' + grade + '</span>' +
          '</div>' +
        '</div>' +
        '<div style="margin-top:24px;font-size:15px;line-height:1.95;color:' + MU + ';max-width:580px">\u0648\u0630\u0644\u0643 \u0628\u0639\u062f \u0627\u062c\u062a\u064a\u0627\u0632\u0647 \u0627\u0644\u0627\u062e\u062a\u0628\u0627\u0631 \u0627\u0644\u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a \u0628\u0646\u062c\u0627\u062d\u060c \u0645\u062a\u0645\u0646\u064a\u0646 \u0644\u0647 \u062f\u0648\u0627\u0645 \u0627\u0644\u062a\u0648\u0641\u064a\u0642 \u0648\u0627\u0644\u062a\u0641\u0648\u0642.</div>' +
      '</div>' +


      '<div style="width:100%;display:flex;align-items:flex-end;justify-content:space-between;gap:16px">' +
        '<div style="flex:1;text-align:right;font-size:13px;color:' + MU + '">' +
          '<div style="font-size:11px;color:' + FAINT + '">\u0627\u0644\u062a\u0627\u0631\u064a\u062e</div>' +
          '<div style="margin-top:4px;font-weight:700">' + esc(o.date) + '</div>' +
        '</div>' +
        '<div style="width:96px;height:96px;border-radius:50%;border:1.5px dashed rgba(200,162,74,.8);display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(200,162,74,.09)">' +
          '<div style="font-family:Amiri,serif;font-weight:700;font-size:22px;color:' + GD + '">\u0628\u0643\u0627\u0644\u0648\u0631\u064a\u0627</div>' +
          '<div style="font-size:9px;letter-spacing:1.4px;color:#A08A5C;margin-top:2px">2027</div>' +
        '</div>' +
        '<div style="flex:1;text-align:left;font-size:13px;color:' + MU + '">' +
          '<div style="font-size:11px;color:' + FAINT + '">\u0631\u0642\u0645 \u0627\u0644\u0634\u0647\u0627\u062f\u0629</div>' +
          '<div style="margin-top:4px;font-weight:700;direction:ltr">' + esc(o.serial) + '</div>' +
        '</div>' +
      '</div>' +

      '<div style="margin-top:20px;padding-top:14px;border-top:1px solid rgba(200,162,74,.35);width:100%;font-size:12.5px;line-height:1.7;color:' + FAINT + '">' +
        '\u0634\u0647\u0627\u062f\u0629 \u0625\u062a\u0645\u0627\u0645 \u062f\u0627\u062e\u0644 \u062a\u0637\u0628\u064a\u0642 \u0628\u0643\u0627\u0644\u0648\u0631\u064a\u0627 \u00b7 \u063a\u064a\u0631 \u0645\u0639\u062a\u0645\u062f\u0629 \u0645\u0646 \u0648\u0632\u0627\u0631\u0629 \u0627\u0644\u062a\u0631\u0628\u064a\u0629 \u0648\u0627\u0644\u062a\u0639\u0644\u064a\u0645' +
      '</div>' +

    '</div></div>';
}
  async function makeCert(o) {
    const blob = await renderDoc(certHTML(o), true);
    await savePdf(blob, '\u0634\u0647\u0627\u062f\u0629 ' + o.subject + '.pdf');
  }
  function attach(card) {
    if (!card || card.dataset.certcard) return;
    card.dataset.certcard = '1';
    const ring = card.querySelector('.ring span');
    const pct = numOf(ring ? ring.textContent : '');
    const label = ((card.querySelector('h2') || {}).textContent || '').trim();
    const detail = toEn(((card.querySelector('p') || {}).textContent || ''));
    const m = detail.match(/(\d+)\s*\u0635\u062d\s*\u0645\u0646\s*(\d+)/);
    const ext = ((document.querySelector('#ext') || {}).textContent || '').trim();
    const heroP = ((document.querySelector('.hero.sm p') || {}).textContent || '').trim();
    let subject = (ext && ext.indexOf('\u062c\u0627\u0631\u064a') < 0) ? ext : (heroP.split('\u00b7')[0] || '').trim();
    if (!subject) subject = '\u0627\u0645\u062a\u062d\u0627\u0646 \u0628\u0643\u0627\u0644\u0648\u0631\u064a\u0627';
    const box = document.createElement('div');
    box.className = 'certbox';
    box.style.cssText = 'margin-top:16px;padding:14px;border:1px solid rgba(200,162,74,.5);border-radius:14px;background:rgba(200,162,74,.07);display:flex;flex-direction:column;gap:10px;max-width:360px';
    box.innerHTML = '<div style="font-size:15px;font-weight:700;color:#F2DFAC">\u0634\u0647\u0627\u062f\u0629 \u0625\u062a\u0645\u0627\u0645</div>' +
      '<input class="certname" maxlength="40" placeholder="\u0627\u0643\u062a\u0628 \u0627\u0633\u0645\u0643 \u0632\u064a \u0645\u0627 \u064a\u0638\u0647\u0631 \u0641\u064a \u0627\u0644\u0634\u0647\u0627\u062f\u0629" style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid rgba(200,162,74,.45);background:rgba(0,0,0,.25);color:inherit;font-family:inherit;font-size:14px">' +
      '<button class="btn gold" data-cert="1">\u0646\u0632\u0651\u0644 \u0627\u0644\u0634\u0647\u0627\u062f\u0629 (PDF)</button>' +
      '<div style="font-size:12px;color:#C9C2B0">\u0627\u0644\u0634\u0647\u0627\u062f\u0629 \u0628\u062a\u062a\u0648\u0644\u062f \u0645\u0646 \u0646\u062a\u064a\u062c\u062a\u0643 \u0641\u064a \u0627\u0644\u0627\u0645\u062a\u062d\u0627\u0646 \u062f\u0647.</div>';
    card.append(box);
    const inp = box.querySelector('.certname'), btn = box.querySelector('[data-cert]');
    inp.value = localStorage.getItem('bk:name') || '';
    btn.onclick = async () => {
      const nm = (inp.value || '').trim();
      if (nm.length < 2) { inp.focus(); try { toast('\u0627\u0643\u062a\u0628 \u0627\u0633\u0645\u0643 \u0627\u0644\u0623\u0648\u0644 \u0639\u0634\u0627\u0646 \u064a\u0638\u0647\u0631 \u0641\u064a \u0627\u0644\u0634\u0647\u0627\u062f\u0629.'); } catch (e) { } return; }
      localStorage.setItem('bk:name', nm);
      const old = btn.textContent; btn.disabled = true; btn.textContent = '\u0628\u062c\u0647\u0632 \u0627\u0644\u0634\u0647\u0627\u062f\u0629\u2026';
      try {
        await makeCert({ name: nm, subject: subject, pct: pct, label: label, score: m ? m[1] : '', total: m ? m[2] : '', date: arDate(), serial: 'BK-' + Date.now().toString(36).toUpperCase().slice(-6) });
      } catch (e) { try { toast('\u062d\u0627\u0648\u0644 \u062a\u0627\u0646\u064a \u0628\u0639\u062f \u0634\u0648\u064a\u0629.'); } catch (_) { } }
      finally { btn.textContent = old; btn.disabled = false; }
    };
  }
  const mo = new MutationObserver(list => {
    for (const mu of list) for (const n of mu.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.classList && n.classList.contains('result')) attach(n);
      else if (n.querySelector) { const r = n.querySelector('.result'); if (r) attach(r); }
    }
  });
  try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) { }
  document.querySelectorAll('.result').forEach(attach);
})();

function __bkDev(){try{var N=['mofarag_uid','bk_uid','muid'];for(var i=0;i<N.length;i++){var m=document.cookie.match(new RegExp('(?:^|; )'+N[i]+'=([^;]+)'));if(m&&m[1])return decodeURIComponent(m[1]);}var k='bk:dev',v=localStorage.getItem(k);if(!v){v='d'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);localStorage.setItem(k,v);}try{document.cookie='mofarag_uid='+encodeURIComponent(v)+'; Domain=mofarag.workers.dev; Path=/; Max-Age=63072000; SameSite=Lax';}catch(e){}return v;}catch(e){return '';}}
(function(){try{var d=document.createElement('div');d.id='bkRev';d.textContent='المحادثات بتتراجع بشكل مجهول لتحسين التطبيق.';var s=document.createElement('style');s.textContent='#bkRev{position:fixed;left:0;right:0;bottom:1px;text-align:center;font:10px/1.5 system-ui,-apple-system,sans-serif;opacity:.42;pointer-events:none;z-index:9}';(document.head||document.documentElement).appendChild(s);document.body.appendChild(d);}catch(e){}})();


(function(){try{
var dev=(typeof __bkDev==='function')?__bkDev():'';if(!dev)return;
function ls(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function lss(k,v){try{localStorage.setItem(k,v);}catch(e){}}
if(ls('bkRated')==='1')return;
function post(p,b){return fetch(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b||{})}).then(function(r){return r.json();});}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
var css='#bkRate{position:fixed;left:12px;right:12px;bottom:86px;max-width:520px;margin:0 auto;z-index:9998;background:#fffdf6;border:1px solid #e7dcc0;border-radius:18px;box-shadow:0 10px 30px rgba(60,45,10,.16);padding:14px 16px;direction:rtl;font-family:inherit;color:#2f2a20;display:none}'
+'#bkRate.on{display:block}'
+'#bkRate .bk-t{font-weight:700;font-size:15px;margin:0 0 2px}'
+'#bkRate .bk-s{font-size:12px;color:#8b8069;margin:0 0 10px}'
+'#bkRate .bk-x{position:absolute;top:6px;left:10px;border:0;background:transparent;font-size:20px;color:#b9ae97;cursor:pointer;line-height:1}'
+'#bkRate .bk-st{display:flex;gap:6px;justify-content:center;direction:ltr}'
+'#bkRate .bk-st button{border:0;background:transparent;font-size:30px;line-height:1;cursor:pointer;color:#ded3ba;padding:0 2px}'
+'#bkRate .bk-st button.on{color:#c99a2e}'
+'#bkRate .bk-more{display:none;margin-top:10px}'
+'#bkRate .bk-more.on{display:block}'
+'#bkRate textarea{width:100%;box-sizing:border-box;border:1px solid #e7dcc0;border-radius:12px;padding:8px 10px;font:inherit;font-size:13px;background:#fff;color:#2f2a20;resize:vertical;min-height:54px}'
+'#bkRate .bk-b{margin-top:8px;width:100%;border:0;border-radius:12px;background:#b08d3f;color:#fff;font:inherit;font-weight:700;font-size:14px;padding:10px;cursor:pointer}'
+'#bkRate .bk-b:disabled{opacity:.5}'
+'#bkRate .bk-thx{text-align:center;font-size:14px;font-weight:700;color:#5c7a3f;padding:8px 0}';
var st=document.createElement('style');st.textContent=css;(document.head||document.documentElement).appendChild(st);
var box=el('div');box.id='bkRate';
function gone(anim){
  try{
    if(!box)return;
    if(!anim){ if(box.parentNode)box.parentNode.removeChild(box); box=null; return; }
    box.style.transition='opacity .45s ease, transform .45s ease';
    box.style.opacity='0'; box.style.transform='translateY(12px)';
    var b2=box;
    setTimeout(function(){ try{ if(b2&&b2.parentNode)b2.parentNode.removeChild(b2); }catch(e){} box=null; },470);
  }catch(e){}
}
var x=el('button','bk-x','\u00d7');box.appendChild(x);
var t=el('div','bk-t','\u0639\u062c\u0628\u062a\u0643 \u0628\u0643\u0627\u0644\u0648\u0631\u064a\u0627\u061f');
var sb=el('div','bk-s','\u0642\u064a\u0651\u0645\u0646\u0627 \u0628\u0646\u062c\u0645\u0627\u062a \u2014 \u0631\u0623\u064a\u0643 \u0628\u064a\u0633\u0627\u0639\u062f\u0646\u0627 \u0646\u062d\u0633\u0651\u0646');
var stw=el('div','bk-st');var stars=[];for(var i=1;i<=5;i++){(function(k){var b=el('button','','\u2605');b.type='button';b.onclick=function(){pick(k);};stw.appendChild(b);stars.push(b);})(i);}
var more=el('div','bk-more');
var ta=document.createElement('textarea');ta.placeholder='\u0627\u0643\u062a\u0628 \u0631\u0623\u064a\u0643 \u0644\u0648 \u062d\u0628\u064a\u062a (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)';ta.maxLength=800;
var send=el('button','bk-b','\u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u062a\u0642\u064a\u064a\u0645');send.type='button';send.disabled=true;
more.appendChild(ta);more.appendChild(send);
box.appendChild(t);box.appendChild(sb);box.appendChild(stw);box.appendChild(more);
document.body.appendChild(box);
var val=0;
function pick(k){val=k;for(var i=0;i<5;i++){stars[i].className=(i<k)?'on':'';}send.disabled=false;more.className='bk-more on';}
x.onclick=function(){gone(false);post('/api/rate/dismiss',{dev:dev});};
send.onclick=function(){
  if(!val)return;send.disabled=true;send.textContent='\u0628\u0646\u062a\u0633\u062c\u0651\u0644\u2026';
  post('/api/rate/submit',{dev:dev,stars:val,text:(ta.value||'').slice(0,800)}).then(function(j){
    if(j&&j.ok)lss('bkRated','1');
    if(!box)return;
    box.innerHTML='';
    var th=el('div','bk-thx','\u0634\u0643\u0631\u064b\u0627 \u0644\u062a\u0642\u064a\u064a\u0645\u0643 \u2764');
    box.appendChild(th);
    setTimeout(function(){gone(true);},2200);
  }).catch(function(){ if(send){send.disabled=false;send.textContent='\u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u062a\u0642\u064a\u064a\u0645';} });
};
post('/api/rate/state',{dev:dev}).then(function(j){
  if(!j)return;
  if(j.rated){lss('bkRated','1');gone(false);return;}
  if(j.show&&box)box.className='on';
}).catch(function(){});
window.addEventListener('pageshow',function(ev){
  if(ls('bkRated')==='1'){gone(false);return;}
  if(ev&&ev.persisted){post('/api/rate/state',{dev:dev}).then(function(j){if(j&&(j.rated||!j.show))gone(false);}).catch(function(){});}
});
}catch(e){}})();


(function(){try{
var id='bkSysCss'; if(document.getElementById(id)) return;
var s=document.createElement('style'); s.id=id;
s.textContent='.syidx{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}'
+'.syx{border:1px solid #e3d7ba;background:#fffdf6;color:#4a4132;border-radius:999px;padding:7px 13px;font-size:13px;text-decoration:none;line-height:1}'
+'.syx:active{background:#f3ead4}'
+'.syd{margin-top:14px}'
+'.syd>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px;font-size:18px;font-weight:700}'
+'.syd>summary::-webkit-details-marker{display:none}'
+'.syd>summary:before{content:"›";display:inline-block;transform:rotate(90deg);transition:transform .15s;color:#b08d3f;font-size:20px;line-height:1}'
+'.syd[open]>summary:before{transform:rotate(-90deg)}'
+'.sylead{margin:8px 0 10px;color:#6d6353;font-size:14px}'
+'.syl li a.syc{display:block;width:max-content;max-width:100%;box-sizing:border-box;margin:6px 0 0;white-space:normal;overflow-wrap:anywhere;line-height:1.45;border:1px solid #e8dcc0;background:#fbf6e9;color:#8a6d2f;border-radius:8px;padding:2px 8px;font-size:11.5px;text-decoration:none;white-space:normal}'
+'.sytw{overflow-x:auto;margin:10px 0;-webkit-overflow-scrolling:touch}'
+'.sytab{width:100%;border-collapse:collapse;min-width:0;font-size:13px}'
+'.sytab th,.sytab td{border:1px solid #eae0c8;padding:8px 10px;text-align:right}'
+'.sytab th{background:#f7f0dd;font-weight:700}'
+'.sytab tr:nth-child(even) td{background:#fdfbf5}'
+'@media(max-width:520px){.sytab{min-width:0;font-size:12px}.syd>summary{font-size:16px}}';
(document.head||document.documentElement).appendChild(s);
}catch(e){}})();
