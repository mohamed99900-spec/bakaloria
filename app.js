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
  med: { name: 'طب', sub: 'الفيزياء أو الرياضيات', icon: '<path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z" fill="currentColor"/>', electives: ['فيزياء', 'رياضيات'] },
  eng: { name: 'هندسة', sub: 'البرمجة أو الكيمياء', icon: '<path d="M12 2l2 3 3.5-.5.5 3.5 3 2-2 3 1 3.5-3.5 1-1.5 3.5-3-2-3 2L7.5 20.5 4 19.5l1-3.5-2-3 3-2 .5-3.5L10 7z M12 9a3 3 0 100 6 3 3 0 000-6z" fill="currentColor" fill-rule="evenodd"/>', electives: ['برمجة', 'كيمياء'] },
  arts: { name: 'آداب', sub: 'علم النفس أو الفرنساوي', icon: '<path d="M4 4h7a3 3 0 013 3v13a3 3 0 00-3-3H4zM20 4h-3a3 3 0 00-3 3v13a3 3 0 013-3h3z" fill="currentColor"/>', electives: ['علم نفس', 'فرنساوي'] },
  biz: { name: 'أعمال', sub: 'المحاسبة أو إدارة الأعمال', icon: '<path d="M3 20h18v2H3zM5 11h3v8H5zM10.5 6h3v13h-3zM16 13h3v6h-3z" fill="currentColor"/>', electives: ['محاسبة', 'إدارة أعمال'] },
};
const COMMON = [{ id: 'arabic', name: 'اللغة العربية', sub: 'مادة مشتركة', on: true }, { id: 'english', name: 'English', sub: 'مادة مشتركة' }, { id: 'history', name: 'التاريخ', sub: 'مادة مشتركة' }];
const ELECTIVE_SUBJECT = { 'فيزياء': 'physics', 'كيمياء': 'chem', 'إدارة أعمال': 'biz', 'رياضيات': 'math', 'برمجة': 'prog', 'علم النفس': 'psych', 'محاسبة': 'acct', 'فرنساوي': 'fr' };
const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ar = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const en = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');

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
    ${opts.bare ? '' : `<footer class="foot">بكالوريا · للصف الثاني الثانوي</footer>`}
  </div>
  <div class="dr-scrim" id="ds"></div>
  <aside class="drawer" id="dr" aria-hidden="true">
    <div class="dr-h"><img class="drl" src="/icons/icon-96.png" alt="بكالوريا" width="38" height="38"><div><b>بكالوريا</b><span>الصف الثاني الثانوي</span></div></div>
    <nav>
      <a href="#/" class="${cur === '' ? 'on' : ''}">الشات${icon(ICONS.chat)}</a>
      <a href="#/subjects" class="${['subjects', 'subject', 'lesson'].includes(cur) ? 'on' : ''}">المواد والدروس${icon(ICONS.book)}</a>
      <a href="#/saved" class="${cur === 'saved' ? 'on' : ''}">المحفوظات${icon(ICONS.book)}</a>
      <a href="#/system" class="${cur === 'system' ? 'on' : ''}">نظام البكالوريا${icon(ICONS.info)}</a>
    </nav>
    <div class="dr-sep"></div>
    <div class="dr-ch" id="drCh"></div>
    <div class="dr-sep"></div>
    <button class="dr-row" id="th2">الوضع الليلي<i class="sw" id="sw"><b></b></i></button>
    <div class="dr-foot">سلسلة الدراسة: <b>${ar(streakN())}</b> ${streakN() === 1 ? "يوم" : "أيام"}<br>بكالوريا · للصف الثاني الثانوي</div>
  </aside>`;
  const th = $('#th');
  const paintTh = () => { const dark = document.documentElement.dataset.theme !== 'light';
    th.innerHTML = dark ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.6" fill="currentColor"/><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7"/></g></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M20 14.5A8.2 8.2 0 019.5 4 8.5 8.5 0 1020 14.5z" fill="currentColor"/></svg>'; };
  paintTh();
  th.onclick = () => { const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; localStorage.setItem('bk:theme', next); applyTheme(next); paintTh(); };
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

/* ---------------- screens ---------------- */
function viewTrack() {
  chrome(`<section class="hero">
    <div class="kicker"><span></span>منهج البكالوريا · الصف الثاني الثانوي<span></span></div>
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
function viewSubjects() {
  const subs = Object.values(S.cur.subjects).filter(s => hasContent(s.id));
  const ic = icon('<path d="M5 3h11a3 3 0 013 3v15H8a3 3 0 01-3-3zM8 7h8M8 11h8" stroke="currentColor" stroke-width="2" fill="none"/>');
  const n = s => s.books.reduce((a, b) => a + b.units.reduce((m, u) => m + u.lessons.filter(l => l.available).length, 0), 0);
  chrome(`<a class="back" href="#/">→ رجوع للشات</a>
  <section class="hero sm"><div class="kicker"><span></span>مكتبتك<span></span></div><h1>المواد <em>والدروس</em></h1>
  <p>اختيارية خالص — تقدر تسأل في الشات من غير ما تختار حاجة.</p></section>
  <div class="subs">${subs.map(s => `<a class="sub on" href="#/subject/${s.id}"><span class="state">${ar(n(s))} درس</span><span class="sub-ic">${ic}</span><b>${esc(s.title)}</b><small>${esc(s.sub || '')}</small><span class="arrow">←</span></a>`).join('')}</div>
  <p class="note">كل الدروس اللي مفتوحة هنا متجرّبة وشغالة.</p>`);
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
    <div class="unit-h"><span class="med">${ar(i + 1)}</span><div><h3>${u.title}${u.name ? ' · ' + u.name : ''}</h3><small>${ar(u.lessons.length)} ${u.lessons.length > 2 ? 'دروس' : 'درسان'}</small></div></div>
    <ul class="lessons">${u.lessons.map(l => l.available
      ? `<li><a class="ls on" href="#/lesson/${l.id}"><span class="ls-t">${esc(l.title)}</span>${l.kind ? `<span class="ls-k">${l.kind}</span>` : ''}<span class="ls-go">افتح ←</span></a></li>`
      : `<li><div class="ls"><span class="ls-t">${esc(l.title)}</span>${l.kind ? `<span class="ls-k">${l.kind}</span>` : ''}<span class="ls-go">قريبًا</span></div></li>`).join('')}</ul>
  </div>`).join('')}</div>
  <p class="note">التقسيم مأخوذ من فهارس الكتب الرسمية نفسها.</p>`);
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
    // a scanned PDF goes to the reader whole when it fits, otherwise page by page
    if (file.size <= 8 * 1024 * 1024) return { kind: 'pdf', file, pages: n };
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
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
    catch { if (attempt === 0) { await new Promise(s => setTimeout(s, 1500)); continue; } throw new Error('مفيش اتصال، جرّب تاني.'); }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    if (r.status === 503 && attempt === 0) { await new Promise(s => setTimeout(s, 2500)); continue; }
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
        const j = await api('/api/exam', { topic: q });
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
      if (l) {
        try { const blob = await buildLessonPdfText(l.id); t.innerHTML = bubble(pdfCardHtml(l.title, keepFile(blob, l.title + '.pdf'), blob.size)); }
        catch (e) { t.innerHTML = bubble(plain(e)); }
      } else if (lastQA) {
        await makeChatPdf(t, lastQA.q, lastQA.a);
      } else {
        t.innerHTML = bubble(`<h2>محتاج سؤال الأول</h2><p>اسألني أي سؤال، وبعد ما أجاوبك اضغط «حفظ PDF» تحت الإجابة وهعملك ملف مرتب بمقاس A4.</p>`);
      }
    } else {
      hist.push({ role: 'user', text: q });
      try {
        const body = { message: q, history: hist.slice(0, -1), extra }; if (l) body.lessonId = l.id;
        const j = await api('/api/chat', body);
        hist.push({ role: 'assistant', text: j.text }); lastQA = { q, a: j.text };
        conv.items.push({ r: 'a', t: j.text }); keep();
        streamInto(t, j.text, () => { t.innerHTML = bubble(md(j.text) + actRow(q, j.text)); });
      }
      catch (e) { t.innerHTML = bubble(plain(e)); }
    }
    busy = false; chat.scrollTop = chat.scrollHeight;
  };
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

