/* alliance.install CRM — фронтенд без збірки. Дані, вхід і права: Supabase (див. schema.sql). */

const SUPABASE_URL = 'https://tcfovndjpkmjclrcfraw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Y-24uBLSAIRAZi0TkROOog_I9-Lkqc8'; // публічний ключ, доступ обмежує RLS
const SUPABASE_JS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm',
  'https://esm.sh/@supabase/supabase-js@2.121.0',
];

/* ------------------------------------------------------------------ */
/*  Довідники                                                          */
/* ------------------------------------------------------------------ */
const STATUSES = [
  {k:'idea',     n:'Ідеї',         c:'#9AA0B8', d:'Створені, ще не заплановані й не призначені'},
  {k:'planned',  n:'Заплановано',  c:'#7C5CE0', d:'Погоджено дату та відповідальних, триває підготовка'},
  {k:'ready',    n:'До виконання', c:'#2B59E8', d:'Матеріали, інструмент і доступ до об’єкта готові'},
  {k:'progress', n:'У роботі',     c:'#E59A0B', d:'Команда виконує роботи'},
  {k:'review',   n:'Перевірка',    c:'#0EA5B7', d:'Контроль якості та погодження керівником'},
  {k:'done',     n:'Готово',       c:'#139E68', d:'Завершено та підтверджено'},
];
const CATS = [
  {k:'install', n:'Монтаж',               c:'#2B59E8'},
  {k:'survey',  n:'Обстеження / Замір',   c:'#0E9F9A'},
  {k:'purchase',n:'Закупівля',            c:'#C77E00'},
  {k:'service', n:'Обслуговування / Сервіс', c:'#139E68'},
  {k:'comm',    n:'Комунікація',          c:'#7C5CE0'},
  {k:'prep',    n:'Підготовка',           c:'#5B6785'},
  {k:'vent',    n:'Вентиляція',           c:'#0784B5'},
  {k:'design',  n:'Проєктування',         c:'#4F46E5'},
  {k:'logistic',n:'Логістика',            c:'#E2632B'},
  {k:'other',   n:'Інше',                 c:'#8A90A6'},
];
const PRIOS = [
  {k:'urgent', n:'Терміновий', c:'#DE3B50', w:4},
  {k:'high',   n:'Високий',    c:'#E2632B', w:3},
  {k:'medium', n:'Середній',   c:'#2B59E8', w:2},
  {k:'low',    n:'Низький',    c:'#9AA0B8', w:1},
];
const ROLES = [{k:'admin', n:'Адміністратор'}, {k:'foreman', n:'Виконроб'}, {k:'installer', n:'Монтажник'}];
const COLORS = ['#2B59E8','#7C5CE0','#0E9F9A','#E2632B','#139E68','#0784B5','#4F46E5','#C77E00','#0EA5B7','#D4457A','#5B6785','#B4791F'];
const byKey = list => Object.fromEntries(list.map(x=>[x.k,x]));
const ST = byKey(STATUSES), CT = byKey(CATS), PR = byKey(PRIOS), RL = byKey(ROLES);
const CAPACITY = 5;