/* ---------------- lesson ---------------- */
function viewLesson(id) {
  const f = findLesson(id); if (!f || !f.l.available) return (location.hash = '#/subject/' + S.subject);
  const { s, b, u, l } = f; bumpDay(); S.subject = s.id; localStorage.setItem('bk:subject', s.id); localStorage.setItem('bk:lesson', l.id); let page = 0; const hist = []; let busy = false; let extra = '';
  chrome(`<div class="lesson-h">
    <a class="back" href="#/subject/${s.id}/${b.id}">→ ${b.title}</a>
    <div class="kicker"><span></span>${u.title}${u.name ? ' · ' + u.name : ''}<span></span></div>
    <h1>${esc(l.title)}</h1>
    <div class="meta"><span>${ar(l.pages.length)} صفحات</span>${l.kind ? `<span>${l.kind}</span>` : ''}<span>${s.title}</span></div>
  </div>
  <div class="seg2"><button class="on" data-m="pages">صفحات الدرس</button><button data-m="chat">المساعد</button></div>
  <div class="lv">
    <section class="pane pp" id="pp">
      <div class="viewer"><img id="pi" alt="صفحة من الدرس"></div>
      <div class="viewer-bar"><div class="pager"><button id="pv" aria-label="السابق">→</button><span id="pn"></span><button id="nx" aria-label="التالي">←</button></div><div class="thumbs" id="thumbs"></div></div>
      <div class="upl"><button class="ghost" id="bUp">صوّر صفحة من كتابك أو ارفع ملف</button><span class="uphint" id="upInfo"></span></div>
      <div class="upth" id="upTh"></div>
    </section>
    <section class="pane cp" id="cp">
      <div class="acts"><button class="btn gold" id="bEx">${icon(ICONS.spark)}<span>اشرح</span></button><button class="btn gold-o" id="bQ">${icon(ICONS.list)}<span>أسئلة</span></button><button class="btn ghost" id="bXm">${icon(ICONS.timer)}<span>امتحان</span></button><button class="btn ghost" id="bDl">${icon(ICONS.dl)}<span>ملف</span></button></div>
      <div class="chat" id="chat"><div class="empty-hint">اسأل عن أي حاجة في الدرس،<br>أو ابدأ بـ<b>اشرح</b> عشان تاخد الشرح كامل.</div></div>
      <form class="compose" id="f"><textarea id="in" placeholder="اكتب سؤالك عن الدرس…" rows="1"></textarea><button class="send" aria-label="إرسال"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></form>
    </section>
  </div>`, { full: true });
  const img = $('#pi'), pn = $('#pn'), th = $('#thumbs'), chat = $('#chat');
  th.innerHTML = l.pages.map((p, i) => `<img src="${p}" data-i="${i}" loading="lazy" alt="">`).join('');
  const show = i => {
    page = Math.max(0, Math.min(l.pages.length - 1, i)); img.src = l.pages[page];
    pn.innerHTML = `${ar(page + 1)} من ${ar(l.pages.length)}`;
    $('#pv').disabled = page === 0; $('#nx').disabled = page === l.pages.length - 1;
    th.querySelectorAll('img').forEach((t, k) => t.classList.toggle('on', k === page));
    th.children[page]?.scrollIntoView({ inline: 'center', block: 'nearest' });
  };
  $('#nx').onclick = () => show(page + 1); $('#pv').onclick = () => show(page - 1);
  th.onclick = e => { if (e.target.dataset.i) show(+e.target.dataset.i); };
  img.onclick = () => { const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = `<img src="${img.src}">`; z.onclick = () => z.remove(); document.body.append(z); };

  mountUpload(() => extra, t => { extra = t; },
    n => { const q = n > 1 ? 'حل الأسئلة اللي في الملفات دي أو اشرحها واربطها بالدرس' : 'حل الأسئلة اللي في الصورة دي أو اشرحها واربطها بالدرس'; hist.push({ role: 'user', text: q }); run(q, '/api/chat', { message: q, history: hist.slice(0, -1), extra }, j => { hist.push({ role: 'assistant', text: j.text }); return md(j.text) + `<div class="mact">${pdfBtn(q, j.text)}${saveBtn(id, l.title, q, j.text)}</div>`; }); });

  const add = (cls, html) => { const h = chat.querySelector('.empty-hint'); if (h) h.remove(); const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; };
  const typing = () => add('a', '<span class="ava">ب</span><div class="body"><span class="typing"><i></i><i></i><i></i></span></div>');
  const bubble = html => `<span class="ava">ب</span><div class="body">${html}</div>`;
  async function run(label, path, body, render) {
    if (busy) return; busy = true; app.querySelectorAll('.btn').forEach(x => x.disabled = true);
    if (label) add('u', `<div class="body">${esc(label)}</div>`);
    const t = typing();
    try { t.innerHTML = bubble(render(await api(path, { lessonId: id, ...body }))); }
    catch (e) { t.innerHTML = bubble(plain(e)); }
    busy = false; app.querySelectorAll('.btn').forEach(x => x.disabled = false); chat.scrollTop = chat.scrollHeight;
  }
  let lastExport = 'lesson';
  const ask = q => { lastExport = /امتحان|امتحانات/.test(q) ? 'exam' : 'lesson'; hist.push({ role: 'user', text: q }); return run(q, '/api/chat', { message: q, history: hist.slice(0, -1), extra }, j => { hist.push({ role: 'assistant', text: j.text }); return md(j.text) + `<div class="mact">${pdfBtn(q, j.text)}${saveBtn(id, l.title, q, j.text)}</div>`; }); };
  $('#f').onsubmit = e => { e.preventDefault(); const q = $('#in').value.trim(); if (q.length < 2) return; $('#in').value = ''; ask(q); };
  $('#in').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#f').requestSubmit(); } };
  $('#bEx').onclick = () => run('اشرح الدرس', '/api/explain', { extra }, j => { cache(id, 'ex', j.text); return md(j.text); });
  $('#bQ').onclick = () => run('اعملي أسئلة من الدرس', '/api/questions', { extra }, j => { cache(id, 'q', j.questions); return quizHTML(j.questions); });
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

function quizHTML(qs) {
  return `<h2>أسئلة من الدرس</h2>` + qs.map((q, i) => q.type === 'mcq' && Array.isArray(q.choices)
    ? `<div class="q" data-a="${+q.answer}"><b>${ar(i + 1)}. ${esc(q.q)}</b><div class="opts">${q.choices.map(c => `<button class="opt">${esc(c)}</button>`).join('')}</div><div class="rev" hidden>الإجابة الصحيحة: ${esc(q.choices[+q.answer] ?? '')}${q.why ? ' — ' + esc(stripPages(q.why)) : ''}</div></div>`
    : `<div class="q"><b>${ar(i + 1)}. ${esc(q.q)}</b><div><button class="chip show" style="margin-top:10px">أظهر الإجابة</button><div class="rev" hidden>${esc(stripPages(q.answer))}</div></div></div>`).join('');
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
  try { qs = cached(id, 'q') || (await api('/api/questions', { lessonId: id })).questions; cache(id, 'q', qs); }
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
    <div class="cv-meta2">الصف الثاني الثانوي · بكالوريا</div>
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
  if (!ex) { ex = (await api('/api/explain', { lessonId: id })).text; cache(id, 'ex', ex); }
  if (!qs) { qs = (await api('/api/questions', { lessonId: id })).questions; cache(id, 'q', qs); }
}
// The file is the app's own summary of the lesson: cover, summary, questions, model answers.
async function renderDoc(html) {
  await ensurePdfTools();
  if (!window.html2canvas || !window.jspdf) throw new Error('حاول تاني بعد شوية.');
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;top:0;left:0;width:794px;direction:ltr;z-index:-1;background:#fff';
  const host = document.createElement('div'); host.className = 'doc pdfdoc'; host.setAttribute('dir', 'rtl');
  host.innerHTML = `<div class="pdfin">${html}</div>`;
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
    <div class="cv-meta">مساعد بكالوريا · الصف الثاني الثانوي</div>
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
  target.innerHTML = '<span class="ava">ب</span><div class="body"><span class="typing"><i></i><i></i><i></i></span></div>';
  try {
    const blob = await buildChatPdfText(q, a);
    const name = 'ملخص بكالوريا.pdf';
    target.innerHTML = `<span class="ava">ب</span><div class="body">${pdfCardHtml('ملخص من الشات', keepFile(blob, name), blob.size)}</div>`;
  } catch (e) { target.innerHTML = `<span class="ava">ب</span><div class="body">${plain(e)}</div>`; }
  const chat = document.getElementById('chat'); if (chat) chat.scrollTop = chat.scrollHeight;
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
  pdfText(pdf, st, 'مساعد بكالوريا · الصف الثاني الثانوي · البكالوريا المصرية', { size: 9.5, color: '#8C8D92', gap: 1.9 });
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
  await ensureLessonText(id);
  const { u, l } = f; const ex = cached(id, 'ex') || '', qs = cached(id, 'q') || [];
  const L = 'أبجد'.split('');
  await ensurePdfTools(); await pdfFontsReady();
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const st = pdfNew({});
  pdfBrand(pdf, st, 'بكالوريا', (kind === 'exam' ? 'امتحان' : 'ملخص') + ' · ' + arDate());
  pdfRule(pdf, st, [217, 183, 117]);
  st.y += 6;
  pdfText(pdf, st, l.title, { size: 21, bold: true, color: '#0E0F11', gap: 1.7 });
  st.y += 2;
  pdfText(pdf, st, `${f.s.title} · ${u.title}${u.name ? ' · ' + u.name : ''}`, { size: 9.5, color: '#8C8D92' });
  st.y += 14;
  if (kind === 'exam') { pdfHead(pdf, st, 'أسئلة الامتحان'); }
  else { pdfHead(pdf, st, 'ملخص الدرس'); pdfBlocks(pdf, st, ex); st.y += 10; pdfHead(pdf, st, 'أسئلة على الدرس'); }
  qs.forEach((q, i) => {
    pdfText(pdf, st, `${ar(i + 1)}. ${q.q}`, { size: 12.4, bold: true, color: '#0E0F11' });
    if (q.choices) q.choices.forEach((c, k) => pdfText(pdf, st, `${L[k]}) ${c}`, { size: 11.6, color: '#3A3B3F', gap: 1.8 }));
    else pdfText(pdf, st, '…………………………………………', { size: 11.6, color: '#C9C5BB' });
    st.y += 6;
  });
  st.y += 8; pdfHead(pdf, st, 'نموذج الإجابة');
  qs.forEach((q, i) => {
    const ans = q.choices ? `${L[+q.answer]}) ${q.choices[+q.answer] || ''}` : stripPages(q.answer || '');
    pdfText(pdf, st, `${ar(i + 1)}. ${ans}`, { size: 12, color: '#232428' });
  });
  pdfFooter(pdf, 'بكالوريا', (kind === 'exam' ? 'امتحان' : 'ملخص') + ' من إعداد التطبيق');
  return pdf.output('blob');
}

/* ---------------- print ---------------- */
async function viewPrint(id) {
  const f = findLesson(id); if (!f) return (location.hash = '#/');
  const { b, u, l } = f;
  app.innerHTML = `<div class="printbar"><button class="btn gold" id="pb" disabled>جاري تجهيز الدرس…</button><a class="btn ghost" href="#/lesson/${id}">رجوع للدرس</a></div><div class="doc" id="doc"><p>جاري تجهيز ملف الدرس…</p></div>`;
  let ex = cached(id, 'ex'), qs = cached(id, 'q');
  try {
    if (!ex) { ex = (await api('/api/explain', { lessonId: id })).text; cache(id, 'ex', ex); }
    if (!qs) { qs = (await api('/api/questions', { lessonId: id })).questions; cache(id, 'q', qs); }
  } catch (e) { $('#doc').innerHTML = `<p>${plain(e)}</p>`; return; }
  $('#doc').innerHTML = docHTML(id, 'lesson');
  const pb = $('#pb'); pb.disabled = false; pb.textContent = 'طباعة / حفظ كـ PDF'; pb.onclick = () => print();
  document.body.dataset.ready = '1';
}

/* ---------------- المحفوظات ---------------- */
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
  if (!SYS) { try { SYS = await (await fetch('./data/system.json')).json(); } catch { SYS = { sections: [] }; } }
  const secs = (SYS.sections || []).map(s => `<div class="sec sy"><h2>${esc(s.title)}</h2><ul class="syl">${s.items.map(i => `<li>${esc(i.t)}</li>`).join('')}</ul></div>`).join('');
  const srcs = [...new Set((SYS.sections || []).flatMap(s => s.items.map(i => i.s && i.s.url)).filter(Boolean))];
  chrome(`<section class="hero sm"><div class="kicker"><span></span>دليل الطالب<span></span></div><h1>نظام البكالوريا</h1>
  <p>قواعد شهادة البكالوريا المصرية للسنة الدراسية ٢٠٢٦/٢٠٢٧، من مصادر رسمية. القواعد بتتغير من سنة لسنة، فاسأل مدرستك لو انت في سنة تانية.</p></section>
  <div class="sec sy"><h2>اسأل عن النظام</h2>
    <form class="sysf" id="sf"><textarea id="sin" rows="2" placeholder="مثال: كام فرصة امتحان في الصف التاني؟ ولا إيه مواد مسار الهندسة؟"></textarea><button class="btn gold" id="sgo" type="submit">اسأل</button></form>
    <div id="sans"></div>
  </div>
  ${secs}
  <div class="sec sy"><h2>المصادر</h2><ul class="syl syr">${srcs.map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\//, '').slice(0, 72))}</a></li>`).join('')}</ul>
  <p class="syn">آخر تحديث: ${esc(SYS.updated || '')}</p></div>`);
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
    if (!S.cur) S.cur = await (await fetch('./data/curriculum.json')).json();
    return viewExamLink(path.slice(3).replace(/[^a-z0-9]/g, ''));
  }
  if (!S.cur) S.cur = await (await fetch('./data/curriculum.json')).json();
  const h = location.hash.replace(/^#/, '') || '/'; const p = h.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (!p.length) return viewChat(opening ? 'new' : undefined);
  if (p[0] === 'chat') return viewChat(p[1] || 'new');
  if (p[0] === 'saved') return viewSaved();
  if (p[0] === 'system') return viewSystem();
  if (p[0] === 'tracks') return viewTrack();
  if (p[0] === 'elective') return viewElective();
  if (p[0] === 'subjects') return viewSubjects();
  if (p[0] === 'subject') return viewSubject(p[1] || S.subject, p[2]);
  if (p[0] === 'lesson') return viewLesson(p[1]);
  if (p[0] === 'exam') return viewExam(p[1]);
  if (p[0] === 'print') return viewPrint(p[1]);
  location.hash = '#/';
}
addEventListener('hashchange', route); route();