/* ------------------------------------------------------------------ */
/*  Дати                                                               */
/* ------------------------------------------------------------------ */
let T0, TODAY;
const pad = n => String(n).padStart(2,'0');
const iso = d => d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
function syncToday(){ T0 = new Date(); T0.setHours(0,0,0,0); TODAY = iso(T0); }
syncToday();
const D = n => { const x = new Date(T0); x.setDate(x.getDate()+n); return iso(x); };
const pd = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y,m-1,d); };
const dd = s => Math.round((pd(s) - T0) / 864e5);
const MS = ['січ','лют','бер','квіт','трав','черв','лип','серп','вер','жовт','лист','груд'];
const MG = ['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
const fmtD = s => { const d = pd(s); return d.getDate()+' '+MS[d.getMonth()]; };
const fmtDL = s => { const d = pd(s); return d.getDate()+' '+MG[d.getMonth()]+(d.getFullYear()!==T0.getFullYear()?' '+d.getFullYear():''); };
function dueLabel(s){ const n = dd(s); if(n===0) return 'Сьогодні'; if(n===1) return 'Завтра'; if(n===-1) return 'Вчора'; return fmtD(s); }
function fmtTs(ts){ const x = new Date(ts); if(isNaN(x)) return ''; const d = iso(x), n = dd(d); return (n===0?'сьогодні':n===-1?'вчора':fmtD(d))+', '+pad(x.getHours())+':'+pad(x.getMinutes()); }
function plural(n, a, b, c){ const m10 = n%10, m100 = n%100; if(m10===1 && m100!==11) return a; if(m10>=2 && m10<=4 && (m100<10||m100>=20)) return b; return c; }

/* ------------------------------------------------------------------ */
/*  Стан                                                               */
/* ------------------------------------------------------------------ */
const UI_KEY = 'alliance-crm-ui';
let sb = null;
let DB = {sites:[], tasks:[]};
let USERS = [], UM = {};
const noFilters = () => ({users:[], sites:[], zones:[], cats:[], prios:[], date:'all', blocked:false});
const S = {
  view:'board', me:null, q:'', f:noFilters(),
  open:null, openSite:null, quick:null, stale:false,
  ctype:'comment', drag:null, dropAt:0, closed:{done:true},
};
try { S.view = JSON.parse(localStorage.getItem(UI_KEY)).view; } catch(e){}
function saveUi(){ try{ localStorage.setItem(UI_KEY, JSON.stringify({view:S.view})); }catch(e){} }

const $ = s => document.querySelector(s);
const uid = () => crypto.randomUUID();
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ic = (n, cls='') => `<svg class="i ${cls}"><use href="#i-${n}"/></svg>`;
const task = id => DB.tasks.find(t=>t.id===id);
const site = id => DB.sites.find(s=>s.id===id);
const firstName = u => u.n.split(/\s+/)[0];
const shortName = u => { const p = u.n.split(/\s+/); return p[0]+(p[1]?' '+p[1][0]+'.':''); };
const ini = u => u.n.split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase();
const av = (id, cls='') => { const u = UM[id]; if(!u) return ''; return `<span class="av ${cls}" style="background:${esc(u.c)}" title="${esc(u.n)} — ${esc(u.r)}">${esc(ini(u))}</span>`; };
const people = t => [...new Set([t.owner, ...t.team])].filter(id=>UM[id]);
const isOver = t => t.due && t.status!=='done' && dd(t.due) < 0;
const ckDone = t => t.checklist.filter(c=>c.d).length;
const prioW = t => (PR[t.prio]||PR.medium).w;

/* зони: один рівень усередині об'єкта; задача посилається на зону через zone_id.
   Якщо зону видалено або поділ вимкнено, задача просто лишається загальною по об'єкту */
const zonesOf = s => s && s.zonesOn ? s.zones : [];
const zoneOf = t => t.zone_id ? zonesOf(site(t.site)).find(z=>z.id===t.zone_id) : undefined;
const zoneTeam = z => z.team.filter(id=>UM[id]);

/* права: ті самі правила, що й у schema.sql; база перевіряє їх незалежно від інтерфейсу */
const myRole = () => UM[S.me] ? UM[S.me].role : 'installer';
const isAdmin = () => myRole()==='admin';
const canManage = () => myRole()==='admin' || myRole()==='foreman';
const canWork = t => canManage() || t.owner===S.me || t.team.includes(S.me);

/* ------------------------------------------------------------------ */
/*  База: рядки таблиць ↔ об'єкти інтерфейсу                           */
/* ------------------------------------------------------------------ */
const SITE_COL = {n:'name', adr:'address', client:'client', contact:'contact', phone:'phone', notes:'notes', zonesOn:'zones_enabled', zones:'zones'};
const TASK_DOC = {title:'', desc:'', tech:'', instr:'', siteNotes:'', cat:'other', prio:'medium', start:'', due:'', blocked:null, zone_id:''};
const FROM = {
  tasks: r => Object.assign({}, TASK_DOC, r.doc, {
    id:r.id, status:r.status, owner:r.owner||'', team:r.team||[], site:r.site_id||'', position:r.position, rev:r.rev,
    created:iso(new Date(r.created_at)), checklist:r.doc.checklist||[], comments:r.doc.comments||[],
  }),
  sites: r => Object.assign({id:r.id, rev:r.rev, created:r.created_at}, Object.fromEntries(Object.entries(SITE_COL).map(([k,c])=>[k, r[c]||''])), {
    zonesOn:!!r.zones_enabled, zones:(Array.isArray(r.zones)?r.zones:[]).map(z=>({id:String(z.id), name:String(z.name||''), team:Array.isArray(z.team)?z.team:[]})),
  }),
};
const taskNo = t => +t.id.slice(3);
function sortDb(){
  DB.tasks.sort((a,b)=>a.position-b.position || taskNo(b)-taskNo(a));
  DB.sites.sort((a,b)=>a.created.localeCompare(b.created));
}
function setUsers(rows){
  USERS = rows.map(r=>({id:r.user_id, n:r.name.trim(), email:r.email, c:r.color, role:r.app_role, r:(RL[r.app_role]||RL.installer).n})).sort((a,b)=>a.n.localeCompare(b.n,'uk'));
  UM = Object.fromEntries(USERS.map(u=>[u.id,u]));
}

/* черга записів на кожен рядок: запити йдуть по одному, а відповіді й
   чужі зміни застосовуються лише тоді, коли власних незавершених немає */
const PEND = {};   // 'tasks:AI-101' → {n, chain, row, fail}
const TEXT = {};   // текст, що ще набирається: 'tasks:AI-101' → {patch, timer}
const gone = new Set();
const keyOf = (tb,id) => tb+':'+id;
const isNet = e => !e.code && /fetch|network|load failed/i.test(e.message||'');

function applyRow(tb, r, force){
  const k = keyOf(tb, r.id), list = DB[tb], cur = list.find(x=>x.id===r.id);
  if(gone.has(k) || (PEND[k] && PEND[k].n)) return;
  if(cur && cur.rev>r.rev && !force) return;
  const next = Object.assign(FROM[tb](r), TEXT[k] && TEXT[k].patch);
  if(cur){ for(const f in cur) if(f!=='at' && !(f in next)) delete cur[f]; Object.assign(cur, next); }
  else { next.at = performance.now(); list.push(next); }
  sortDb();
}
function dropRow(tb, id){ gone.add(keyOf(tb,id)); DB[tb] = DB[tb].filter(x=>x.id!==id); }

function send(tb, id, call, onFail){
  const k = keyOf(tb,id), p = PEND[k] || (PEND[k] = {n:0, chain:Promise.resolve()});
  p.n++;
  p.chain = p.chain.then(call).then(({data, error})=>{
    if(error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if(!row) throw {code:'42501', message:''};
    p.row = row;
  }).catch(e=>{ if(!(onFail && onFail(e))){ p.fail = true; toast(esc(errText(e)), 'warn'); } }).then(async ()=>{
    if(--p.n) return;
    const {row, fail} = p; delete PEND[k];
    if(fail) await refetch(tb, [id], true); // відкотити показане до того, що справді в базі
    else if(row) applyRow(tb, row);
    renderRemote();
  });
  return p.chain;
}
const patchTask = (t, p) => { flushText(); return send('tasks', t.id, ()=>sb.rpc('patch_task', {p_id:t.id, p})); };

/* текстові поля: зберігаються через мить після набору або при виході з поля */
function queueText(tb, id, patch){
  const k = keyOf(tb,id), x = TEXT[k] || (TEXT[k] = {tb, id, patch:{}});
  Object.assign(x.patch, patch);
  clearTimeout(x.timer); x.timer = setTimeout(()=>flushOne(k), 700);
}
function flushOne(k){
  const x = TEXT[k]; if(!x) return;
  clearTimeout(x.timer); delete TEXT[k];
  const {tb, id, patch} = x;
  const call = tb==='tasks'
    ? () => sb.rpc('patch_task', {p_id:id, p:patch})
    : () => sb.from('sites').update(Object.fromEntries(Object.entries(patch).map(([f,v])=>[SITE_COL[f], v]))).eq('id', id).select();
  send(tb, id, call, e=>{
    if(!isNet(e)) return false;
    // немає зв'язку: текст не губимо, пробуємо ще раз
    const later = TEXT[k] ? TEXT[k].patch : {};
    queueText(tb, id, Object.assign({}, patch, later));
    clearTimeout(TEXT[k].timer); TEXT[k].timer = setTimeout(()=>flushOne(k), 5000);
    toastOnce('Немає зв’язку. Зміни збережуться, щойно він з’явиться.');
    return true;
  });
}
const patchSite = (s, p) => { Object.assign(s, p); queueText('sites', s.id, p); flushOne(keyOf('sites', s.id)); };
function flushText(){ Object.keys(TEXT).forEach(flushOne); }

function errText(e){
  const m = (e && e.message) || '';
  if(isNet(e)) return 'Немає зв’язку з базою. Зміну не збережено.';
  if(e.code==='PGRST205' || e.code==='PGRST202' || e.code==='42P01' || e.code==='PGRST204') return 'Базу треба оновити: запустіть schema.sql у Supabase → SQL Editor.';
  if(e.code==='23503') return 'На цьому об’єкті є задачі, тому видалити його не можна.';
  if(/[а-яіїєґ]/i.test(m)) return m; // повідомлення зі schema.sql
  if(e.code==='42501') return 'Недостатньо прав для цієї дії.';
  return 'Не вдалося зберегти: '+(m||'невідома помилка');
}

async function fetchAll(tb, order){
  const out = [];
  for(;;){ // API віддає щонайбільше 1000 рядків за раз
    const {data, error} = await sb.from(tb).select('*').order(order).range(out.length, out.length+499);
    if(error) throw error;
    out.push(...data); if(data.length<500) return out;
  }
}
async function refetch(tb, ids, force){
  const {data, error} = await sb.from(tb).select('*').in('id', ids);
  if(error) return;
  data.forEach(r=>applyRow(tb, r, force));
  ids.forEach(id=>{ if(!data.some(r=>r.id===id) && !(PEND[keyOf(tb,id)]||{}).n) dropRow(tb, id); });
}
async function loadUsers(){ setUsers(await fetchAll('profiles', 'user_id')); }
let loadedAt = 0;
async function loadAll(){
  const t0 = performance.now();
  const [users, sites, tasks] = await Promise.all([fetchAll('profiles','user_id'), fetchAll('sites','id'), fetchAll('tasks','id')]);
  setUsers(users);
  for(const [tb, rows] of [['sites',sites],['tasks',tasks]]){
    const ids = new Set(rows.map(r=>r.id));
    DB[tb] = DB[tb].filter(x=>ids.has(x.id) || x.at>t0 || (PEND[keyOf(tb,x.id)]||{}).n);
    rows.forEach(r=>applyRow(tb, r));
  }
  loadedAt = Date.now();
}

/* зміни колег у реальному часі; якщо канал недоступний — оновлення щохвилини */
let channel = null, live = false, dirty = {}, dirtyT = 0;
function subscribe(){
  channel = sb.channel('crm').on('postgres_changes', {event:'*', schema:'public'}, m=>{
    if(m.table!=='profiles' && m.eventType==='DELETE'){ if(DB[m.table]){ dropRow(m.table, m.old.id); renderRemote(); } return; }
    (dirty[m.table] = dirty[m.table] || new Set()).add(m.table==='profiles' ? '*' : m.new.id);
    clearTimeout(dirtyT); dirtyT = setTimeout(pullDirty, 150);
  }).on('system', {}, m=>{
    if(m.extension==='postgres_changes' && m.status==='ok') resync(); // що змінилося, поки канал під'єднувався
  }).subscribe(st=>{ live = st==='SUBSCRIBED'; });
}
async function pullDirty(){
  const d = dirty; dirty = {};
  try {
    await Promise.all(Object.entries(d).map(([tb, ids])=> tb==='profiles' ? loadUsers() : DB[tb] && refetch(tb, [...ids])));
  } catch(e){ return; }
  renderRemote();
}
async function resync(){ if(!S.me) return; try { await loadAll(); renderRemote(); } catch(e){} }
setInterval(()=>{ if(S.me && !live && !document.hidden) resync(); }, 60000);
document.addEventListener('visibilitychange', ()=>{
  if(document.hidden) flushText();
  else if(S.me && (!live || Date.now()-loadedAt>300000)) resync();
});
window.addEventListener('online', ()=>{ flushText(); resync(); });
window.addEventListener('beforeunload', e=>{ if(Object.keys(TEXT).length || Object.keys(PEND).length){ flushText(); e.preventDefault(); } });

/* ------------------------------------------------------------------ */
/*  Вхід і реєстрація                                                  */
/* ------------------------------------------------------------------ */
const brandHtml = `<div class="brand">
    <img class="brand-mark" src="logo.png" alt="">
    <div class="brand-tx">
      <span class="brand-word">alliance<span class="d">.</span>install</span>
      <span class="brand-sub"><span class="brand-crm"><span class="gt">CRM</span></span><span class="brand-tm">™</span></span>
    </div>
  </div>`;
let authMode = 'in';
function showAuth(){
  const up = authMode==='up';
  document.body.classList.add('signed-out');
  $('#auth').innerHTML = `<form class="auth-card" id="authForm" novalidate>${brandHtml}
    <h1>${up?'Реєстрація':'Вхід'}</h1>
    <p>${up?'Після реєстрації адміністратор призначить вам роль.':'Робочі задачі, об’єкти й команда.'}</p>
    ${up?`<div class="fld"><label for="auName">Ім’я та прізвище</label><input class="box-inp" id="auName" autocomplete="name" maxlength="80"></div>`:''}
    <div class="fld"><label for="auEmail">Email</label><input class="box-inp" id="auEmail" type="email" autocomplete="email" inputmode="email"></div>
    <div class="fld"><label for="auPass">Пароль</label><input class="box-inp" id="auPass" type="password" autocomplete="${up?'new-password':'current-password'}"></div>
    <div class="err" id="auErr" role="alert"></div>
    <button class="btn btn-p" type="submit" id="auBtn">${up?'Зареєструватися':'Увійти'}</button>
    <div class="auth-alt">${up?'Вже маєте акаунт?':'Ще немає акаунта?'} <button type="button" data-act="authMode">${up?'Увійти':'Зареєструватися'}</button></div>
  </form>`;
}
function showMessage(title, text, btn, act){
  document.body.classList.add('signed-out');
  $('#auth').innerHTML = `<div class="auth-card">${brandHtml}<h1>${esc(title)}</h1><p>${esc(text)}</p>${btn?`<button class="btn btn-p" data-act="${act}">${esc(btn)}</button>`:''}${S.me&&act!=='logout'?`<div class="auth-alt"><button data-act="logout">Вийти</button></div>`:''}</div>`;
}
function authErr(e){
  const m = e.message||'';
  if(e.code==='invalid_credentials' || /invalid login/i.test(m)) return 'Неправильний email або пароль.';
  if(e.code==='email_not_confirmed') return 'Email ще не підтверджено. Перейдіть за посиланням у листі.';
  if(e.code==='user_already_exists' || /already registered/i.test(m)) return 'Користувач із таким email вже зареєстрований. Увійдіть.';
  if(e.code==='weak_password') return 'Пароль занадто простий: щонайменше 6 символів.';
  if(e.code==='signup_disabled') return 'Реєстрацію вимкнено. Зверніться до адміністратора.';
  if(e.code==='email_address_invalid' || e.code==='validation_failed') return 'Перевірте email.';
  if(/rate limit/i.test(m) || e.status===429) return 'Забагато спроб. Зачекайте кілька хвилин.';
  if(isNet(e)) return 'Немає зв’язку із сервером. Перевірте інтернет.';
  return m || 'Не вдалося виконати дію.';
}
document.addEventListener('submit', async e=>{
  if(e.target.id!=='authForm') return;
  e.preventDefault();
  const up = authMode==='up', email = $('#auEmail').value.trim(), password = $('#auPass').value, name = up ? $('#auName').value.trim() : '';
  const fail = m => { if($('#auErr')){ $('#auErr').textContent = m; $('#auBtn').disabled = false; } };
  if(up && !name) return fail('Вкажіть ім’я та прізвище.');
  if(!/^\S+@\S+\.\S+$/.test(email)) return fail('Вкажіть правильний email.');
  if(!password) return fail('Вкажіть пароль.');
  if(up && password.length<6) return fail('Пароль має містити щонайменше 6 символів.');
  $('#auErr').textContent = ''; $('#auBtn').disabled = true;
  const {data, error} = up
    ? await sb.auth.signUp({email, password, options:{data:{name}, emailRedirectTo:location.origin+location.pathname}})
    : await sb.auth.signInWithPassword({email, password});
  if(error) return fail(authErr(error));
  if(up && !data.session){
    if(data.user && data.user.identities && !data.user.identities.length) return fail('Користувач із таким email вже зареєстрований. Увійдіть.');
    authMode = 'in';
    showMessage('Підтвердіть email', `Ми надіслали лист на ${email}. Перейдіть за посиланням у ньому, а потім увійдіть.`, 'До входу', 'toLogin');
  }
  // далі працює onAuthStateChange → onSession
});

let sessionUser; // undefined — ще не перевіряли
async function onSession(session){
  const id = session ? session.user.id : null;
  if(id===sessionUser) return; // оновлення токена
  sessionUser = id;
  if(channel){ sb.removeChannel(channel); channel = null; live = false; }
  DB = {sites:[], tasks:[]}; setUsers([]); gone.clear();
  Object.values(TEXT).forEach(x=>clearTimeout(x.timer));
  [TEXT, PEND].forEach(o=>Object.keys(o).forEach(k=>delete o[k]));
  Object.assign(S, {me:id, q:'', f:noFilters(), quick:null}); $('#q').value = '';
  DR = null; CONF = null; renderCreate(); closePop(); closeSheet(); closeDrawer();
  if(!id) return showAuth();
  await start();
}
async function start(){
  const id = S.me;
  document.body.classList.add('signed-out');
  $('#auth').innerHTML = '<div class="auth-load">Завантаження…</div>';
  try { await loadAll(); }
  catch(e){ if(S.me===id) showMessage('Не вдалося завантажити дані', isNet(e)?'Немає зв’язку з базою. Перевірте інтернет і спробуйте ще раз.':errText(e), 'Спробувати ще раз', 'retry'); return; }
  if(S.me!==id) return;
  if(!UM[id]) return showMessage('Профіль не знайдено', 'Для цього акаунта немає профілю в команді. Зверніться до адміністратора.', 'Вийти', 'logout');
  document.body.classList.remove('signed-out');
  subscribe(); renderAll();
}
async function logout(){
  flushText(); await Promise.all(Object.values(PEND).map(p=>p.chain));
  await sb.auth.signOut({scope:'local'});
}

/* ------------------------------------------------------------------ */
/*  Дрібні елементи                                                    */
/* ------------------------------------------------------------------ */
function catTag(k){ const c = CT[k]||CT.other; return `<span class="tag" style="background:${c.c}14;color:${c.c}"><span class="dot" style="background:${c.c}"></span>${esc(c.n)}</span>`; }
function prioIc(k, withText){
  const p = PR[k]||PR.medium; let svg;
  if(k==='urgent') svg = `<svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3.5" fill="${p.c}"/><path d="M7 3.5v4.2M7 10.2v.1" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  else { const on = p.w; svg = `<svg width="14" height="14" viewBox="0 0 14 14">${[0,1,2].map(i=>`<rect x="${1+i*4.5}" y="${9-i*3.5}" width="3" height="${4+i*3.5}" rx="1" fill="${i<on?p.c:'#D6DBE7'}"/>`).join('')}</svg>`; }
  return `<span class="prio" title="Пріоритет: ${p.n}">${svg}${withText?`<span style="margin-left:6px">${p.n}</span>`:''}</span>`;
}
function sIcon(k){ const s = ST[k]; const cls = k==='done'?'full':k==='idea'?'dash':(k==='progress'||k==='review')?'half':''; return `<span class="sicon ${cls}" style="--c:${s.c}"></span>`; }
function stPill(k){ const s = ST[k]; return `<span class="pill" style="background:${s.c}16;color:${s.c==='#9AA0B8'?'#6B7290':s.c}">${sIcon(k)}${s.n}</span>`; }
function dueChip(t){
  if(!t.due) return '';
  if(t.status==='done') return `<span class="due done">${ic('check','xs')}${fmtD(t.due)}</span>`;
  const n = dd(t.due);
  if(n<0) return `<span class="due over" title="Завершення: ${fmtDL(t.due)}">${ic('alert','xs')}Прострочено · ${-n} дн</span>`;
  return `<span class="due ${n===0?'today':''}" title="Завершення: ${fmtDL(t.due)}">${ic('cal','xs')}${dueLabel(t.due)}</span>`;
}
function avStack(ids, max=3){
  if(!ids.length) return `<span class="av none" title="Не призначено">${ic('user','xs')}</span>`;
  return ids.slice(0,max).map(i=>av(i)).join('') + (ids.length>max?`<span class="av more">+${ids.length-max}</span>`:'');
}

/* ------------------------------------------------------------------ */
/*  Фільтри                                                            */
/* ------------------------------------------------------------------ */
function passDate(t, f=S.f.date){
  if(f==='all') return true;
  if(f==='none') return !t.due;
  if(!t.due) return false;
  const n = dd(t.due);
  if(f==='overdue') return isOver(t);
  if(f==='today') return n===0;
  if(f==='week') return n>=0 && n<=7;
  if(f==='month') { const d = pd(t.due); return d.getMonth()===T0.getMonth() && d.getFullYear()===T0.getFullYear(); }
  return true;
}
function filtered(list = DB.tasks){
  const q = S.q.trim().toLowerCase(), f = S.f;
  return list.filter(t=>{
    if(f.users.length && !people(t).some(u=>f.users.includes(u)) && !(f.users.includes('none') && !people(t).length)) return false;
    if(f.sites.length && !f.sites.includes(t.site||'none')) return false;
    if(f.zones.length && !f.zones.includes((zoneOf(t)||{id:'none'}).id)) return false;
    if(f.cats.length && !f.cats.includes(t.cat)) return false;
    if(f.prios.length && !f.prios.includes(t.prio)) return false;
    if(f.blocked && !t.blocked) return false;
    if(!passDate(t)) return false;
    if(q){ const s = site(t.site); const hay = (t.id+' '+t.title+' '+t.desc+' '+(s?s.n+' '+s.adr+' '+s.client:'')+' '+(zoneOf(t)||{name:''}).name+' '+people(t).map(u=>UM[u].n).join(' ')).toLowerCase(); if(!q.split(/\s+/).every(w=>hay.includes(w))) return false; }
    return true;
  });
}
const nFilters = () => { const f = S.f; return f.users.length+f.sites.length+f.zones.length+f.cats.length+f.prios.length+(f.date!=='all'?1:0)+(f.blocked?1:0); };
const anyFilter = () => nFilters()>0 || !!S.q;

/* [id, назва об'єкта, назва зони]; якщо вибрано об'єкти — лише їхні зони та вже вибрані */
const zoneOpts = () => DB.sites.flatMap(s=>zonesOf(s).filter(z=>!S.f.sites.length || S.f.sites.includes(s.id) || S.f.zones.includes(z.id)).map(z=>[z.id, s.n, z.name]));
function pruneZones(){ const ids = new Set(DB.sites.flatMap(s=>zonesOf(s).map(z=>z.id))); S.f.zones = S.f.zones.filter(id=>id==='none' ? ids.size : ids.has(id)); }

/* ------------------------------------------------------------------ */
/*  Рендер: сайдбар, вкладки, фільтри                                  */
/* ------------------------------------------------------------------ */
function renderSide(){
  const me = UM[S.me];
  $('#topMe').innerHTML = av(S.me,'md');
  $('#side').innerHTML = `
  ${brandHtml}
  <div class="ws">${ic('wrench','sm')}<span>Простір: <b>Монтаж і сервіс</b></span></div>
  <div class="spacer"></div>
  <div class="me" data-act="meMenu" title="Профіль і вихід">${av(me.id,'md')}<div style="min-width:0"><div class="nm">${esc(me.n)}</div><div class="rl">${esc(me.r)}</div></div><span class="spacer"></span>${ic('down','sm')}</div>`;
}
const load = id => DB.tasks.filter(t=>['planned','ready','progress','review'].includes(t.status) && people(t).includes(id)).length;

const VIEWS = [{k:'board',n:'Дошка',i:'board'},{k:'mine',n:'Мої задачі',i:'user'},{k:'sites',n:'Об’єкти',i:'bld'},{k:'team',n:'Команда',i:'users'}];
if(!VIEWS.some(v=>v.k===S.view)) S.view = 'board';
function renderViews(){ $('#views').innerHTML = VIEWS.map(v=>`<button class="${S.view===v.k?'on':''}" data-act="view" data-v="${v.k}">${ic(v.i,'sm')}<span>${v.n}</span></button>`).join(''); }
function renderBotNav(){ $('#botnav').innerHTML = VIEWS.map(v=>`<button class="${S.view===v.k?'on':''}" data-act="view" data-v="${v.k}">${ic(v.i)}<span>${v.n}</span></button>`).join(''); }

const DATE_OPTS = [['all','Будь-яка дата'],['overdue','Прострочені'],['today','Сьогодні'],['week','Найближчі 7 днів'],['month','Цей місяць'],['none','Без дедлайну']];
function renderFbar(){
  const f = S.f;
  const chip = (k, label, icn) => { const n = f[k].length; return `<button class="chip ${n?'on':''}" data-act="fpop" data-k="${k}">${ic(icn,'sm')}${label}${n?` <span class="c">${n}</span>`:''}${ic('down','xs')}</button>`; };
  const shown = filtered().length, nActive = nFilters();
  $('#fbar').innerHTML = `
    <div class="fbar-desktop">
    ${chip('users','Співробітник','user')}
    ${chip('sites','Об’єкт','pin')}
    ${zoneOpts().length||S.f.zones.length?chip('zones','Зона','grid'):''}
    ${chip('cats','Категорія','list')}
    ${chip('prios','Пріоритет','flag')}
    <button class="chip ${f.date!=='all'?'on':''}" data-act="fpop" data-k="date">${ic('cal','sm')}${f.date==='all'?'Дата':DATE_OPTS.find(o=>o[0]===f.date)[1]}${ic('down','xs')}</button>
    <span class="fsep"></span>
    <button class="chip bad ${f.blocked?'on':''}" data-act="toggleBlocked">${ic('lock','sm')}Заблоковані</button>
    ${anyFilter()?`<span class="link" data-act="clearF" style="font-size:12.5px;margin-left:4px">Скинути</span>`:''}
    <span class="fres">${anyFilter()?`Знайдено ${shown} з ${DB.tasks.length}`:`${DB.tasks.length} ${plural(DB.tasks.length,'задача','задачі','задач')} · ${DB.sites.length} ${plural(DB.sites.length,'об’єкт','об’єкти','об’єктів')}`}</span>
    </div>
    <div class="fbar-mobile">
      <button class="chip m-filter ${nActive?'on':''}" data-act="filterSheet">${ic('list','sm')}Фільтри${nActive?` <span class="c">${nActive}</span>`:''}</button>
      <button class="btn btn-p sm mgr" data-act="create">${ic('plus','sm')}<span class="lbl">Задача</span></button>
      <span class="fres">${shown}/${DB.tasks.length}</span>
    </div>`;
}

/* ---- Мобільний bottom-sheet фільтрів ---- */
const count = fn => DB.tasks.filter(fn).length;
function sheetChips(k, options, single){
  return `<div class="fopt-row">${options.map(([v,l,c])=>{
    const on = single ? S.f[k]===v : S.f[k].includes(v);
    return `<button class="chip ${on?'on':''}" data-act="${single?'sDate':'sToggle'}" data-k="${k}" data-v="${esc(v)}">${esc(l)}${c!=null?` <span class="hint">${c}</span>`:''}</button>`;
  }).join('')}</div>`;
}
function renderSheet(){
  const f = S.f, nActive = nFilters(), n = filtered().length;
  const users = USERS.map(u=>[u.id, shortName(u), count(t=>people(t).includes(u.id))]).concat([['none','Не призначено', count(t=>!people(t).length)]]);
  const cats = CATS.map(c=>[c.k, c.n, count(t=>t.cat===c.k)]);
  const prios = PRIOS.map(p=>[p.k, p.n, count(t=>t.prio===p.k)]);
  const sites = DB.sites.map(s=>[s.id, s.n, count(t=>t.site===s.id)]).concat([['none','Без об’єкта', count(t=>!t.site)]]);
  const zones = zoneOpts().map(([id,sn,zn])=>[id, sn+' · '+zn, count(t=>(zoneOf(t)||{}).id===id)]);
  const scroll = $('#sheet .sheet-b') ? $('#sheet .sheet-b').scrollTop : 0;
  $('#sheet').innerHTML = `
    <span class="sheet-grip"></span>
    <div class="sheet-h"><b>Фільтри</b>${nActive?`<span class="link" data-act="sClear">Скинути (${nActive})</span>`:''}<span class="spacer"></span><button class="iconbtn" data-act="closeSheet" style="border:0">${ic('x')}</button></div>
    <div class="sheet-b">
      <div class="sheet-grp"><h5>Співробітник</h5>${sheetChips('users', users)}</div>
      ${DB.sites.length?`<div class="sheet-grp"><h5>Об’єкт</h5>${sheetChips('sites', sites)}</div>`:''}
      ${zones.length?`<div class="sheet-grp"><h5>Зона</h5>${sheetChips('zones', zones.concat([['none','Без зони', count(t=>!zoneOf(t))]]))}</div>`:''}
      <div class="sheet-grp"><h5>Категорія</h5>${sheetChips('cats', cats)}</div>
      <div class="sheet-grp"><h5>Пріоритет</h5>${sheetChips('prios', prios)}</div>
      <div class="sheet-grp"><h5>Дедлайн</h5>${sheetChips('date', DATE_OPTS, true)}</div>
      <div class="sheet-grp"><h5>Інше</h5><div class="fopt-row"><button class="chip bad ${f.blocked?'on':''}" data-act="sBlocked">${ic('lock','sm')}Лише заблоковані</button></div></div>
    </div>
    <div class="sheet-f"><button class="btn btn-s" data-act="sClear" style="flex:none">Скинути</button><button class="btn btn-p" data-act="closeSheet" style="flex:1;justify-content:center">Показати ${n} ${plural(n,'задачу','задачі','задач')}</button></div>`;
  $('#sheet .sheet-b').scrollTop = scroll;
}
function openSheet(){ renderSheet(); $('#sheet').classList.add('on'); $('#sheetScrim').classList.add('on'); }
function closeSheet(){ $('#sheet').classList.remove('on'); $('#sheetScrim').classList.remove('on'); }
const sheetOpen = () => $('#sheet').classList.contains('on');

function filterPop(k){
  const f = S.f; let opts;
  if(k==='date') return `<div class="ph2">Дедлайн</div>`+DATE_OPTS.map(([v,n])=>`<div class="opt" data-act="fdate" data-v="${v}"><span class="rad ${f.date===v?'on':''}"></span>${n}<small>${count(t=>passDate(t,v))}</small></div>`).join('');
  if(k==='users') opts = USERS.map(u=>[u.id, `${av(u.id)}<span>${esc(u.n)}</span>`, count(t=>people(t).includes(u.id))]).concat([['none','<span class="av none">'+ic('user','xs')+'</span><span>Не призначено</span>', count(t=>!people(t).length)]]);
  if(k==='sites') opts = DB.sites.map(s=>[s.id, `${ic('pin','sm')}<span>${esc(s.n)}</span>`, count(t=>t.site===s.id)]).concat([['none',`${ic('pin','sm')}<span style="color:var(--mute)">Без об’єкта</span>`, count(t=>!t.site)]]);
  if(k==='zones') opts = zoneOpts().map(([id,sn,zn])=>[id, `${ic('grid','sm')}<span>${esc(zn)}<br><span class="hint">${esc(sn)}</span></span>`, count(t=>(zoneOf(t)||{}).id===id)]).concat([['none',`${ic('grid','sm')}<span style="color:var(--mute)">Без зони</span>`, count(t=>!zoneOf(t))]]);
  if(k==='cats') opts = CATS.map(c=>[c.k, `<span class="dot" style="background:${c.c}"></span><span>${c.n}</span>`, count(t=>t.cat===c.k)]);
  if(k==='prios') opts = PRIOS.map(p=>[p.k, `${prioIc(p.k)}<span>${p.n}</span>`, count(t=>t.prio===p.k)]);
  const head = {users:'Співробітник',sites:'Об’єкт',zones:'Зона',cats:'Категорія',prios:'Пріоритет'}[k];
  return `<div class="ph2">${head}</div>`+opts.map(([v,h,n])=>`<div class="opt" data-act="ftoggle" data-k="${k}" data-v="${esc(v)}"><span class="cb ${f[k].includes(v)?'on':''}">${ic('check')}</span>${h}<small>${n}</small></div>`).join('') + (f[k].length?`<div class="pop-sep"></div><div class="opt" data-act="fclear" data-k="${k}" style="color:var(--mute)">${ic('x','sm')}Очистити</div>`:'');
}

/* ------------------------------------------------------------------ */
/*  Kanban                                                             */
/* ------------------------------------------------------------------ */
function card(t){
  const s = site(t.site), z = zoneOf(t), cd = ckDone(t), ct = t.checklist.length, cc = t.comments.length;
  return `<article class="card ${t.blocked?'is-blocked':''} ${t.status==='done'?'is-done':''}" draggable="${canWork(t)}" data-id="${t.id}" data-act="open">
    <div class="c-top"><span class="tid">${t.id}</span>${prioIc(t.prio)}<span class="spacer"></span>${catTag(t.cat)}</div>
    <h4>${esc(t.title)}</h4>
    <div class="c-site">${ic('pin','xs')}<span>${s?esc(s.n):'<i>Без об’єкта</i>'}</span>${z?`<span class="zlab" title="Зона: ${esc(z.name)}">${esc(z.name)}</span>`:''}</div>
    ${t.blocked?`<div class="blocknote">${ic('lock','xs')}<span><b>Заблоковано:</b> ${esc(t.blocked)}</span></div>`:''}
    <div class="c-foot">
      ${dueChip(t)}
      ${ct?`<span class="ind ${cd===ct?'ok':''}" title="Чекліст: ${cd} з ${ct}">${ic('cks','xs')}${cd}/${ct}</span>`:''}
      ${cc?`<span class="ind" title="Коментарі та оновлення">${ic('msg','xs')}${cc}</span>`:''}
      <span class="avs">${avStack(people(t))}</span>
    </div>
  </article>`;
}
function renderBoard(){
  const list = filtered(), M = canManage();
  return `<div class="board">${STATUSES.map(s=>{
    const ts = list.filter(t=>t.status===s.k);
    const ov = ts.filter(isOver).length, bl = ts.filter(t=>t.blocked).length;
    return `<section class="col" data-status="${s.k}">
      <div class="col-h"><span class="dot" style="background:${s.c}"></span><h3>${s.n}</h3><span class="cnt">${ts.length}</span>
        ${ov?`<span class="warnc" title="Прострочено">${ic('alert','xs')}${ov}</span>`:''}${bl?`<span class="warnc" title="Заблоковано">${ic('lock','xs')}${bl}</span>`:''}
        <button class="add mgr" data-act="quick" data-v="${s.k}" title="Додати задачу в «${s.n}»">${ic('plus','sm')}</button></div>
      <div class="col-d">${s.d}</div>
      <div class="col-b" data-status="${s.k}">
        ${S.quick===s.k?`<div class="qinput"><input id="qin" placeholder="Назва задачі…" data-status="${s.k}"><small>Enter — створити · Shift+Enter — створити й відкрити · Esc — скасувати</small></div>`:''}
        ${ts.map(card).join('') || (S.quick===s.k?'':`<div class="empty-col">${anyFilter()?'Немає задач за фільтром':DB.tasks.length&&M?'Перетягніть картку сюди':'Поки немає задач'}</div>`)}
      </div>
      ${S.quick===s.k||!M?'':`<div class="col-f"><button class="qadd" data-act="quick" data-v="${s.k}">${ic('plus','sm')}Додати задачу</button></div>`}
    </section>`; }).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/*  Мої задачі                                                         */
/* ------------------------------------------------------------------ */
function row(t){
  const s = site(t.site), z = zoneOf(t);
  return `<div class="row" data-act="open" data-id="${t.id}">
    <span title="${ST[t.status].n}">${sIcon(t.status)}</span>
    <span class="tid">${t.id}</span>
    <span class="ttl">${t.blocked?`<span style="color:var(--bad);display:flex" title="${esc(t.blocked)}">${ic('lock','sm')}</span>`:''}<span>${esc(t.title)}</span></span>
    <span class="st">${s?esc(s.n):'—'}${z?' · '+esc(z.name):''}</span>
    <span>${catTag(t.cat)}</span>
    <span>${dueChip(t)||'<span class="hint">—</span>'}</span>
    <span style="display:flex;align-items:center;gap:8px;justify-content:flex-end">${prioIc(t.prio)}<span class="avs" style="margin:0">${avStack(people(t),2)}</span></span>
  </div>`;
}
function renderMine(){
  const me = UM[S.me];
  const mine = filtered().filter(t=>people(t).includes(S.me));
  const act = mine.filter(t=>t.status!=='done');
  const g = {over:[], today:[], week:[], later:[], none:[], done:[]};
  mine.forEach(t=>{ if(t.status==='done') return g.done.push(t); if(!t.due) return g.none.push(t); const n = dd(t.due); if(n<0) g.over.push(t); else if(n===0) g.today.push(t); else if(n<=7) g.week.push(t); else g.later.push(t); });
  Object.values(g).forEach(a=>a.sort((p,q)=>(p.due||'').localeCompare(q.due||'') || prioW(q)-prioW(p)));
  const G = [['over','Прострочені','var(--bad)'],['today','Сьогодні','var(--warn)'],['week','Найближчі 7 днів','var(--brand)'],['later','Пізніше','var(--faint)'],['none','Без дедлайну','var(--faint)'],['done','Завершені','var(--ok)']];
  const startsToday = act.filter(t=>t.start===TODAY).length;
  return `<div class="wrap">
    <div style="display:flex;align-items:center;gap:12px;margin:6px 0 18px">${av(me.id,'lg')}<div><div style="font-weight:650;font-size:16px;letter-spacing:-.01em">Доброго дня, ${esc(firstName(me))}</div><div class="hint" style="font-size:12.5px">${esc(me.r)} · ${fmtDL(TODAY)}</div></div></div>
    <div class="stat-cards">
      <div class="sc"><div class="k">${ic('act','sm')}Активні</div><div class="v">${act.length}<small>${plural(act.length,'задача','задачі','задач')}</small></div></div>
      <div class="sc"><div class="k" style="color:var(--bad)">${ic('alert','sm')}Прострочені</div><div class="v">${g.over.length}</div></div>
      <div class="sc"><div class="k">${ic('cal','sm')}Початок сьогодні</div><div class="v">${startsToday}</div></div>
      <div class="sc"><div class="k">${ic('lock','sm')}Заблоковані</div><div class="v">${act.filter(t=>t.blocked).length}</div></div>
    </div>
    ${mine.length? G.filter(([k])=>g[k].length).map(([k,n,c])=>`<div class="grp ${S.closed[k]?'closed':''}"><div class="grp-h" data-act="grp" data-v="${k}">${ic('down','sm')}<span class="dot" style="background:${c}"></span>${n}<span class="cnt">${g[k].length}</span></div><div class="rows">${g[k].map(row).join('')}</div></div>`).join('')
      : `<div class="emptyv">${ic('cks')}<h3>Немає задач</h3>${anyFilter()?'Спробуйте змінити фільтри.':'На вас поки нічого не призначено.'}</div>`}
  </div>`;
}

/* ------------------------------------------------------------------ */
/*  Об'єкти                                                            */
/* ------------------------------------------------------------------ */
function renderSites(){
  const q = S.q.trim().toLowerCase();
  const fl = filtered();
  let list = DB.sites.filter(s=>!q || (s.n+' '+s.adr+' '+s.client+' '+s.contact).toLowerCase().includes(q) || fl.some(t=>t.site===s.id));
  if(S.f.sites.length) list = list.filter(s=>S.f.sites.includes(s.id));
  return `<div class="wrap" style="max-width:none">
    <div style="display:flex;align-items:center;gap:12px;margin:2px 0 14px"><div class="hint" style="font-size:12.5px">Об’єкт — спільна картка адреси, клієнта й контактів для всіх задач на ньому.</div><span class="spacer"></span><button class="btn btn-s sm mgr" data-act="newSite">${ic('plus','sm')}Новий об’єкт</button></div>
    ${list.length?`<div class="sites">${list.map(s=>{
      const ts = DB.tasks.filter(t=>t.site===s.id), done = ts.filter(t=>t.status==='done').length, act = ts.length-done;
      const next = ts.filter(t=>t.status!=='done' && t.due).sort((a,b)=>a.due.localeCompare(b.due))[0];
      const ppl = [...new Set(ts.filter(t=>t.status!=='done').flatMap(people))];
      const issues = ts.filter(t=>t.status!=='done' && (isOver(t)||t.blocked)).length;
      return `<div class="site" data-act="openSite" data-id="${s.id}">
        <div class="site-h"><div class="site-ic">${ic('bld')}</div><div style="min-width:0;flex:1"><h3>${esc(s.n)}</h3><div class="adr">${esc(s.adr)}</div></div>${issues?`<span class="due over" title="Прострочені або заблоковані задачі">${ic('alert','xs')}${issues}</span>`:''}</div>
        <dl class="kv"><dt>Клієнт</dt><dd>${esc(s.client)||'—'}</dd><dt>Контакт</dt><dd>${esc(s.contact)||'—'}</dd><dt>Телефон</dt><dd>${esc(s.phone)||'—'}</dd><dt>Найближче</dt><dd>${next?`${esc(next.title)} · <b style="font-weight:600">${dueLabel(next.due)}</b>`:'—'}</dd></dl>
        ${zonesOf(s).length?`<div class="szones">${zonesOf(s).map(z=>{ const zt = ts.filter(t=>t.zone_id===z.id), zd = zt.filter(t=>t.status==='done').length, tm = zoneTeam(z); return `<div class="szone"><span class="nm" title="${esc(z.name)}">${esc(z.name)}</span><span class="prog"><i style="width:${zt.length?zd/zt.length*100:0}%"></i></span><span class="c" title="Завершено ${zd} з ${zt.length}">${zd}/${zt.length}</span><span class="avs" style="margin:0">${tm.length?avStack(tm,3):''}</span></div>`; }).join('')}</div>`:''}
        <div class="mini-st">${STATUSES.filter(st=>st.k!=='done').map(st=>{const n = ts.filter(t=>t.status===st.k).length; return n?`<span class="tag" style="background:${st.c}14;color:${st.c==='#9AA0B8'?'#6B7290':st.c}"><span class="dot" style="background:${st.c}"></span>${st.n} ${n}</span>`:'';}).join('')}</div>
        <div class="site-f"><span><b>${act}</b> активних</span><span><b>${done}</b> завершено</span><div class="prog"><i style="width:${ts.length?done/ts.length*100:0}%"></i></div><span class="avs" style="margin:0">${ppl.length?avStack(ppl,4):''}</span></div>
      </div>`; }).join('')}</div>`
    : DB.sites.length ? `<div class="emptyv">Об’єктів не знайдено</div>`
    : `<div class="emptyv">${ic('bld')}<h3>Об’єктів ще немає</h3>${canManage()?'Додайте перший об’єкт, щоб прив’язувати до нього задачі.':'Їх додає виконроб або адміністратор.'}</div>`}
  </div>`;
}

/* ------------------------------------------------------------------ */
/*  Команда                                                            */
/* ------------------------------------------------------------------ */
function renderTeam(){
  return `<div class="wrap" style="max-width:none">
    <div class="hint" style="font-size:12.5px;margin:2px 0 14px">Нові учасники з’являються тут після реєстрації в застосунку. ${isAdmin()?'Роль змінюється у списку під іменем.':'Ролі призначає адміністратор.'}</div>
    <div class="team">
    <div class="trow h"><span>Співробітник</span><span>Активні</span><span>Прострочені</span><span>Навантаження</span><span>Поточні задачі</span><span></span></div>
    ${USERS.map(u=>{
      const ts = DB.tasks.filter(t=>people(t).includes(u.id) && t.status!=='done' && t.status!=='idea');
      const ov = ts.filter(isOver).length, n = load(u.id), p = Math.min(100, n/CAPACITY*100);
      const lab = n>CAPACITY?'Перевантажений':n>=CAPACITY-1?'Високе':n===0?'Вільний':'Нормальне';
      const role = isAdmin() ? `<select class="sel rolesel" data-role="${u.id}" aria-label="Роль: ${esc(u.n)}">${opts(ROLES,u.role)}</select>` : `<div class="rl">${esc(u.r)}</div>`;
      return `<div class="trow"><div class="person">${av(u.id,'lg')}<div style="min-width:0"><div class="nm" title="${esc(u.email)}">${esc(u.n)}${u.id===S.me?' <span class="hint">(ви)</span>':''}</div>${role}</div></div>
        <span class="num" title="Активні">${ts.length}</span><span class="num ${ov?'bad':''}" title="Прострочені">${ov}</span>
        <div><div style="display:flex;justify-content:space-between;font-size:12px"><span>${lab}</span><span class="hint">${n} / ${CAPACITY}</span></div><div class="bar" style="height:6px"><i class="${n>CAPACITY?'over':n>=CAPACITY-1?'hi':''}" style="width:${p}%"></i></div></div>
        <div class="tchips">${ts.sort((a,b)=>(a.due||'9').localeCompare(b.due||'9')).map(t=>`<span class="tchip" data-act="open" data-id="${t.id}" title="${esc(t.title)}" style="${isOver(t)?'color:var(--bad)':''}">${t.id} · ${esc(t.title)}</span>`).join('')||'<span class="hint">Немає активних задач</span>'}</div>
        <button class="btn btn-g sm" data-act="userF" data-v="${u.id}" data-go="board">На дошці ${ic('arrow','xs')}</button></div>`; }).join('')}
  </div></div>`;
}

/* ------------------------------------------------------------------ */
/*  Детальна панель задачі                                             */
/* ------------------------------------------------------------------ */
function opts(list, val, key='k', name='n'){ return list.map(o=>`<option value="${esc(o[key])}" ${o[key]===val?'selected':''}>${esc(o[name])}</option>`).join(''); }
function commentItem(l){
  const u = UM[l.u] || {n:'Колишній учасник'};
  return `<div class="ev-i"><div class="ic">${av(l.u,'md')||`<span class="av md more">?</span>`}</div><div class="cmt ${l.type==='update'?'upd':''}"><div class="hd"><b>${esc(u.n)}</b>${l.type==='update'?`<span class="updtag">${ic('pin','xs')}Оновлення з об’єкта</span>`:''}<span class="when hint">${fmtTs(l.ts)}</span></div><div class="bd">${esc(l.text)}</div></div></div>`;
}
const drawerKey = () => S.openSite ? 'site:'+S.openSite : 'task:'+S.open;
function renderDrawer(){
  const dr = $('#drawer'), same = dr.dataset.key===drawerKey(), a = document.activeElement;
  // набране в полях «коментар» і «підзадача», фокус і прокрутка переживають перерендер
  const keep = same ? ['cmtIn','ckIn'].map(id=>[id, $('#'+id) ? $('#'+id).value : '']) : [];
  const focus = same && dr.contains(a) && (a.id ? '#'+a.id : a.dataset.f ? `[data-f="${a.dataset.f}"]` : a.dataset.s ? `[data-s="${a.dataset.s}"]` : a.dataset.z ? `[data-z="${CSS.escape(a.dataset.z)}"]` : null);
  let sel = null; try { sel = [a.selectionStart, a.selectionEnd]; } catch(e){}
  const scroll = same && dr.querySelector('.dr-b') ? dr.querySelector('.dr-b').scrollTop : 0;
  S.stale = false;
  const ok = S.openSite ? siteDrawer(dr) : taskDrawer(dr);
  if(!ok) return closeDrawer();
  dr.dataset.key = drawerKey(); dr.setAttribute('aria-hidden','false');
  keep.forEach(([id,v])=>{ if(v && $('#'+id)) $('#'+id).value = v; });
  autoGrow(dr);
  dr.querySelector('.dr-b').scrollTop = scroll;
  const el = focus && dr.querySelector(focus);
  if(el){ el.focus({preventScroll:true}); try { if(sel && sel[0]!=null) el.setSelectionRange(...sel); } catch(e){} }
  $('#scrim').classList.add('on');
}
function taskDrawer(dr){
  const t = task(S.open); if(!t) return false;
  const M = canManage(), W = canWork(t), ro = M?'':'readonly', dis = M?'':'disabled';
  const s = site(t.site), cd = ckDone(t), ct = t.checklist.length;
  const cms = [...t.comments].sort((a,b)=>String(b.ts).localeCompare(String(a.ts)));
  const txt = (k, label, ph, rows=1) => M || t[k] ? `<div class="fld"><label>${label}</label><textarea class="ta" rows="${rows}" data-f="${k}" placeholder="${ph}" ${ro}>${esc(t[k])}</textarea></div>` : '';
  const details = txt('desc','Опис задачі','Що потрібно зробити…',2)+txt('tech','Технічні вимоги','Моделі обладнання, параметри, допуски…')+txt('instr','Інструкції','Порядок робіт, безпека, що взяти з собою…')+txt('siteNotes','Особливості на об’єкті','Доступ, графік, обмеження…');
  const next = STATUSES[STATUSES.findIndex(x=>x.k===t.status)+1];
  const team = t.team.filter(id=>UM[id]);
  dr.className = 'drawer on';
  dr.innerHTML = `
  <div class="dr-h">
    <span class="tid">${esc(t.id)}</span>${stPill(t.status)}${t.blocked?`<span class="pill" style="background:var(--bad-50);color:var(--bad)">${ic('lock','xs')}Заблоковано</span>`:''}${isOver(t)?`<span class="pill" style="background:var(--bad-50);color:var(--bad)">${ic('alert','xs')}Прострочено</span>`:''}
    <span class="spacer"></span>
    ${next&&W?`<button class="btn btn-s sm" data-act="advance">${ic('arrow','sm')}${t.status==='review'?(M?'Погодити й завершити':'Завершити'):'У «'+next.n+'»'}</button>`:''}
    <button class="btn btn-g sm mgr" data-act="toggleBlock">${t.blocked?ic('unlock','sm')+'Розблокувати':ic('lock','sm')+'Заблокувати'}</button>
    <button class="btn btn-g sm btn-d mgr" data-act="delTask" title="Видалити задачу">${ic('trash','sm')}</button>
    <button class="iconbtn" data-act="closeDrawer" title="Закрити (Esc)" style="border:0">${ic('x')}</button>
  </div>
  <div class="dr-b">
    <div class="dr-main">
      <textarea class="ttl-in" rows="1" data-f="title" ${ro}>${esc(t.title)}</textarea>
      <div style="display:flex;gap:8px;align-items:center;margin-top:6px">${catTag(t.cat)}${prioIc(t.prio,true)}<span class="hint">· створено ${fmtDL(t.created)}</span></div>
      ${t.blocked?`<div class="blk-banner">${ic('lock')}<div style="flex:1"><b>Задачу заблоковано</b><textarea class="ta" rows="1" data-f="blocked" style="color:#A01F33;margin-top:2px" ${ro}>${esc(t.blocked)}</textarea></div><button class="btn btn-s sm mgr" data-act="toggleBlock">Зняти блокування</button></div>`:''}

      <div class="sec"><div class="sec-h">${ic('file','sm')}<h4>Опис та технічні деталі</h4></div><div class="sec-b">${details||'<div class="hint">Опису немає.</div>'}</div></div>

      <div class="sec"><div class="sec-h">${ic('cks','sm')}<h4>Чекліст</h4><span class="meta">${ct?`${cd}/${ct}`:''}</span>${ct?`<div class="prog" style="max-width:120px;margin-left:8px"><i style="width:${cd/ct*100}%"></i></div>`:''}</div><div class="sec-b">
        ${t.checklist.map(c=>`<div class="ck ${c.d?'done':''}"><span class="cb ${c.d?'on':''} ${W?'':'ro'}" ${W?`data-act="ck" data-v="${esc(c.id)}"`:''}>${ic('check')}</span><span class="t">${esc(c.t)}</span><button class="rowdel mgr" data-act="ckDel" data-v="${esc(c.id)}" title="Видалити пункт">${ic('x','sm')}</button></div>`).join('')||(M?'':'<div class="hint">Чекліст порожній.</div>')}
        <div class="addrow mgr"><input class="box-inp" id="ckIn" placeholder="Нова підзадача — Enter, щоб додати"><button class="btn btn-s sm" data-act="ckAdd">${ic('plus','sm')}Додати</button></div>
      </div></div>

      <div class="sec"><div class="sec-h">${ic('msg','sm')}<h4>Коментарі</h4><span class="meta">${cms.length||''}</span></div><div class="sec-b">
        ${W?`<div class="compose">${av(S.me,'md')}<div class="box"><textarea id="cmtIn" rows="2" maxlength="5000" placeholder="${S.ctype==='update'?'Що зроблено на об’єкті? Прогрес, проблеми, наступні кроки…':'Написати коментар… (Ctrl+Enter — надіслати)'}"></textarea><div class="tb"><button class="ctype ${S.ctype==='comment'?'on':''}" data-act="ctype" data-v="comment">Коментар</button><button class="ctype upd ${S.ctype==='update'?'on':''}" data-act="ctype" data-v="update">Оновлення з об’єкта</button><span class="spacer"></span><button class="btn btn-p sm" data-act="cmtSend">Надіслати</button></div></div></div>`
          :'<div class="hint" style="margin-bottom:6px">Коментувати й відмічати прогрес можуть виконавці задачі.</div>'}
        <div class="feed">${cms.map(commentItem).join('')}</div>
      </div></div>
    </div>

    <div class="dr-side">
      <div class="prow"><span>Статус</span><select class="sel" data-f="status" ${W?'':'disabled'}>${opts(STATUSES,t.status)}</select></div>
      <div class="prow"><span>Пріоритет</span><select class="sel" data-f="prio" ${dis}>${opts(PRIOS,t.prio)}</select></div>
      <div class="prow"><span>Категорія</span><select class="sel" data-f="cat" ${dis}>${opts(CATS,t.cat)}</select></div>
      <div class="prow"><span>Дата початку</span><input type="date" class="inp" data-f="start" value="${esc(t.start)}" ${dis}></div>
      <div class="prow"><span>Дата завершення</span><input type="date" class="inp" data-f="due" value="${esc(t.due)}" style="${isOver(t)?'color:var(--bad)':''}" ${dis}></div>
      <div class="prow"><span>Створено</span><span style="color:var(--ink2);padding-left:8px">${fmtDL(t.created)}</span></div>

      <div class="side-sec"><h5>Відповідальний</h5>
        <select class="sel" data-f="owner" ${dis}><option value="">— Не призначено —</option>${opts(USERS,t.owner,'id','n')}</select>
      </div>
      <div class="side-sec"><h5>Виконавці <button class="btn btn-g sm mgr" data-act="teamPop" style="height:24px;padding:0 6px">${ic('plus','xs')}Призначити</button></h5>
        <div class="ppl">${team.length?team.map(id=>`<div class="pp">${av(id,'md')}<div><div class="nm">${esc(UM[id].n)}</div><div class="rl">${esc(UM[id].r)} · ${load(id)}/${CAPACITY}</div></div><button class="x mgr" data-act="teamRm" data-v="${id}" title="Зняти">${ic('x','sm')}</button></div>`).join(''):`<div class="hint">Виконавців не призначено</div>`}</div>
      </div>
      <div class="side-sec"><h5>Об’єкт ${s?`<span class="link" data-act="openSite" data-id="${s.id}" style="text-transform:none;letter-spacing:0;font-size:12px">Відкрити</span>`:''}</h5>
        <select class="sel" data-f="site" style="margin-bottom:8px" ${dis}><option value="">— Без об’єкта —</option>${opts(DB.sites,t.site,'id','n')}</select>
        ${zonesOf(s).length?`<div class="prow" style="margin-bottom:8px"><span>Зона</span><select class="sel" data-f="zone_id" ${dis}><option value="">— Без зони —</option>${opts(zonesOf(s),(zoneOf(t)||{}).id,'id','name')}</select></div>`:''}
        ${s?`<div class="sitecard"><div class="nm">${esc(s.n)}</div>
          ${s.adr?`<div class="ln">${ic('pin','sm')}<span>${esc(s.adr)}</span></div>`:''}
          ${s.client||s.contact?`<div class="ln">${ic('user','sm')}<span>${esc(s.client||s.contact)}${s.client&&s.contact&&s.contact!==s.client?`<br><span class="hint">${esc(s.contact)}</span>`:''}</span></div>`:''}
          ${s.phone?`<div class="ln">${ic('phone','sm')}<a href="tel:${esc(s.phone.replace(/[^\d+]/g,''))}">${esc(s.phone)}</a></div>`:''}
          ${s.notes?`<div class="ln" style="align-items:flex-start;color:var(--mute);font-size:12px">${ic('alert','sm')}<span>${esc(s.notes)}</span></div>`:''}
        </div>`:''}
      </div>
      <div class="side-sec"><h5>Готовність до робіт</h5>
        ${readinessList(t, team, s)}
      </div>
    </div>
  </div>`;
  return true;
}
function readinessList(t, team, s){
  return [
    [!!UM[t.owner], 'Відповідальний призначений'],
    [team.length>0, 'Виконавці призначені'],
    [!!t.start && !!t.due, 'Дати початку й завершення визначені'],
    [!!s, 'Об’єкт вказаний'],
    [!t.blocked, t.blocked?'Є блокування':'Немає блокувань'],
  ].map(([ok,n])=>`<div class="ck" style="padding:3px 6px"><span style="color:${ok?'var(--ok)':'var(--bad)'};display:flex">${ic(ok?'check':'x','sm')}</span><span class="t" style="font-size:12.5px;text-decoration:none;color:${ok?'var(--ink2)':'var(--bad)'}">${n}</span></div>`).join('');
}

function siteDrawer(dr){
  const s = site(S.openSite); if(!s) return false;
  const M = canManage(), ro = M?'':'readonly';
  const ts = DB.tasks.filter(t=>t.site===s.id), act = ts.filter(t=>t.status!=='done'), done = ts.filter(t=>t.status==='done');
  const F2 = (k,l,ph) => `<div class="prow"><span>${l}</span><input class="inp" data-s="${k}" value="${esc(s[k])}" placeholder="${ph||'—'}" ${ro}></div>`;
  const line = t => `<div class="row" data-act="open" data-id="${t.id}" style="grid-template-columns:24px 64px minmax(0,1fr) 120px 70px"><span>${sIcon(t.status)}</span><span class="tid">${t.id}</span><span class="ttl" ${t.status==='done'?'style="color:var(--mute)"':''}>${t.blocked?`<span style="color:var(--bad);display:flex">${ic('lock','sm')}</span>`:''}<span>${esc(t.title)}</span></span><span>${dueChip(t)}</span><span class="avs">${avStack(people(t),2)}</span></div>`;
  const list = (title, arr, empty) => `<div class="sec"><div class="sec-h"><h4>${title}</h4><span class="meta">${arr.length}</span></div><div class="rows" style="border:0;border-radius:0 0 14px 14px">${arr.map(line).join('')||`<div class="hint" style="padding:12px 16px">${empty}</div>`}</div></div>`;
  dr.className = 'drawer on narrow';
  dr.innerHTML = `<div class="dr-h"><div class="site-ic" style="width:30px;height:30px">${ic('bld','sm')}</div><span style="font-weight:600">Об’єкт</span><span class="spacer"></span><button class="btn btn-s sm mgr" data-act="createAtSite" data-id="${s.id}">${ic('plus','sm')}Задача на об’єкті</button>${ts.length?'':`<button class="btn btn-g sm btn-d mgr" data-act="delSite" title="Видалити об’єкт">${ic('trash','sm')}</button>`}<button class="iconbtn" data-act="closeDrawer" style="border:0">${ic('x')}</button></div>
  <div class="dr-b" style="grid-template-columns:1fr"><div class="dr-main">
    <textarea class="ttl-in" rows="1" data-s="n" ${ro}>${esc(s.n)}</textarea>
    <div class="sec"><div class="sec-b">
      ${F2('adr','Адреса')}${F2('client','Клієнт')}${F2('contact','Контактна особа')}${F2('phone','Телефон',M?'+38 0__ ___ __ __':'')}
      <div class="fld" style="margin-top:8px"><label>Примітки</label><textarea class="ta" rows="2" data-s="notes" placeholder="${M?'Доступ, графік робіт, особливості…':'—'}" ${ro}>${esc(s.notes)}</textarea></div>
    </div></div>
    ${zonesBlock(s, M, ts)}
    ${zonesOf(s).length ? groupedTasks(s, act, line) : list('Активні задачі', act, 'Немає активних задач')}
    ${list('Завершені задачі', done, 'Ще немає')}
  </div></div>`;
  return true;
}
/* ---- Зони об'єкта ---- */
const ZONE_TPL = {
  floors:{n:'По поверхах', z:['1-й поверх','2-й поверх','3-й поверх'], re:/^\d+-й поверх$/},
  zones:{n:'По зонах', z:['Зона 1','Зона 2'], re:/^Зона \d+$/},
  tasks:{n:'По задачах', z:['Кондиціювання','Вентиляція'], re:/^(Кондиціювання|Вентиляція)$/},
  manual:{n:'Вручну', z:[], re:/^/},
};
function zonesBlock(s, M, ts){
  if(!M && !zonesOf(s).length) return '';
  const cur = s.zones.length ? Object.keys(ZONE_TPL).find(k=>s.zones.every(z=>ZONE_TPL[k].re.test(z.name))) : '';
  const rows = s.zones.map(z=>{ const tm = zoneTeam(z), n = ts.filter(t=>t.zone_id===z.id).length, id = esc(z.id);
    return `<div class="urow" data-zrow="${id}">${M?`<span class="grip" draggable="true" title="Перетягніть, щоб змінити порядок">${ic('grip','sm')}</span>`:''}
      <input class="inp zname" data-z="${id}" value="${esc(z.name)}" maxlength="80" aria-label="Назва зони" ${M?'':'readonly'}>
      ${n?`<span class="hint">${n} ${plural(n,'задача','задачі','задач')}</span>`:''}
      ${M?`<button class="teambtn" data-act="zTeam" data-v="${id}" title="Команда зони">${tm.length?`<span class="avs">${avStack(tm,4)}</span>`:'<span class="link">+ команда</span>'}</button>
      <button class="rowdel" style="opacity:1" data-act="zDel" data-v="${id}" title="Видалити зону">${ic('x','sm')}</button>`:`<span class="avs">${tm.length?avStack(tm,4):''}</span>`}</div>`; }).join('');
  return `<div class="sec zones">
    ${M?`<button class="sec-h ztgl" data-act="zToggle" role="switch" aria-checked="${s.zonesOn}">${ic('grid','sm')}<h4>Розділити об’єкт на зони</h4><span class="r"><span class="tgl ${s.zonesOn?'':'off'}"></span></span></button>`
       :`<div class="sec-h">${ic('grid','sm')}<h4>Зони</h4><span class="meta">${s.zones.length}</span></div>`}
    ${s.zonesOn?`<div class="sec-b">${M?`<div class="hint" style="font-size:12px;margin-bottom:10px">Поверхи, приміщення, фронти робіт — кожну зону веде своя команда.</div>
      <div class="ftpl">${Object.entries(ZONE_TPL).map(([k,v])=>`<button class="chip ${cur===k?'on':''}" data-act="zTpl" data-v="${k}">${v.n}</button>`).join('')}</div>`:''}
      <div id="zoneList">${rows}</div>
      ${M?`<button class="btn btn-g sm" data-act="zAdd" style="color:var(--brand)">${ic('plus','sm')}Додати зону</button>`:''}</div>`:''}
  </div>`;
}
function groupedTasks(s, act, line){
  const rest = act.filter(t=>!zoneOf(t));
  const grp = (name, arr, tm) => `<div class="zgrp"><div class="gh"><span>${esc(name)}</span><span class="cnt">${arr.length}</span><span class="ln"></span><span class="avs" style="margin:0">${tm.length?avStack(tm,4):''}</span></div>${arr.map(line).join('')||'<div class="hint" style="padding:4px 16px 10px">Немає активних задач</div>'}</div>`;
  return `<div class="sec"><div class="sec-h"><h4>Активні задачі</h4><span class="meta">${act.length}</span></div>${zonesOf(s).map(z=>grp(z.name, act.filter(t=>t.zone_id===z.id), zoneTeam(z))).join('')}${rest.length?grp('Без зони', rest, []):''}</div>`;
}
function addZone(s){
  const z = {id:uid(), name:'Нова зона', team:[]};
  patchSite(s, {zones:[...s.zones, z]}); renderAll();
  const el = document.querySelector(`[data-z="${z.id}"]`); if(el){ el.focus(); el.select(); }
}
function applyZoneTpl(s, k){
  if(k==='manual'){ if(!s.zones.length) addZone(s); return; }
  const go = () => { patchSite(s, {zones:ZONE_TPL[k].z.map(name=>({id:uid(), name, team:[]}))}); renderAll(); };
  const n = count(t=>s.zones.some(z=>z.id===t.zone_id));
  if(!s.zones.length) return go();
  confirmBox({title:'Замінити зони?', body:`Поточні зони та їхні команди буде замінено шаблоном «${ZONE_TPL[k].n}».${n?` ${n} ${plural(n,'задача залишиться','задачі залишаться','задач залишаться')} без зони.`:''}`, ok:'Замінити', danger:1, onOk:go});
}
const zonePop = id => { const z = (site(S.openSite)||{zones:[]}).zones.find(z=>z.id===id); return z ? pickPop('Команда зони', z.team, 'zTeamToggle', id) : ''; };

function autoGrow(root){ root.querySelectorAll('textarea.ta, textarea.ttl-in').forEach(a=>{ a.style.height='auto'; a.style.height=a.scrollHeight+'px'; }); }

/* ------------------------------------------------------------------ */
/*  Створення задачі                                                   */
/* ------------------------------------------------------------------ */
let DR = null;
/* об'єкт і зона для нової задачі з активних фільтрів */
function fromFilters(){
  const z = onlyFilter('zones',''), s = z && DB.sites.find(s=>zonesOf(s).some(x=>x.id===z));
  return s ? {site:s.id, zone_id:z} : {site:onlyFilter('sites',''), zone_id:''};
}
const onlyFilter = (k, def) => S.f[k].length===1 && S.f[k][0]!=='none' ? S.f[k][0] : def;
function openCreate(o={}){
  if(!canManage()) return;
  DR = Object.assign({title:'', desc:'', cat:onlyFilter('cats','install'), ...fromFilters(), owner:S.me, team:[], prio:'medium', start:D(1), due:D(3), status:'planned', checklist:[], newSite:null, open:{}, err:'', busy:false}, o);
  renderCreate(); setTimeout(()=>{ const el = $('#crTitle'); el && el.focus(); }, 30);
}
function renderCreate(){
  const m = $('#modal'); if(!DR){ m.classList.remove('on'); m.innerHTML=''; return; }
  const d = DR;
  m.innerHTML = `<div class="modal" role="dialog" aria-label="Нова задача">
    <div class="m-h"><h3>Нова задача</h3><span class="spacer"></span><button class="iconbtn" data-act="closeModal" style="border:0">${ic('x')}</button></div>
    <div class="m-b">
      <input class="big-in" id="crTitle" data-d="title" value="${esc(d.title)}" placeholder="Напр. «Встановити внутрішній блок у спальні»">
      ${d.err?`<div class="err" role="alert">${esc(d.err)}</div>`:''}
      <textarea class="plain-ta" data-d="desc" rows="2" placeholder="Опис, технічні вимоги, особливості на об’єкті…">${esc(d.desc)}</textarea>
      <div class="fgrid">
        <div class="fld"><label>Категорія</label><select class="box-inp" data-d="cat">${opts(CATS,d.cat)}</select></div>
        <div class="fld"><label>Об’єкт</label><select class="box-inp" data-d="site"><option value="">— Без об’єкта —</option>${opts(DB.sites,d.site,'id','n')}<option value="__new" ${d.newSite?'selected':''}>+ Новий об’єкт…</option></select></div>
        ${zonesOf(site(d.site)).length?`<div class="fld"><label>Зона</label><select class="box-inp" data-d="zone_id"><option value="">— Без зони —</option>${opts(zonesOf(site(d.site)),d.zone_id,'id','name')}</select></div>`:''}
        <div class="fld"><label>Статус</label><select class="box-inp" data-d="status">${opts(STATUSES,d.status)}</select></div>
        <div class="fld"><label>Відповідальний</label><select class="box-inp" data-d="owner"><option value="">— Не призначено —</option>${opts(USERS,d.owner,'id','n')}</select></div>
        <div class="fld"><label>Дата початку</label><input type="date" class="box-inp" data-d="start" value="${esc(d.start)}"></div>
        <div class="fld"><label>Дата завершення</label><input type="date" class="box-inp" data-d="due" value="${esc(d.due)}"></div>
      </div>
      ${d.newSite?`<div class="newsite"><div class="full lbl" style="margin:0">Новий об’єкт</div><input class="box-inp full" data-ns="n" value="${esc(d.newSite.n)}" placeholder="Назва об’єкта *"><input class="box-inp full" data-ns="adr" value="${esc(d.newSite.adr)}" placeholder="Адреса"><input class="box-inp" data-ns="client" value="${esc(d.newSite.client)}" placeholder="Клієнт / контактна особа"><input class="box-inp" data-ns="phone" value="${esc(d.newSite.phone)}" placeholder="Телефон"></div>`:''}
      <div class="fld" style="margin-bottom:12px"><label>Пріоритет</label><div class="priseg">${PRIOS.map(p=>`<button class="${d.prio===p.k?'on':''}" data-act="dPrio" data-v="${p.k}">${prioIc(p.k)}${p.n}</button>`).join('')}</div></div>
      <div class="fld" style="margin-bottom:14px"><label>Виконавці</label><div class="avpick">${USERS.map(u=>`<button class="${d.team.includes(u.id)?'on':''}" data-act="dTeam" data-v="${u.id}" title="${esc(u.n)} · ${esc(u.r)} · навантаження ${load(u.id)}/${CAPACITY}">${av(u.id)}${esc(shortName(u))}<span class="hint">${load(u.id)}/${CAPACITY}</span></button>`).join('')}</div></div>

      <div class="acc ${d.open.ck?'open':''}"><div class="acc-h" data-act="acc" data-v="ck">${ic('cks','sm')}Чекліст<span class="meta">${d.checklist.length||''}</span>${ic('down','sm chev')}</div><div class="acc-b">
        ${d.checklist.map((c,i)=>`<div class="ck"><span class="cb ro"></span><span class="t">${esc(c.t)}</span><button class="rowdel" data-act="dCkDel" data-v="${i}">${ic('x','sm')}</button></div>`).join('')}
        <div class="addrow" style="margin-top:4px"><input class="box-inp" id="dCkIn" placeholder="Нова підзадача — Enter"><button class="btn btn-s sm" data-act="dCkAdd">Додати</button></div>
      </div></div>
    </div>
    <div class="m-f"><span class="hint">Ctrl+Enter — створити</span><span class="spacer"></span><button class="btn btn-g" data-act="closeModal">Скасувати</button><button class="btn btn-p" data-act="createSubmit" ${d.busy?'disabled':''}>${ic('plus','sm')}Створити задачу</button></div>
  </div>`;
  m.classList.add('on');
}
async function insertSite(o){
  const {data, error} = await sb.from('sites').insert(Object.fromEntries(Object.entries(o).map(([k,v])=>[SITE_COL[k], v]))).select().single();
  if(error) throw error;
  applyRow('sites', data); return data.id;
}
async function insertTask(o){
  const {status, owner, team, site:siteId, ...doc} = o;
  const first = DB.tasks.find(t=>t.status===status);
  const {data, error} = await sb.from('tasks').insert({
    status, owner:owner||null, team:team||[], site_id:siteId||null, position:first?first.position-1:0,
    doc:Object.assign({}, TASK_DOC, {checklist:[], comments:[]}, doc),
  }).select().single();
  if(error) throw error;
  applyRow('tasks', data); return task(data.id);
}
async function submitCreate(){
  const d = DR; if(!d || d.busy) return;
  if(!d.title.trim()){ d.err = 'Вкажіть назву задачі'; renderCreate(); $('#crTitle').focus(); return; }
  if(d.newSite && !d.newSite.n.trim()){ d.err = 'Вкажіть назву нового об’єкта'; renderCreate(); return; }
  // незавершений пункт чекліста теж враховуємо
  const rest = $('#dCkIn') ? $('#dCkIn').value.trim() : ''; if(rest) d.checklist.push({t:rest});
  d.err = ''; d.busy = true; renderCreate();
  try {
    if(d.newSite){ const n = d.newSite; d.site = await insertSite({n:n.n.trim(), adr:n.adr, client:n.client, contact:n.client, phone:n.phone}); d.newSite = null; }
    const t = await insertTask({title:d.title.trim(), status:d.status, cat:d.cat, prio:d.prio, site:d.site, zone_id:d.zone_id, owner:d.owner, team:d.team, start:d.start, due:d.due, desc:d.desc, checklist:d.checklist.map(c=>({id:uid(), t:c.t, d:false}))});
    if(DR===d){ DR = null; renderCreate(); }
    renderAll(); toast(`Задачу <b>${t.id}</b> створено в «${ST[t.status].n}»`, 'ok', t.id);
  } catch(e){
    d.busy = false; d.err = errText(e);
    if(DR===d) renderCreate(); else toast(esc(d.err),'warn');
  }
}

/* ------------------------------------------------------------------ */
/*  Зміни                                                              */
/* ------------------------------------------------------------------ */
function setTask(t, local, patch){ Object.assign(t, local); patchTask(t, patch||local); renderAll(); }
function setStatus(t, to, index){
  const from = t.status; if(from===to || !canWork(t)) return true;
  const go = () => {
    const ch = {status:to}; if(index!=null) ch.position = posAt(t, to, index);
    Object.assign(t, ch); sortDb(); patchTask(t, ch); renderAll();
    if(to==='progress' && t.blocked) toast(`Задача заблокована: ${esc(t.blocked)}`, 'warn');
    else if(to==='done') toast(`<b>${t.id}</b> завершено`, 'ok');
    else toast(`<b>${t.id}</b> → ${ST[to].n}`, '', t.id);
  };
  if(to==='done'){
    const issues = [];
    if(from!=='review') issues.push('задача не проходила етап «Перевірка»');
    const ckLeft = t.checklist.length-ckDone(t); if(ckLeft) issues.push(`не виконано ${ckLeft} ${plural(ckLeft,'пункт','пункти','пунктів')} чекліста`);
    if(t.blocked) issues.push('задача заблокована');
    if(issues.length){ confirmBox({title:'Завершити задачу?', body:`<p style="margin:0 0 8px">Перед завершенням <b>${esc(t.id)}</b> варто перевірити:</p><ul style="margin:0;padding-left:18px;color:var(--ink2)">${issues.map(i=>`<li>${i}</li>`).join('')}</ul>`, ok:'Все одно завершити', onOk:go}); return false; }
  }
  go(); return true;
}
/* позиція між сусідніми видимими картками колонки */
function posAt(t, status, index){
  const vis = filtered().filter(x=>x.status===status && x!==t);
  const a = vis[index-1], b = vis[index];
  if(a && b) return (a.position+b.position)/2;
  return a ? a.position+1 : b ? b.position-1 : 0;
}

/* ------------------------------------------------------------------ */
/*  Рендер усього                                                      */
/* ------------------------------------------------------------------ */
function renderView(){
  const v = $('#view'); const sx = v.scrollLeft, sy = v.scrollTop;
  const colScroll = {}; v.querySelectorAll('.col-b').forEach(c=>colScroll[c.dataset.status]=c.scrollTop);
  const q0 = $('#qin'), qv = q0 && q0.dataset.status===S.quick ? q0.value : '', qFocus = !q0 || document.activeElement===q0;
  v.innerHTML = S.view==='board'?renderBoard(): S.view==='mine'?renderMine(): S.view==='sites'?renderSites(): renderTeam();
  v.scrollLeft = sx; v.scrollTop = sy;
  v.querySelectorAll('.col-b').forEach(c=>{ if(colScroll[c.dataset.status]) c.scrollTop = colScroll[c.dataset.status]; });
  const qi = $('#qin'); if(qi){ qi.value = qv; if(qFocus) qi.focus(); }
}
function renderFrame(){
  if(iso(new Date())!==TODAY) syncToday();
  document.body.classList.toggle('installer', !canManage());
  pruneZones(); renderSide(); renderViews(); renderBotNav(); renderFbar(); renderView(); if(sheetOpen()) renderSheet(); refreshPop();
}
function renderAll(){ renderFrame(); if(S.open||S.openSite) renderDrawer(); }
/* рендер після змін із бази: не перебиває набір тексту й перетягування */
const typingInDrawer = () => { const a = document.activeElement; return $('#drawer').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };
function renderRemote(){
  if(!S.me || document.body.classList.contains('signed-out')) return;
  if(!UM[S.me]) return showMessage('Профіль не знайдено', 'Ваш профіль видалено з команди. Зверніться до адміністратора.', 'Вийти', 'logout');
  if(S.drag){ S.stale = true; return; }
  if(S.quick && !canManage()) S.quick = null;
  if($('#view').contains(document.activeElement) && document.activeElement.tagName==='SELECT') return void setTimeout(renderRemote, 1000);
  renderFrame();
  if(!S.open && !S.openSite) return;
  if(typingInDrawer() && (S.openSite ? site(S.openSite) : task(S.open))) S.stale = true; else renderDrawer();
}
document.addEventListener('focusout', e=>{
  if(!e.target.closest || !e.target.closest('#drawer')) return;
  // порожню назву не зберігаємо — повертаємо попередню
  const el = e.target, o = el.dataset.f ? task(S.open) : el.dataset.s ? site(S.openSite) : null, f = el.dataset.f || el.dataset.s;
  if(o && ['title','n','blocked'].includes(f) && !el.value.trim()) el.value = o[f];
  if(el.dataset.z && !el.value.trim()){ const z = (site(S.openSite)||{zones:[]}).zones.find(z=>z.id===el.dataset.z); if(z) el.value = z.name; }
  if(el.dataset.z && TEXT[keyOf('sites',S.openSite)]) S.stale = true; // назва зони є і в групах задач нижче
  flushText();
  setTimeout(()=>{ if(S.stale && (S.open||S.openSite) && !typingInDrawer()) renderDrawer(); }, 300);
});
function openTask(id){ if(!task(id)) return; flushText(); S.open = id; S.openSite = null; renderDrawer(); }
function openSite(id){ if(!site(id)) return; flushText(); S.openSite = id; S.open = null; renderDrawer(); }
function closeDrawer(){ flushText(); S.open = null; S.openSite = null; const d = $('#drawer'); d.classList.remove('on'); d.setAttribute('aria-hidden','true'); d.dataset.key = ''; $('#scrim').classList.remove('on'); }

/* toast / confirm / popover */
function toast(html, kind='', openId){
  const el = document.createElement('div'); el.className = 'toast '+kind;
  el.innerHTML = (kind==='warn'?ic('alert'):kind==='ok'?ic('check'):ic('arrow'))+`<span>${html}</span>`+(openId?` <span class="link" data-act="open" data-id="${openId}">Відкрити</span>`:'');
  $('#toasts').appendChild(el); setTimeout(()=>{ el.style.transition='opacity .3s'; el.style.opacity='0'; setTimeout(()=>el.remove(),300); }, kind==='warn'?5200:3400);
}
let lastOnce = 0;
function toastOnce(msg){ if(Date.now()-lastOnce>30000){ lastOnce = Date.now(); toast(esc(msg),'warn'); } }
let CONF = null;
function confirmBox(o){
  CONF = o; const m = $('#modal');
  m.innerHTML = `<div class="modal sm" role="dialog"><div class="m-h"><h3>${o.title}</h3></div><div class="m-b" style="color:var(--ink2)">${o.body}${o.input?`<input class="box-inp" id="confIn" style="margin-top:10px" placeholder="${esc(o.input)}">`:''}</div><div class="m-f"><span class="spacer"></span><button class="btn btn-g" data-act="confNo">Скасувати</button><button class="btn ${o.danger?'btn-s btn-d':'btn-p'}" data-act="confYes">${o.ok}</button></div></div>`;
  m.classList.add('on'); setTimeout(()=>{ const i = $('#confIn'); i && i.focus(); }, 30);
}
function closeConf(){ const c = CONF; CONF = null; renderCreate(); if(c && c.onNo) c.onNo(); }
let POP = null;
function openPop(anchor, html, kind){
  const p = $('#pop'); p.innerHTML = html; p.hidden = false; POP = {anchor, kind};
  const r = anchor.getBoundingClientRect(); const w = Math.max(240, p.offsetWidth);
  p.style.left = Math.max(12, Math.min(r.left, innerWidth - w - 12))+'px';
  const top = r.bottom + 6; p.style.top = (top + p.offsetHeight > innerHeight - 10 ? Math.max(10, r.top - p.offsetHeight - 6) : top)+'px';
}
function closePop(){ $('#pop').hidden = true; POP = null; }
function refreshPop(){
  if(!POP) return; const p = $('#pop');
  if(POP.kind.startsWith('f:')) p.innerHTML = filterPop(POP.kind.slice(2));
  if(POP.kind.startsWith('z:')){ const h = zonePop(POP.kind.slice(2)); if(h) p.innerHTML = h; else closePop(); return; }
  if(POP.kind==='team'){ if(task(S.open)) p.innerHTML = teamPop(); else closePop(); }
}
const teamPop = () => pickPop('Призначити виконавців', task(S.open).team, 'teamToggle', '');
function pickPop(title, picked, act, id){ return `<div class="ph2">${title}</div>`+USERS.map(u=>`<div class="opt" data-act="${act}" data-v="${u.id}" data-id="${esc(id)}"><span class="cb ${picked.includes(u.id)?'on':''}">${ic('check')}</span>${av(u.id)}<span>${esc(u.n)}<br><span class="hint">${esc(u.r)}</span></span><small style="color:${load(u.id)>=CAPACITY?'var(--bad)':''}">${load(u.id)}/${CAPACITY}</small></div>`).join(''); }

/* мій профіль */
let PROF = null;
function profileModal(){
  const u = UM[S.me];
  PROF = {color:u.c};
  confirmBox({title:'Мій профіль', body:`<div class="fld"><label for="pfName">Ім’я та прізвище</label><input class="box-inp" id="pfName" maxlength="80" value="${esc(u.n)}"></div>
    <div class="fld"><span class="lbl">Колір</span><div class="swatches">${COLORS.map(c=>`<button class="${c===u.c?'on':''}" data-act="pfColor" data-v="${c}" style="background:${c}" aria-label="Колір ${c}"></button>`).join('')}</div></div>
    <div class="hint">${esc(u.email)} · ${esc(u.r)}</div>`, ok:'Зберегти', onOk:name=>{ if(name) updateProfile(S.me, {name, color:PROF.color}, 'Профіль збережено'); }, read:()=>$('#pfName').value.trim()});
}
async function updateProfile(id, patch, okMsg){
  const {data, error} = await sb.from('profiles').update(patch).eq('user_id', id).select();
  const err = error || (!data.length ? {code:'42501'} : null);
  try { await loadUsers(); } catch(e){}
  renderAll();
  toast(err ? esc(errText(err)) : okMsg, err?'warn':'ok');
}
function changeRole(id, role){
  const go = () => updateProfile(id, {app_role:role}, `${esc(UM[id].n)} — ${RL[role].n}`);
  if(id===S.me && role!=='admin') confirmBox({title:'Змінити власну роль?', body:'Ви більше не зможете призначати ролі. Повернути їх зможе лише інший адміністратор.', ok:'Змінити', danger:1, onOk:go, onNo:renderView});
  else go();
}

/* ------------------------------------------------------------------ */
/*  Події                                                              */
/* ------------------------------------------------------------------ */
const refilter = () => { renderSheet(); renderSide(); renderFbar(); renderView(); };
const flip = (arr, v) => { const i = arr.indexOf(v); i<0 ? arr.push(v) : arr.splice(i,1); };
document.addEventListener('click', e=>{
  const el = e.target.closest('[data-act]');
  if(POP && !e.target.closest('#pop') && (!el || !POP.anchor.contains(el))) closePop();
  if(!el) return;
  const a = el.dataset.act, v = el.dataset.v, id = el.dataset.id;
  const t = S.open ? task(S.open) : null;
  switch(a){
    // вхід
    case 'authMode': { const em = $('#auEmail').value; authMode = authMode==='in'?'up':'in'; showAuth(); $('#auEmail').value = em; break; }
    case 'toLogin': showAuth(); break;
    case 'retry': start(); break;
    case 'logout': closePop(); logout(); break;
    case 'meMenu': if(POP && POP.kind==='me'){ closePop(); break; } openPop(el, `<div class="ph2">${esc(UM[S.me].email)}</div><div class="opt" data-act="profile">${ic('user','sm')}Мій профіль</div><div class="opt" data-act="logout" style="color:var(--bad)">${ic('out','sm')}Вийти</div>`, 'me'); break;
    case 'profile': closePop(); profileModal(); break;
    case 'pfColor': PROF.color = v; document.querySelectorAll('.swatches button').forEach(b=>b.classList.toggle('on', b.dataset.v===v)); break;
    // навігація
    case 'view': S.view = v; S.quick = null; saveUi(); closePop(); closeSheet(); renderAll(); break;
    case 'create': closeSheet(); openCreate(); break;
    case 'filterSheet': openSheet(); break;
    case 'closeSheet': closeSheet(); break;
    case 'sToggle': flip(S.f[el.dataset.k], v); refilter(); break;
    case 'sDate': S.f.date = (S.f.date===v?'all':v); refilter(); break;
    case 'sBlocked': S.f.blocked = !S.f.blocked; refilter(); break;
    case 'sClear': S.f = noFilters(); refilter(); break;
    case 'open': if(S.drag || (S.dropAt && Date.now()-S.dropAt<220)) return; openTask(id); break;
    case 'closeDrawer': closeDrawer(); break;
    case 'openSite': openSite(id); break;
    case 'createAtSite': openCreate({site:id, zone_id:''}); break;
    case 'newSite':
      el.disabled = true;
      insertSite({n:'Новий об’єкт'}).then(sid=>{ renderAll(); openSite(sid); setTimeout(()=>{ const x = $('#drawer .ttl-in'); x && (x.focus(), x.select()); }, 50); }, err=>{ el.disabled = false; toast(esc(errText(err)),'warn'); });
      break;
    case 'delSite': { const s = site(S.openSite); confirmBox({title:'Видалити об’єкт?', body:`Об’єкт «${esc(s.n)}» буде видалено.`, ok:'Видалити', danger:1, onOk:()=>remove('sites', s.id, 'Об’єкт видалено')}); break; }
    // зони об'єкта
    case 'zToggle': { const s = site(S.openSite); if(s){ patchSite(s, {zonesOn:!s.zonesOn}); renderAll(); } break; }
    case 'zTpl': { const s = site(S.openSite); if(s) applyZoneTpl(s, v); break; }
    case 'zAdd': { const s = site(S.openSite); if(s) addZone(s); break; }
    case 'zDel': { const s = site(S.openSite), z = s && s.zones.find(z=>z.id===v); if(!z) break;
      const go = () => { patchSite(s, {zones:s.zones.filter(x=>x.id!==v)}); renderAll(); }, n = count(t=>t.zone_id===v);
      if(n) confirmBox({title:'Видалити зону?', body:`«${esc(z.name)}»: ${n} ${plural(n,'задача залишиться','задачі залишаться','задач залишаться')} на об’єкті без зони.`, ok:'Видалити', danger:1, onOk:go}); else go(); break; }
    case 'zTeam': if(POP && POP.kind==='z:'+v){ closePop(); break; } openPop(el, zonePop(v), 'z:'+v); break;
    case 'zTeamToggle': { const s = site(S.openSite); if(!s) break;
      patchSite(s, {zones:s.zones.map(z=>{ if(z.id!==id) return z; const team = zoneTeam(z); flip(team, v); return {...z, team}; })}); renderAll();
      if(POP) POP.anchor = document.querySelector(`[data-act="zTeam"][data-v="${CSS.escape(id)}"]`); refreshPop(); break; }
    // фільтри
    case 'fpop': if(POP && POP.anchor===el){ closePop(); break; } openPop(el, filterPop(el.dataset.k), 'f:'+el.dataset.k); break;
    case 'ftoggle': { const k = el.dataset.k; flip(S.f[k], v); renderSide(); renderFbar(); renderView(); POP.anchor = document.querySelector(`[data-act="fpop"][data-k="${k}"]`); refreshPop(); break; }
    case 'fclear': S.f[el.dataset.k] = []; closePop(); renderAll(); break;
    case 'fdate': S.f.date = v; closePop(); renderAll(); break;
    case 'toggleBlocked': S.f.blocked = !S.f.blocked; renderAll(); break;
    case 'clearF': S.f = noFilters(); S.q=''; $('#q').value=''; renderAll(); break;
    case 'userF': S.f.users = (S.f.users.length===1 && S.f.users[0]===v && !el.dataset.go) ? [] : [v]; if(el.dataset.go){ S.view = el.dataset.go; saveUi(); } renderAll(); break;
    // дошка
    case 'quick': S.quick = v; renderView(); break;
    case 'grp': S.closed[v] = !S.closed[v]; renderView(); break;
    // панель задачі
    case 'advance': if(t) setStatus(t, STATUSES[STATUSES.findIndex(s=>s.k===t.status)+1].k); break;
    case 'toggleBlock': if(!t) break;
      if(t.blocked){ setTask(t, {blocked:null}); toast(`<b>${t.id}</b> розблоковано`,'ok'); }
      else confirmBox({title:'Заблокувати задачу', body:'Вкажіть причину — її побачить уся команда на картці.', input:'Напр. «Немає доступу до даху — чекаємо ключ від ОСББ»', ok:'Заблокувати', danger:1, read:()=>$('#confIn').value.trim(), onOk:r=>setTask(t, {blocked:r||'Причину не вказано'})});
      break;
    case 'delTask': if(t) confirmBox({title:`Видалити ${t.id}?`, body:`Задачу «${esc(t.title)}» буде видалено разом із чеклістом і коментарями.`, ok:'Видалити', danger:1, onOk:()=>remove('tasks', t.id, 'Задачу видалено')}); break;
    case 'ck': { const c = t && t.checklist.find(c=>c.id===v); if(!c) break; const on = c.d = !c.d; send('tasks', t.id, ()=>sb.rpc('toggle_check', {p_id:t.id, p_item:v, p_done:on})); renderAll(); break; }
    case 'ckDel': if(t) setTask(t, {checklist:t.checklist.filter(c=>c.id!==v)}); break;
    case 'ckAdd': { const n = $('#ckIn').value.trim(); if(!t || !n) break; $('#ckIn').value = ''; setTask(t, {checklist:[...t.checklist, {id:uid(), t:n, d:false}]}); $('#ckIn').focus(); break; }
    case 'ctype': S.ctype = v; renderDrawer(); $('#cmtIn').focus(); break;
    case 'cmtSend': sendComment(); break;
    case 'teamPop': openPop(el, teamPop(), 'team'); break;
    case 'teamToggle': { if(!t) break; const team = t.team.filter(x=>UM[x]); flip(team, v); setTask(t, {team}); if(POP) POP.anchor = document.querySelector('[data-act="teamPop"]'); refreshPop(); break; }
    case 'teamRm': if(t) setTask(t, {team:t.team.filter(x=>x!==v)}); break;
    // вікно створення
    case 'closeModal': DR = null; renderCreate(); break;
    case 'createSubmit': submitCreate(); break;
    case 'dPrio': DR.prio = v; renderCreate(); break;
    case 'dTeam': flip(DR.team, v); renderCreate(); break;
    case 'acc': DR.open[v] = !DR.open[v]; renderCreate(); break;
    case 'dCkAdd': { const n = $('#dCkIn').value.trim(); if(n){ DR.checklist.push({t:n}); renderCreate(); $('#dCkIn').focus(); } break; }
    case 'dCkDel': DR.checklist.splice(+v,1); renderCreate(); break;
    case 'confYes': { const c = CONF; if(!c) break; const val = c.read ? c.read() : undefined; CONF = null; renderCreate(); c.onOk(val); break; }
    case 'confNo': closeConf(); break;
  }
});
$('#modal').addEventListener('mousedown', e=>{ if(e.target.id==='modal' && CONF) closeConf(); });

async function remove(tb, id, msg){
  closeDrawer();
  if(PEND[keyOf(tb,id)]) await PEND[keyOf(tb,id)].chain;
  const {data, error} = await sb.from(tb).delete().eq('id', id).select('id');
  if(error || !data.length) return toast(esc(errText(error||{code:'42501'})), 'warn');
  dropRow(tb, id); renderAll(); toast(msg);
}
function sendComment(){
  const t = task(S.open), box = $('#cmtIn'), text = box ? box.value.trim() : ''; if(!t || !text) return;
  const type = S.ctype, id = t.id;
  t.comments = [...t.comments, {id:uid(), type, u:S.me, text, ts:new Date().toISOString()}];
  box.value = ''; renderAll();
  send('tasks', id, ()=>sb.rpc('add_comment', {p_id:id, p_text:text, p_type:type}), ()=>{
    const b = $('#cmtIn'); if(S.open===id && b && !b.value) b.value = text; // не губимо текст, якщо не надіслалось
    return false;
  });
}

/* поля в панелі задачі / об'єкта / формі */
document.addEventListener('input', e=>{
  const el = e.target;
  if(el.id==='q'){ S.q = el.value; renderFbar(); renderView(); return; }
  if(el.matches('textarea.ta, textarea.ttl-in')){ el.style.height='auto'; el.style.height=el.scrollHeight+'px'; }
  const f = el.dataset.f, s = el.dataset.s;
  if(f && el.tagName==='TEXTAREA' && task(S.open)){
    const v = f==='title' ? el.value.replace(/\n/g,' ') : el.value;
    if((f==='title'||f==='blocked') && !v.trim()) return;
    task(S.open)[f] = v; queueText('tasks', S.open, {[f]:v}); debRender(); return;
  }
  if(s && site(S.openSite)){
    const v = s==='n' ? el.value.replace(/\n/g,' ') : el.value;
    if(s==='n' && !v.trim()) return;
    site(S.openSite)[s] = v; queueText('sites', S.openSite, {[s]:v}); debRender(); return;
  }
  if(el.dataset.z && site(S.openSite)){
    if(!el.value.trim()) return;
    const o = site(S.openSite); o.zones = o.zones.map(z=>z.id===el.dataset.z ? {...z, name:el.value} : z);
    queueText('sites', o.id, {zones:o.zones}); debRender(); return;
  }
  if(DR){
    if(el.dataset.d && el.tagName!=='SELECT') DR[el.dataset.d] = el.value;
    if(el.dataset.ns) DR.newSite[el.dataset.ns] = el.value;
  }
});
let _deb; function debRender(){ clearTimeout(_deb); _deb = setTimeout(()=>{ if(S.me && !S.drag){ renderSide(); renderFbar(); renderView(); } }, 250); }

document.addEventListener('change', e=>{
  const el = e.target; const t = S.open ? task(S.open) : null;
  if(el.dataset.role){ changeRole(el.dataset.role, el.value); return; }
  if(el.dataset.f && t && el.tagName!=='TEXTAREA'){
    const k = el.dataset.f, v = el.value;
    if(k==='status'){ if(!setStatus(t, v)) el.value = t.status; return; }
    if(k==='start' || k==='due'){
      if(v && v<'2000-01-01') return; // рік ще набирається
      if(v===t[k]) return;
      t[k] = v; S.stale = true; patchTask(t, {[k]:v}); renderFrame(); return; // панель оновиться після виходу з поля
    }
    if(k==='site') setTask(t, {site:v, zone_id:''}, {site_id:v, zone_id:''});
    else if(['prio','cat','owner','zone_id'].includes(k)) setTask(t, {[k]:v});
    return;
  }
  if(DR && el.dataset.d && el.tagName==='SELECT'){
    if(el.dataset.d==='site' && el.value==='__new'){ DR.newSite = {n:'',adr:'',client:'',phone:''}; DR.site=''; DR.zone_id=''; renderCreate(); document.querySelector('[data-ns="n"]').focus(); return; }
    DR[el.dataset.d] = el.value; if(el.dataset.d==='site'){ DR.newSite = null; DR.zone_id = ''; }
    renderCreate();
  }
});

document.addEventListener('keydown', e=>{
  const el = e.target;
  if(!S.me || document.body.classList.contains('signed-out')) return;
  if(el.id==='qin'){
    if(e.key==='Enter' && el.value.trim()){
      e.preventDefault();
      const st = el.dataset.status, idea = st==='idea', title = el.value.trim(), open = e.shiftKey;
      el.value = ''; if(open){ S.quick = null; renderView(); }
      insertTask({title, status:st, cat:onlyFilter('cats','other'), ...fromFilters(), owner:idea?'':S.me, start:idea?'':D(1), due:idea?'':D(3)})
        .then(t=>{ renderAll(); if(open) openTask(t.id); }, err=>{ const q = $('#qin'); if(q && !q.value) q.value = title; toast(esc(errText(err)),'warn'); });
      return;
    }
    if(e.key==='Escape'){ S.quick = null; renderView(); }
    return;
  }
  const enter = {ckIn:'ckAdd', dCkIn:'dCkAdd', confIn:'confYes', pfName:'confYes'}[el.id];
  if(enter && e.key==='Enter'){ e.preventDefault(); if(DR && (e.ctrlKey||e.metaKey)) submitCreate(); else document.querySelector(`[data-act="${enter}"]`).click(); return; }
  if(el.id==='cmtIn' && e.key==='Enter' && (e.ctrlKey||e.metaKey)){ e.preventDefault(); sendComment(); return; }
  if((el.classList.contains('ttl-in') || el.dataset.z) && e.key==='Enter'){ e.preventDefault(); el.blur(); return; }
  if(DR && !CONF && e.key==='Enter' && (e.ctrlKey||e.metaKey)){ e.preventDefault(); submitCreate(); return; }
  if(DR && el.id==='crTitle' && e.key==='Enter'){ e.preventDefault(); return; }
  if(e.key==='Escape'){
    if(POP) return closePop();
    if(sheetOpen()) return closeSheet();
    if(CONF) return closeConf();
    if(DR){ DR = null; renderCreate(); return; }
    if(S.open||S.openSite) return closeDrawer();
    if(S.quick){ S.quick=null; renderView(); }
    if(el.id==='q' && el.value){ el.value=''; S.q=''; renderFbar(); renderView(); }
    return;
  }
  const typing = /INPUT|TEXTAREA|SELECT/.test(el.tagName);
  if(!typing && e.key==='/'){ e.preventDefault(); $('#q').focus(); }
  if(!typing && (e.key==='n'||e.key==='т') && !e.ctrlKey && !e.metaKey && !DR && !CONF){ e.preventDefault(); openCreate(); }
});

/* ------------------------------------------------------------------ */
/*  Drag & Drop                                                        */
/* ------------------------------------------------------------------ */
const ph = document.createElement('div'); ph.className = 'ph';
function cleanupDrag(){
  document.querySelectorAll('.drag').forEach(x=>x.classList.remove('drag'));
  document.querySelectorAll('.col.over').forEach(x=>x.classList.remove('over'));
  ph.remove(); S.drag = null;
}
function endDrag(){ const was = S.drag; cleanupDrag(); if(was){ S.dropAt = Date.now(); renderRemote(); } }
// Safety net: a fresh press always starts clean, so a drag whose `dragend`
// never fired (interrupted / cancelled / touch) can't wedge card opening.
document.addEventListener('pointerdown', ()=>{ if(S.drag) cleanupDrag(); }, true);
document.addEventListener('dragstart', e=>{
  const g = e.target.closest && e.target.closest('.grip');
  if(g){
    const r = g.closest('.urow'); S.drag = 'zone:'+r.dataset.zrow; r.classList.add('drag');
    e.dataTransfer.effectAllowed = 'move'; try{ e.dataTransfer.setData('text/plain', S.drag); e.dataTransfer.setDragImage(r, 12, 18); }catch(_){}
    closePop(); return;
  }
  const c = e.target.closest && e.target.closest('.card'); if(!c) return;
  S.drag = c.dataset.id; c.classList.add('drag');
  e.dataTransfer.effectAllowed = 'move'; try{ e.dataTransfer.setData('text/plain', S.drag); }catch(_){}
  closePop();
});
document.addEventListener('dragend', endDrag);
document.addEventListener('dragover', e=>{
  if(!S.drag) return;
  if(S.drag.startsWith('zone:')){
    const zl = e.target.closest('#zoneList'); if(!zl) return;
    e.preventDefault();
    const before = [...zl.querySelectorAll('.urow:not(.drag)')].find(r=>{ const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height/2; });
    zl.insertBefore(ph, before||null); return;
  }
  const col = e.target.closest('.col'); if(!col) return;
  e.preventDefault();
  document.querySelectorAll('.col.over').forEach(x=>x!==col&&x.classList.remove('over')); col.classList.add('over');
  const body = col.querySelector('.col-b');
  const cards = [...body.querySelectorAll('.card:not(.drag)')];
  let before = null; for(const c of cards){ const r = c.getBoundingClientRect(); if(e.clientY < r.top + r.height/2){ before = c; break; } }
  const empty = body.querySelector('.empty-col'); if(empty) empty.style.display='none';
  if(before) body.insertBefore(ph, before); else body.appendChild(ph);
});
document.addEventListener('drop', e=>{
  if(!S.drag) return;
  if(S.drag.startsWith('zone:')){
    const s = site(S.openSite), zl = e.target.closest('#zoneList'); if(!s || !zl) return;
    e.preventDefault();
    const zid = S.drag.slice(5), z = s.zones.find(z=>z.id===zid), idx = [...zl.querySelectorAll('.urow:not(.drag), .ph')].indexOf(ph);
    cleanupDrag(); if(!z || idx<0) return;
    const zones = s.zones.filter(x=>x!==z); zones.splice(idx, 0, z);
    patchSite(s, {zones}); renderAll(); return;
  }
  const t = task(S.drag), col = e.target.closest('.col'); if(!t || !col) return;
  e.preventDefault();
  const st = col.dataset.status;
  const idx = Math.max(0, [...col.querySelectorAll('.card:not(.drag), .ph')].indexOf(ph));
  cleanupDrag(); S.dropAt = Date.now();
  if(st===t.status){ t.position = posAt(t, st, idx); sortDb(); patchTask(t, {position:t.position}); renderView(); }
  else if(!setStatus(t, st, idx)) renderView();
});
window.addEventListener('resize', closePop);
$('#view').addEventListener('scroll', closePop, {passive:true});

/* ------------------------------------------------------------------ */
/*  Запуск                                                             */
/* ------------------------------------------------------------------ */
async function boot(){
  let lib = null;
  for(const url of SUPABASE_JS){ try { lib = await import(url); break; } catch(e){} }
  if(!lib) return showMessage('Не вдалося завантажити застосунок', 'Перевірте інтернет і оновіть сторінку.');
  sb = lib.createClient(SUPABASE_URL, SUPABASE_KEY);
  // виклики до бази всередині цього колбека блокують клієнт, тому setTimeout
  sb.auth.onAuthStateChange((ev, session)=>{ setTimeout(()=>onSession(session), 0); });
}
boot();
