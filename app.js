// =====================================================================
//  Crew – gemeinsam Reisen, Events & Partys planen
//  Vanilla JS + Supabase (Auth, Postgres, Realtime). Kein Build-Schritt.
// =====================================================================
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const configured = !SUPABASE_URL.includes('DEIN-PROJEKT') && !SUPABASE_ANON_KEY.startsWith('DEIN');
const sb = configured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true } })
  : null;

// ---------------------------------------------------------------------
//  Konstanten
// ---------------------------------------------------------------------
const KINDS = { trip: ['✈️', 'Reise'], event: ['📅', 'Event'], party: ['🎉', 'Party'] };
const KIND_EMOJIS = {
  trip: ['✈️', '🏝️', '🏔️', '🌍', '🏙️', '🚗', '⛵', '🎿'],
  event: ['📅', '🎂', '💍', '🎄', '🎤', '🏟️', '🍽️', '🎓'],
  party: ['🎉', '🥳', '🍾', '🎆', '🪩', '🍻', '🎂', '🔥'],
};
const TYPES = {
  flight: { e: '✈️', n: 'Flug', ref: 'Flugnummer', refPh: 'z. B. OS 123', start: 'Abflug', end: 'Landung', loc: 'Ankunftsort', locPh: 'z. B. VIE, Madrid T4', titlePh: 'z. B. Wien → Madrid' },
  train: { e: '🚆', n: 'Zug', ref: 'Zug / Buchungscode', refPh: 'z. B. RJX 762', start: 'Abfahrt', end: 'Ankunft', loc: 'Ankunftsbahnhof', locPh: 'z. B. Wien Hbf', titlePh: 'z. B. Salzburg → Wien' },
  car: { e: '🚗', n: 'Auto', ref: 'Kennzeichen / Info', refPh: 'optional', start: 'Abfahrt', end: 'Ankunft', loc: 'Ziel', locPh: 'Adresse', titlePh: 'z. B. Fahrgemeinschaft ab Linz' },
  bus: { e: '🚌', n: 'Bus', ref: 'Linie / Buchung', refPh: 'z. B. Flixbus', start: 'Abfahrt', end: 'Ankunft', loc: 'Ankunftsort', locPh: 'z. B. Erdberg', titlePh: 'z. B. Graz → Wien' },
  hotel: { e: '🏨', n: 'Hotel', ref: 'Buchungsnummer', refPh: 'optional', start: 'Check-in', end: 'Check-out', loc: 'Adresse', locPh: 'Straße, Ort', titlePh: 'z. B. Hotel Riu Plaza' },
  stay: { e: '🏠', n: 'Unterkunft', ref: 'Buchung / Code', refPh: 'z. B. Airbnb, Türcode', start: 'Von', end: 'Bis', loc: 'Adresse', locPh: 'Straße, Ort', titlePh: 'z. B. Airbnb Malasaña' },
  event: { e: '📍', n: 'Termin', ref: 'Reservierung', refPh: 'optional', start: 'Beginn', end: 'Ende', loc: 'Ort', locPh: 'Adresse / Lokal', titlePh: 'z. B. Dinner bei Botín' },
  other: { e: '📌', n: 'Sonstiges', ref: 'Referenz', refPh: 'optional', start: 'Start', end: 'Ende', loc: 'Ort', locPh: 'optional', titlePh: 'Titel' },
};
const LAYOUTS = {
  travel: { e: '🧳', n: 'Reise-Einträge', d: 'Flüge, Züge, Hotels: mit Zeiten, Flugnummer & Ort' },
  allocation: { e: '🛏️', n: 'Verteilung', d: 'Gastgeber/Zimmer mit Plätzen, Leute zuteilen (z. B. Schlafplätze)' },
  list: { e: '✅', n: 'Liste', d: 'Wer übernimmt was, zum Abhaken (z. B. Getränke, Deko)' },
};
const CAT_EMOJIS = ['🛬', '🛫', '🏨', '🛏️', '🧭', '🚗', '🍾', '🎒', '🍽️', '🎟️', '🎁', '📝', '🏠', '👨‍👩‍👧', '💶', '📸'];

// ---------------------------------------------------------------------
//  State & Helfer
// ---------------------------------------------------------------------
const S = {
  session: null, profile: null, plans: [],
  plan: null, members: [], profiles: {}, guests: [], cats: [], items: [],
  channel: null, channelPlan: null, render: null, authMode: 'login', recovery: false,
};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const chk = ({ data, error }) => { if (error) throw error; return data; };
const uid = () => S.session?.user?.id;
const meKey = () => 'u:' + uid();
const isOwner = () => S.plan && S.plan.owner_id === uid();
const nn = (v) => (v === '' || v === undefined ? null : v);

function go(path) {
  if (location.hash === '#' + path) router();
  else location.hash = path;
}

let toastTimer;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast' + (err ? ' err' : '')), 2600);
}
const fail = (e) => { console.error(e); toast(e?.message || 'Etwas ist schiefgelaufen', true); };

// --- Datum & Zeit ----------------------------------------------------
const tsNorm = (s) => { s = String(s).replace(' ', 'T'); if (s.length === 16) s += ':00'; return s.slice(0, 19); };
const parseTs = (s) => (s ? new Date(tsNorm(s)) : null);
const parseDate = (s) => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const toInput = (s) => (s ? tsNorm(s).slice(0, 16) : '');
const fTime = (d) => d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
const fDayShort = (d) => d.toLocaleDateString('de-AT', { weekday: 'short', day: 'numeric', month: 'short' });
const fDayLong = (d) => d.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
const sameDay = (a, b) => a.toDateString() === b.toDateString();

function fRange(it) {
  const a = parseTs(it.start_at), b = parseTs(it.end_at);
  if (!a && !b) return '';
  if (a && !b) return `${fDayShort(a)} · ${fTime(a)}`;
  if (!a && b) return `bis ${fDayShort(b)} · ${fTime(b)}`;
  if (sameDay(a, b)) return `${fDayShort(a)} · ${fTime(a)} – ${fTime(b)}`;
  return `${fDayShort(a)} ${fTime(a)} → ${fDayShort(b)} ${fTime(b)}`;
}
function planDates(p) {
  const a = parseDate(p.start_date), b = parseDate(p.end_date);
  const o = { day: 'numeric', month: 'short' };
  if (a && b && !sameDay(a, b)) return `${a.toLocaleDateString('de-AT', o)} – ${b.toLocaleDateString('de-AT', { ...o, year: 'numeric' })}`;
  if (a) return a.toLocaleDateString('de-AT', { ...o, year: 'numeric' });
  return 'Datum offen';
}
function countdown(p) {
  const a = parseDate(p.start_date); if (!a) return null;
  const b = parseDate(p.end_date) || a;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((a - today) / 864e5);
  if (days > 1) return { t: `Noch ${days} Tage`, past: false };
  if (days === 1) return { t: 'Morgen geht’s los!', past: false };
  if (today <= b) return { t: 'Läuft gerade 🎉', past: false };
  return { t: 'Vorbei', past: true };
}

// --- Personen --------------------------------------------------------
function people() {
  const mem = S.members.map((m) => ({
    key: 'u:' + m.user_id, uid: m.user_id, guest: false, role: m.role,
    name: S.profiles[m.user_id]?.display_name || 'Unbekannt',
  }));
  const gs = S.guests.map((g) => ({ key: 'g:' + g.id, id: g.id, guest: true, name: g.name, note: g.note }));
  return [...mem.sort((a, b) => (a.key === meKey() ? -1 : b.key === meKey() ? 1 : a.name.localeCompare(b.name))), ...gs];
}
const personByKey = (k) => people().find((p) => p.key === k);
const personName = (k) => personByKey(k)?.name || '(entfernt)';
const hue = (k) => { let h = 0; for (const c of String(k)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const initials = (n) => String(n).trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
function avatar(k, cls = '') {
  const p = personByKey(k);
  const name = p?.name || '?';
  return `<span class="av ${cls} ${p?.guest ? 'guest' : ''}" style="--h:${hue(k)}" title="${esc(name)}">${esc(initials(name))}</span>`;
}
const personChip = (k) => `<span class="chip">${avatar(k)}${esc(personName(k))}${k === meKey() ? ' <span class="muted">(du)</span>' : ''}</span>`;
function avStack(keys, max = 6) {
  const shown = keys.slice(0, max).map((k) => avatar(k)).join('');
  const more = keys.length > max ? `<span class="av" style="--h:0;filter:grayscale(1)">+${keys.length - max}</span>` : '';
  return `<div class="av-stack">${shown}${more}</div>`;
}

// --- Links ------------------------------------------------------------
const mapsUrl = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const flightUrl = (r) => `https://www.flightradar24.com/data/flights/${encodeURIComponent(r.replace(/\s+/g, '').toLowerCase())}`;
const inviteUrl = () => `${location.origin}${location.pathname}#/join/${S.plan.invite_code}`;

// ---------------------------------------------------------------------
//  Daten laden
// ---------------------------------------------------------------------
async function loadProfile() {
  S.profile = chk(await sb.from('profiles').select('*').eq('id', uid()).maybeSingle()) || { id: uid(), display_name: S.session.user.email };
}
async function loadPlans() {
  S.plans = chk(await sb.from('plans').select('*').order('start_date', { ascending: true, nullsFirst: false }));
}
async function loadPlan(id) {
  const plan = chk(await sb.from('plans').select('*').eq('id', id).maybeSingle());
  if (!plan) { S.plan = null; return; }
  const [members, guests, cats, items] = (await Promise.all([
    sb.from('plan_members').select('*').eq('plan_id', id),
    sb.from('guests').select('*').eq('plan_id', id).order('created_at'),
    sb.from('categories').select('*').eq('plan_id', id).order('sort').order('created_at'),
    sb.from('items').select('*').eq('plan_id', id),
  ])).map(chk);
  const ids = members.map((m) => m.user_id);
  const profs = ids.length ? chk(await sb.from('profiles').select('*').in('id', ids)) : [];
  Object.assign(S, { plan, members, guests, cats, items, profiles: Object.fromEntries(profs.map((p) => [p.id, p])) });
  items.forEach((i) => (i.people = i.people || []));
  subscribe(id);
}
async function refresh() {
  if (S.plan) await loadPlan(S.plan.id);
  S.render?.();
}

let reloadTimer;
function subscribe(id) {
  if (S.channelPlan === id) return;
  if (S.channel) sb.removeChannel(S.channel);
  S.channelPlan = id;
  S.channel = sb.channel('plan-' + id)
    .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
      const pid = payload.new?.plan_id ?? payload.old?.plan_id ?? payload.new?.id;
      if (pid && pid !== S.plan?.id) return;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => { if (S.plan?.id === id) refresh().catch(() => {}); }, 400);
    })
    .subscribe();
}
function unsubscribe() {
  if (S.channel) sb.removeChannel(S.channel);
  S.channel = null; S.channelPlan = null;
}

// ---------------------------------------------------------------------
//  Router
// ---------------------------------------------------------------------
async function router() {
  closeSheet(true);
  window.scrollTo(0, 0);
  if (!configured) return renderSetup();
  if (S.recovery) return renderAuth('recovery');

  const path = location.hash.replace(/^#/, '') || '/';
  const seg = path.split('/').filter(Boolean);
  if (seg[0] === 'join' && seg[1]) localStorage.setItem('crew.pendingJoin', seg[1]);
  if (!S.session) return renderAuth(S.authMode);

  const pending = localStorage.getItem('crew.pendingJoin');
  if (pending) {
    localStorage.removeItem('crew.pendingJoin');
    try {
      const pid = chk(await sb.rpc('join_plan', { p_code: pending }));
      toast('Du bist dabei! 🎉');
      return go('/p/' + pid);
    } catch (e) { fail(e); return go('/'); }
  }

  try {
    if (!seg.length) { unsubscribe(); S.plan = null; return await renderHome(); }
    if (seg[0] === 'me') return renderMe();
    if (seg[0] === 'p' && seg[1]) {
      if (S.plan?.id !== seg[1]) { showLoading(); await loadPlan(seg[1]); }
      if (!S.plan) { toast('Plan nicht gefunden', true); return go('/'); }
      if (seg[2] === 'c') return renderCategory(seg[3]);
      const views = { timeline: renderTimeline, people: renderPeople, more: renderSettings };
      return (views[seg[2]] || renderOverview)();
    }
    go('/');
  } catch (e) { fail(e); }
}
const showLoading = () => { $('#view').innerHTML = '<div class="spinner"></div>'; $('#tabbar-root').innerHTML = ''; };
function show(html, tabs = '') {
  $('#view').innerHTML = html;
  $('#tabbar-root').innerHTML = tabs;
}

// ---------------------------------------------------------------------
//  Setup / Auth
// ---------------------------------------------------------------------
function renderSetup() {
  show(`<div class="auth-wrap">
    <div class="brand"><span class="logo">👥</span> Crew</div>
    <div class="auth-hero"><h1>Fast geschafft ⚙️</h1>
      <p>Trag in <b>config.js</b> deine Supabase-URL und den anon Key ein (siehe README) und lade die Seite neu.</p></div>
  </div>`);
}

function renderAuth(mode = 'login') {
  S.authMode = mode; S.render = () => renderAuth(mode);
  const titles = {
    login: ['Willkommen zurück', 'Melde dich an, um deine Pläne zu sehen.'],
    register: ['Account anlegen', 'Ein Account pro Person, damit jeder seine Reise selbst eintragen kann.'],
    forgot: ['Passwort vergessen', 'Wir schicken dir einen Link zum Zurücksetzen.'],
    recovery: ['Neues Passwort', 'Wähle ein neues Passwort für deinen Account.'],
  };
  const joining = localStorage.getItem('crew.pendingJoin');
  show(`<div class="auth-wrap">
    <div class="brand"><span class="logo">👥</span> Crew</div>
    <div class="auth-hero">
      <div class="floating-emojis">✈️🏨🎉🛏️🍾</div>
      <h1>${titles[mode][0]}</h1><p>${titles[mode][1]}</p>
      ${joining ? '<div class="hint accent" style="margin-top:16px"><span class="h-emoji">💌</span><div>Du wurdest zu einem Plan eingeladen. Melde dich an oder leg einen Account an, dann bist du automatisch dabei.</div></div>' : ''}
    </div>
    <form class="card" data-form="auth" data-mode="${mode}" style="padding:20px">
      ${mode === 'register' ? '<label class="f"><span>Name</span><input class="input" name="name" required autocomplete="name" placeholder="Wie dich die anderen sehen"></label>' : ''}
      ${mode !== 'recovery' ? '<label class="f"><span>E-Mail</span><input class="input" name="email" type="email" required autocomplete="email" placeholder="du@beispiel.at"></label>' : ''}
      ${mode !== 'forgot' ? `<label class="f"><span>Passwort</span><input class="input" name="password" type="password" required minlength="8" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" placeholder="mind. 8 Zeichen"></label>` : ''}
      <button class="btn block" style="margin-top:20px">${{ login: 'Anmelden', register: 'Account erstellen', forgot: 'Link senden', recovery: 'Passwort speichern' }[mode]}</button>
      <div class="auth-msg small" style="margin-top:12px"></div>
    </form>
    <div style="text-align:center;margin-top:18px" class="small">
      ${mode === 'login' ? `Neu hier? <button class="link-btn" data-act="auth-mode" data-mode="register">Account anlegen</button><br><br><button class="link-btn" data-act="auth-mode" data-mode="forgot" style="color:var(--muted)">Passwort vergessen?</button>` : ''}
      ${mode === 'register' || mode === 'forgot' ? `Schon einen Account? <button class="link-btn" data-act="auth-mode" data-mode="login">Anmelden</button>` : ''}
    </div>
  </div>`);
}

const redirectUrl = () => location.origin + location.pathname;

// ---------------------------------------------------------------------
//  Startseite
// ---------------------------------------------------------------------
async function renderHome() {
  S.render = renderHome;
  if (!S.profile) await loadProfile();
  await loadPlans();
  const upcoming = S.plans.filter((p) => !countdown(p)?.past);
  const past = S.plans.filter((p) => countdown(p)?.past);
  const card = (p) => {
    const c = countdown(p);
    return `<a class="card tap plan-card ${c?.past ? 'past' : ''}" href="#/p/${p.id}" style="text-decoration:none">
      <div class="badge-emoji ${p.kind}">${esc(p.emoji)}</div>
      <div class="grow">
        <h3>${esc(p.title)}</h3>
        <div class="small muted">${esc(planDates(p))}${p.location ? ' · ' + esc(p.location) : ''}</div>
        ${c && !c.past ? `<div class="chip accent tiny" style="margin-top:6px">${esc(c.t)}</div>` : ''}
      </div>
      <div class="muted">›</div>
    </a>`;
  };
  const name = S.profile?.display_name?.split(' ')[0] || '';
  show(`
    <div class="topbar">
      <div class="brand grow"><span class="logo">👥</span> Crew</div>
      <a class="icon-btn" href="#/me" style="text-decoration:none" title="Profil">${avatar(meKey())}</a>
    </div>
    <h1 style="margin-top:12px">Hallo ${esc(name)} 👋</h1>
    <p class="muted" style="margin:6px 0 18px">Was planen wir als Nächstes?</p>
    <div class="row">
      <button class="btn grow" data-act="new-plan">＋ Neuer Plan</button>
      <button class="btn ghost" data-act="join-code">🔗 Code</button>
    </div>
    <div class="section">
      ${upcoming.length ? `<div class="section-head"><h2>Anstehend</h2></div>${upcoming.map(card).join('')}` : `
        <div class="card empty"><div class="e-emoji">🗺️</div><b>Noch keine Pläne</b><br><span class="small">Leg einen Plan an oder tritt über einen Einladungslink bei.</span></div>`}
    </div>
    ${past.length ? `<div class="section"><div class="section-head"><h2>Vergangen</h2></div>${past.map(card).join('')}</div>` : ''}
  `);
}

// ---------------------------------------------------------------------
//  Plan: Übersicht
// ---------------------------------------------------------------------
function tabbar(active) {
  const id = S.plan.id;
  const t = (key, href, ico, label) => `<a href="#/p/${id}${href}" class="${active === key ? 'on' : ''}"><span class="ti">${ico}</span>${label}</a>`;
  return `<nav class="tabbar">
    ${t('overview', '', '🏠', 'Übersicht')}
    ${t('timeline', '/timeline', '🗓️', 'Zeitplan')}
    <button class="fab" data-act="quick-add" aria-label="Eintragen">＋</button>
    ${t('people', '/people', '👥', 'Leute')}
    ${t('more', '/more', '⚙️', 'Mehr')}
  </nav>`;
}
function planTopbar(title = '', back = '#/') {
  return `<div class="topbar">
    <a class="icon-btn" href="${back}" style="text-decoration:none" aria-label="Zurück">‹</a>
    <div class="title">${esc(title)}</div>
  </div>`;
}

function catStats(c) {
  const its = S.items.filter((i) => i.category_id === c.id);
  if (c.layout === 'allocation') {
    const assigned = new Set(its.flatMap((i) => i.people));
    const total = people().length;
    const placed = people().filter((p) => assigned.has(p.key)).length;
    const cap = its.reduce((s, i) => s + (i.capacity || 0), 0);
    return { its, placed, total, cap, unassigned: people().filter((p) => !assigned.has(p.key)), sub: `${placed}/${total} zugeteilt · ${its.length} Orte` };
  }
  if (c.layout === 'list') {
    const done = its.filter((i) => i.done).length;
    const open = its.filter((i) => !i.people.length && !i.done).length;
    return { its, sub: its.length ? `${done}/${its.length} erledigt${open ? ` · ${open} offen` : ''}` : 'Noch leer' };
  }
  const who = new Set(its.flatMap((i) => i.people));
  return { its, sub: its.length ? `${its.length} Einträge · ${who.size} Pers.` : 'Noch leer' };
}

function rideShares() {
  const cands = S.items
    .filter((i) => ['flight', 'train', 'bus'].includes(i.type) && (i.end_at || i.start_at) && i.location && i.people.length)
    .map((i) => ({ i, t: parseTs(i.end_at || i.start_at), loc: i.location.trim().toLowerCase() }))
    .sort((a, b) => a.t - b.t);
  const groups = [];
  for (const c of cands) {
    const g = groups.find((g) => g.loc === c.loc && sameDay(g.t, c.t) && Math.abs(g.last - c.t) <= 90 * 60e3);
    if (g) { g.items.push(c.i); g.last = c.t; c.i.people.forEach((p) => g.people.add(p)); }
    else groups.push({ loc: c.loc, t: c.t, last: c.t, items: [c.i], people: new Set(c.i.people), label: c.i.location });
  }
  return groups.filter((g) => g.items.length > 1 && g.people.size > 1);
}

function itemRowCompact(it) {
  const c = S.cats.find((c) => c.id === it.category_id);
  const ico = it.type ? TYPES[it.type]?.e : c?.emoji;
  return `<div class="card tap" data-act="edit-item" data-id="${it.id}" style="padding:12px 14px">
    <div class="item">
      <div class="ico" style="width:36px;height:36px;font-size:17px;border-radius:12px">${ico || '📌'}</div>
      <div class="grow">
        <div class="i-title">${esc(it.title)}${it.ref ? ` <span class="chip mono tiny" style="padding:2px 7px">${esc(it.ref)}</span>` : ''}</div>
        <div class="i-time small">${esc(fRange(it) || c?.name || '')}</div>
      </div>
    </div>
  </div>`;
}

function renderOverview() {
  S.render = renderOverview;
  const p = S.plan;
  const c = countdown(p);
  const all = people();
  const mine = S.items.filter((i) => i.people.includes(meKey()) && i.start_at).sort((a, b) => parseTs(a.start_at) - parseTs(b.start_at));
  const shares = rideShares();
  const warnings = S.cats.filter((c) => c.layout === 'allocation').map((c) => ({ c, s: catStats(c) })).filter((x) => x.s.unassigned.length && x.s.its.length);
  const myMissing = S.cats.filter((c) => c.layout === 'allocation' && !S.items.some((i) => i.category_id === c.id && i.people.includes(meKey())) && S.items.some((i) => i.category_id === c.id));

  show(`
    ${planTopbar('', '#/')}
    <div class="hero ${p.kind}">
      <div class="emoji">${esc(p.emoji)}</div>
      <h1>${esc(p.title)}</h1>
      <div class="meta">${esc(planDates(p))}${p.location ? ' · 📍 ' + esc(p.location) : ''}</div>
      ${c ? `<div class="count">⏳ ${esc(c.t)}</div>` : ''}
      <div class="hero-foot">
        <a href="#/p/${p.id}/people" style="text-decoration:none" class="row">${avStack(all.map((x) => x.key))}<span class="small" style="opacity:.9">${all.length} dabei</span></a>
        <button class="btn white sm" data-act="invite">＋ Einladen</button>
      </div>
    </div>
    ${p.description ? `<p class="muted" style="margin:16px 4px 0;white-space:pre-wrap">${esc(p.description)}</p>` : ''}

    <div class="section">
      <div class="section-head"><h2>Dein Plan</h2>${mine.length ? `<a class="link-btn small" href="#/p/${p.id}/timeline" style="text-decoration:none">Alle Termine ›</a>` : ''}</div>
      ${mine.length ? mine.slice(0, 5).map(itemRowCompact).join('') : `
        <div class="hint accent"><span class="h-emoji">🧳</span><div class="grow"><b>Wie reist du an?</b><div class="small muted">Trag Flug, Zug oder Unterkunft ein, damit alle Bescheid wissen.</div>
        <button class="btn sm" style="margin-top:10px" data-act="quick-add">＋ Eintragen</button></div></div>`}
      ${myMissing.map((c) => `<div class="hint warn" style="margin-top:10px" data-act="open-cat" data-id="${c.id}"><span class="h-emoji">${esc(c.emoji)}</span><div><b>Du bist bei „${esc(c.name)}“ noch nicht eingeteilt.</b></div></div>`).join('')}
    </div>

    ${shares.length || warnings.length ? `<div class="section stack">
      ${shares.map((g) => `<div class="hint"><span class="h-emoji">🤝</span><div><b>${[...g.people].map((k) => esc(personName(k))).join(', ')}</b> kommen am ${esc(fDayShort(g.t))} gegen ${esc(fTime(g.t))} in <b>${esc(g.label)}</b> an. Gemeinsam weiter?</div></div>`).join('')}
      ${warnings.map(({ c, s }) => `<div class="hint warn tap" data-act="open-cat" data-id="${c.id}" style="cursor:pointer"><span class="h-emoji">${esc(c.emoji)}</span><div><b>${s.unassigned.length} ${s.unassigned.length === 1 ? 'Person hat' : 'Personen haben'} noch keinen Platz</b> in „${esc(c.name)}“<div class="small muted">${s.unassigned.map((x) => esc(x.name)).join(', ')}</div></div></div>`).join('')}
    </div>` : ''}

    <div class="section">
      <div class="section-head"><h2>Kategorien</h2></div>
      <div class="grid">
        ${S.cats.map((c) => `<button class="tile" data-act="open-cat" data-id="${c.id}">
          <span class="t-emoji">${esc(c.emoji)}</span>
          <span class="t-name">${esc(c.name)}</span>
          <span class="t-sub">${esc(catStats(c).sub)}</span>
        </button>`).join('')}
        <button class="tile add" data-act="new-cat"><span style="font-size:24px">＋</span><span class="small">Eigene Kategorie</span></button>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2>Info-Karte</h2>${isOwner() ? `<button class="link-btn small" data-act="edit-info">Bearbeiten</button>` : ''}</div>
      ${p.info ? `<div class="card info-text">${linkify(esc(p.info))}</div>` : `<div class="card muted small">${isOwner() ? 'Adressen, Türcodes, WLAN, Notfallnummern: alles, was jeder schnell finden muss. Tippe auf „Bearbeiten“.' : 'Noch keine Infos hinterlegt.'}</div>`}
    </div>
  `, tabbar('overview'));
}
const linkify = (s) => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

// ---------------------------------------------------------------------
//  Plan: Zeitplan
// ---------------------------------------------------------------------
function renderTimeline() {
  S.render = renderTimeline;
  const timed = S.items.filter((i) => i.start_at).sort((a, b) => parseTs(a.start_at) - parseTs(b.start_at));
  const untimed = S.items.filter((i) => !i.start_at && S.cats.find((c) => c.id === i.category_id)?.layout === 'travel');
  const days = [];
  for (const it of timed) {
    const k = tsNorm(it.start_at).slice(0, 10);
    let d = days.find((d) => d.k === k);
    if (!d) days.push((d = { k, date: parseTs(it.start_at), items: [] }));
    d.items.push(it);
  }
  const row = (it) => {
    const c = S.cats.find((c) => c.id === it.category_id);
    const t = it.type ? TYPES[it.type] : null;
    const end = parseTs(it.end_at);
    return `<div class="tl-row">
      <div class="tl-time">${fTime(parseTs(it.start_at))}</div>
      <div class="card tap" data-act="edit-item" data-id="${it.id}" style="padding:12px 14px">
        <div class="row between"><div class="i-title" style="font-weight:700">${t ? t.e + ' ' : ''}${esc(it.title)}</div><span class="chip tiny">${esc(c?.emoji || '')} ${esc(c?.name || '')}</span></div>
        <div class="small muted" style="margin-top:2px">${[it.ref, end ? 'bis ' + (sameDay(end, parseTs(it.start_at)) ? fTime(end) : fDayShort(end) + ' ' + fTime(end)) : '', it.location].filter(Boolean).map(esc).join(' · ')}</div>
        ${it.people.length ? `<div style="margin-top:8px">${avStack(it.people, 8)}</div>` : ''}
      </div>
    </div>`;
  };
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <h1>Zeitplan</h1>
    <p class="muted" style="margin:6px 0 0">Alle Ankünfte, Abreisen und Termine chronologisch.</p>
    ${days.length ? days.map((d) => `<div class="day-head">${esc(fDayLong(d.date))}</div><div class="tl">${d.items.map(row).join('')}</div>`).join('') : `<div class="card empty" style="margin-top:20px"><div class="e-emoji">🗓️</div>Noch keine Einträge mit Uhrzeit.</div>`}
    ${untimed.length ? `<div class="section"><div class="section-head"><h3>Ohne Uhrzeit (${untimed.length})</h3></div>${untimed.map(itemRowCompact).join('')}</div>` : ''}
    <div class="section"><button class="btn plain block" data-act="ics" data-scope="all">📆 In Kalender exportieren (.ics)</button></div>
  `, tabbar('timeline'));
}

// ---------------------------------------------------------------------
//  Plan: Leute
// ---------------------------------------------------------------------
function renderPeople() {
  S.render = renderPeople;
  const all = people();
  const allocCats = S.cats.filter((c) => c.layout === 'allocation' && S.items.some((i) => i.category_id === c.id));
  const card = (p) => {
    const its = S.items.filter((i) => i.people.includes(p.key))
      .sort((a, b) => (a.start_at ? parseTs(a.start_at) : 9e15) - (b.start_at ? parseTs(b.start_at) : 9e15));
    const missing = allocCats.filter((c) => !its.some((i) => i.category_id === c.id));
    return `<div class="card">
      <div class="row ${p.guest ? 'tap' : ''}" ${p.guest ? `data-act="edit-guest" data-id="${p.id}" style="cursor:pointer"` : ''}>
        ${avatar(p.key, 'lg')}
        <div class="grow">
          <h3>${esc(p.name)}${p.key === meKey() ? ' <span class="muted small">(du)</span>' : ''}</h3>
          <div class="chips" style="margin-top:4px">
            ${p.role === 'owner' ? '<span class="chip accent tiny">Organisator</span>' : ''}
            ${p.guest ? '<span class="chip tiny">Gast ohne Account</span>' : ''}
            ${missing.map((c) => `<span class="chip warn tiny">${esc(c.emoji)} kein Platz</span>`).join('')}
          </div>
          ${p.note ? `<div class="small muted" style="margin-top:4px">${esc(p.note)}</div>` : ''}
        </div>
        ${p.guest ? '<span class="muted">✏️</span>' : ''}
      </div>
      ${its.length ? `<div class="divider"></div>${its.map((it) => {
        const c = S.cats.find((c) => c.id === it.category_id);
        return `<div class="row tap" data-act="edit-item" data-id="${it.id}" style="padding:6px 0;cursor:pointer;align-items:flex-start">
          <span style="width:24px;text-align:center">${it.type ? TYPES[it.type]?.e : esc(c?.emoji)}</span>
          <div class="grow small"><b>${esc(it.title)}</b>${it.ref ? ` · <span class="mono">${esc(it.ref)}</span>` : ''}<div class="muted">${esc(c?.name || '')}${it.start_at ? ' · ' + esc(fRange(it)) : ''}</div></div>
        </div>`;
      }).join('')}` : '<div class="small muted" style="margin-top:10px">Noch nichts eingetragen.</div>'}
    </div>`;
  };
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <div class="row between"><h1>Leute <span class="muted" style="font-weight:600">${all.length}</span></h1></div>
    <p class="muted" style="margin:6px 0 16px">Wer kommt wann, wer schläft wo. Gäste ohne Account (z. B. Familie) kannst du selbst anlegen.</p>
    <div class="row" style="margin-bottom:16px">
      <button class="btn grow" data-act="invite">＋ Einladen</button>
      <button class="btn ghost grow" data-act="new-guest">＋ Gast ohne Account</button>
    </div>
    ${all.map(card).join('')}
  `, tabbar('people'));
}

// ---------------------------------------------------------------------
//  Kategorie-Ansicht
// ---------------------------------------------------------------------
function renderCategory(cid) {
  const c = S.cats.find((c) => c.id === cid);
  if (!c) return go('/p/' + S.plan.id);
  S.render = () => renderCategory(cid);
  const st = catStats(c);
  let body = '';

  if (c.layout === 'travel') {
    const its = st.its.slice().sort((a, b) => (a.start_at ? parseTs(a.start_at) : 9e15) - (b.start_at ? parseTs(b.start_at) : 9e15));
    body = its.length ? its.map((it) => {
      const t = TYPES[it.type] || TYPES.other;
      return `<div class="card tap" data-act="edit-item" data-id="${it.id}">
        <div class="item">
          <div class="ico">${t.e}</div>
          <div class="grow">
            <div class="i-title">${esc(it.title)}</div>
            ${fRange(it) ? `<div class="i-time">${esc(fRange(it))}</div>` : ''}
            <div class="chips i-meta">
              ${it.ref ? (it.type === 'flight' ? `<a class="chip accent mono" href="${flightUrl(it.ref)}" target="_blank" rel="noopener">✈︎ ${esc(it.ref)} ↗</a>` : `<span class="chip mono">${esc(it.ref)}</span>`) : ''}
              ${it.location ? `<a class="chip" href="${mapsUrl(it.location)}" target="_blank" rel="noopener">📍 ${esc(it.location)}</a>` : ''}
            </div>
            ${it.people.length ? `<div class="chips i-meta">${it.people.map(personChip).join('')}</div>` : ''}
            ${it.notes ? `<div class="i-notes">${esc(it.notes)}</div>` : ''}
          </div>
        </div>
      </div>`;
    }).join('') : empty('🧳', 'Noch keine Einträge', 'Trag ein, wie du anreist: Flugnummer, Zeiten, Ort.');
    const missing = people().filter((p) => !st.its.some((i) => i.people.includes(p.key)));
    if (st.its.length && missing.length) {
      body = `<div class="hint warn" style="margin-bottom:12px"><span class="h-emoji">⏳</span><div><b>Fehlt noch:</b> ${missing.map((p) => esc(p.name)).join(', ')}</div></div>` + body;
    }
  }

  if (c.layout === 'allocation') {
    const free = Math.max(0, st.cap - st.placed);
    body = `
      <div class="summary-bar" style="margin-bottom:14px">
        <div class="card stat"><div class="num">${st.placed}<span class="muted" style="font-size:16px">/${st.total}</span></div><div class="lbl">zugeteilt</div></div>
        <div class="card stat"><div class="num">${st.its.length}</div><div class="lbl">Orte</div></div>
        <div class="card stat"><div class="num" style="color:${free ? 'var(--good)' : 'var(--muted)'}">${st.cap ? free : '–'}</div><div class="lbl">freie Plätze</div></div>
      </div>
      ${st.unassigned.length ? `<div class="card" style="margin-bottom:14px;background:var(--warn-soft);border-color:transparent">
        <h3>Noch ohne Platz</h3><div class="small muted" style="margin:2px 0 10px">Tippe auf eine Person, um sie zuzuteilen.</div>
        <div class="chips">${st.unassigned.map((p) => `<button class="chip toggle" data-act="assign-person" data-key="${esc(p.key)}" data-cat="${c.id}">${avatar(p.key)}${esc(p.name)}</button>`).join('')}</div>
      </div>` : st.its.length ? `<div class="hint" style="margin-bottom:14px"><span class="h-emoji">✅</span><div><b>Alle untergebracht!</b></div></div>` : ''}
      ${st.its.length ? st.its.map((it) => {
        const n = it.people.length, cap = it.capacity || 0;
        const pct = cap ? Math.min(100, (n / cap) * 100) : 0;
        const cls = cap && n > cap ? 'over' : cap && n === cap ? 'full' : '';
        return `<div class="card tap" data-act="edit-item" data-id="${it.id}">
          <div class="row between">
            <div class="grow"><h3>${esc(it.title)}</h3>${it.location ? `<a class="small muted" href="${mapsUrl(it.location)}" target="_blank" rel="noopener" style="text-decoration:none">📍 ${esc(it.location)}</a>` : ''}</div>
            <span class="chip ${cls === 'over' ? 'warn' : cls === 'full' ? 'accent' : 'good'}">${n}${cap ? '/' + cap : ''} ${cap ? 'Plätze' : 'Pers.'}</span>
          </div>
          ${cap ? `<div class="cap-bar ${cls}"><i style="width:${pct}%"></i></div>` : ''}
          ${fRange(it) ? `<div class="small muted" style="margin-top:8px">🗓️ ${esc(fRange(it))}</div>` : ''}
          <div class="chips" style="margin-top:10px">${it.people.map(personChip).join('') || '<span class="small muted">Noch niemand zugeteilt</span>'}</div>
          ${it.notes ? `<div class="i-notes small muted" style="margin-top:8px;white-space:pre-wrap">${esc(it.notes)}</div>` : ''}
        </div>`;
      }).join('') : empty('🛏️', 'Noch keine Orte', 'Leg Gastgeber oder Zimmer an (z. B. „Bei Mama · 2 Plätze“) und teile dann Leute zu.')}
    `;
  }

  if (c.layout === 'list') {
    const its = st.its.slice().sort((a, b) => a.done - b.done || new Date(a.created_at) - new Date(b.created_at));
    body = its.length ? `<div class="card" style="padding:6px 14px">${its.map((it, i) => `
      <div class="row list-row ${it.done ? 'done' : ''}" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}">
        <button class="check ${it.done ? 'on' : ''}" data-act="toggle-done" data-id="${it.id}" aria-label="Erledigt">${it.done ? '✓' : ''}</button>
        <div class="grow tap" data-act="edit-item" data-id="${it.id}" style="cursor:pointer">
          <div class="i-title">${esc(it.title)}</div>
          ${it.notes ? `<div class="small muted">${esc(it.notes)}</div>` : ''}
        </div>
        ${it.people.length ? avStack(it.people, 3) : `<button class="btn ghost sm" data-act="claim" data-id="${it.id}">Ich mach’s</button>`}
      </div>`).join('')}</div>` : empty('✅', 'Liste ist leer', 'Was wird gebraucht? Jeder kann sich Punkte nehmen.');
  }

  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <div class="row between" style="margin-bottom:4px">
      <h1>${esc(c.emoji)} ${esc(c.name)}</h1>
      <button class="icon-btn" data-act="edit-cat" data-id="${c.id}" aria-label="Kategorie bearbeiten">✏️</button>
    </div>
    <p class="muted small" style="margin:0 0 16px">${LAYOUTS[c.layout].e} ${LAYOUTS[c.layout].n} · ${esc(st.sub)}</p>
    <button class="btn block" style="margin-bottom:16px" data-act="new-item" data-cat="${c.id}">＋ ${c.layout === 'allocation' ? 'Ort / Gastgeber hinzufügen' : c.layout === 'list' ? 'Punkt hinzufügen' : 'Eintrag hinzufügen'}</button>
    ${body}
  `, tabbar(''));
}
const empty = (e, t, d) => `<div class="card empty"><div class="e-emoji">${e}</div><b>${t}</b><br><span class="small">${d}</span></div>`;

// ---------------------------------------------------------------------
//  Mehr / Einstellungen
// ---------------------------------------------------------------------
function renderSettings() {
  S.render = renderSettings;
  const p = S.plan, own = isOwner();
  show(`
    ${planTopbar(p.title, `#/p/${p.id}`)}
    <h1>Mehr</h1>

    <div class="section">
      <div class="section-head"><h2>Einladen</h2></div>
      <div class="card">
        <div class="small muted">Wer diesen Link öffnet, legt sich einen Account an und ist automatisch im Plan.</div>
        <div class="code-box" style="margin-top:10px">${esc(inviteUrl())}</div>
        <div class="row" style="margin-top:12px">
          <button class="btn grow" data-act="invite">Link teilen</button>
          <button class="btn ghost" data-act="copy-invite">Kopieren</button>
        </div>
        <div class="small muted" style="margin-top:10px">Code: <span class="mono"><b>${esc(p.invite_code)}</b></span>
          ${own ? ` · <button class="link-btn small" data-act="rotate-invite">Neuen Link erzeugen</button>` : ''}</div>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2>Kalender</h2></div>
      <div class="row">
        <button class="btn plain grow" data-act="ics" data-scope="mine">📆 Meine Termine</button>
        <button class="btn plain grow" data-act="ics" data-scope="all">📆 Alle Termine</button>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2>Plan-Details</h2></div>
      ${own ? planForm(p, 'edit-plan') : `<div class="card"><h3>${esc(p.emoji)} ${esc(p.title)}</h3><div class="small muted">${esc(planDates(p))}${p.location ? ' · ' + esc(p.location) : ''}</div><div class="small muted" style="margin-top:8px">Nur der Organisator kann die Details ändern.</div></div>`}
    </div>

    <div class="section">
      <div class="section-head"><h2>Mitglieder</h2></div>
      <div class="card" style="padding:6px 14px">
        ${S.members.map((m, i) => {
          const k = 'u:' + m.user_id;
          return `<div class="row" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}">
            ${avatar(k)}<div class="grow"><b>${esc(personName(k))}</b>${k === meKey() ? ' <span class="muted small">(du)</span>' : ''}</div>
            ${m.role === 'owner' ? '<span class="chip accent tiny">Organisator</span>' : own ? `<button class="btn danger sm" data-act="remove-member" data-id="${m.user_id}">Entfernen</button>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="section">
      ${own ? `<button class="btn danger block" data-act="delete-plan">Plan löschen</button>` : `<button class="btn danger block" data-act="leave-plan">Plan verlassen</button>`}
    </div>
  `, tabbar('more'));
}

function planForm(p = {}, form = 'new-plan') {
  const kind = p.kind || 'trip';
  return `<form ${form === 'edit-plan' ? 'class="card"' : ''} data-form="${form}">
    <label class="f" style="margin-top:0"><span>Art</span>
      <div class="seg" data-seg="kind">${Object.entries(KINDS).map(([k, [e, n]]) => `<button type="button" class="${k === kind ? 'on' : ''}" data-act="seg" data-val="${k}">${e} ${n}</button>`).join('')}</div>
      <input type="hidden" name="kind" value="${kind}">
    </label>
    <label class="f"><span>Name</span><input class="input" name="title" required value="${esc(p.title)}" placeholder="z. B. Silvester in Wien"></label>
    <label class="f"><span>Emoji</span>
      <input class="input" name="emoji" value="${esc(p.emoji || KIND_EMOJIS[kind][0])}" maxlength="8" style="font-size:22px;width:90px;text-align:center">
      <div class="emoji-row" data-emoji-for="emoji">${KIND_EMOJIS[kind].map((e) => `<button type="button" data-act="pick-emoji" data-val="${e}">${e}</button>`).join('')}</div>
    </label>
    <label class="f"><span>Ort</span><input class="input" name="location" value="${esc(p.location)}" placeholder="z. B. Wien"></label>
    <div class="two">
      <label class="f"><span>Von</span><input class="input" type="date" name="start_date" value="${esc(p.start_date)}"></label>
      <label class="f"><span>Bis</span><input class="input" type="date" name="end_date" value="${esc(p.end_date)}"></label>
    </div>
    <label class="f"><span>Beschreibung</span><textarea class="input" name="description" placeholder="Worum geht’s? Grober Ablauf …">${esc(p.description)}</textarea></label>
    ${form === 'edit-plan' ? `<label class="f"><span>Info-Karte</span><textarea class="input" name="info" rows="5" placeholder="Adressen, Türcodes, WLAN, Notfallnummern …">${esc(p.info)}</textarea></label>` : ''}
    <button class="btn block" style="margin-top:20px">${form === 'edit-plan' ? 'Speichern' : 'Plan erstellen'}</button>
  </form>`;
}

// ---------------------------------------------------------------------
//  Profil
// ---------------------------------------------------------------------
async function renderMe() {
  S.render = renderMe;
  if (!S.profile) await loadProfile();
  show(`
    ${planTopbar('Profil', '#/')}
    <div class="row" style="margin:10px 0 20px">${avatar(meKey(), 'lg')}<div><h2>${esc(S.profile.display_name)}</h2><div class="small muted">${esc(S.session.user.email)}</div></div></div>
    <form class="card" data-form="profile">
      <label class="f" style="margin-top:0"><span>Anzeigename</span><input class="input" name="display_name" required value="${esc(S.profile.display_name)}"></label>
      <button class="btn block" style="margin-top:16px">Speichern</button>
    </form>
    <div class="section"><button class="btn plain block" data-act="logout">Abmelden</button></div>
    <p class="small muted" style="text-align:center;margin-top:24px">Tipp: In Safari „Teilen → Zum Home-Bildschirm“ und Crew läuft wie eine App.</p>
  `);
}

// ---------------------------------------------------------------------
//  Bottom Sheet
// ---------------------------------------------------------------------
function openSheet(title, html) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="backdrop" data-act="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true">
      <div class="grab"></div>
      <div class="sheet-head"><h2>${title}</h2><button class="icon-btn" data-act="close-sheet" aria-label="Schließen" style="box-shadow:none;background:var(--bg-2)">✕</button></div>
      ${html}
    </div>`;
  setTimeout(() => { $('.backdrop', root)?.classList.add('show'); $('.sheet', root)?.classList.add('show'); }, 10);
}
function closeSheet(instant = false) {
  const root = $('#sheet-root');
  if (!root.innerHTML) return;
  if (instant) { root.innerHTML = ''; return; }
  $('.backdrop', root)?.classList.remove('show');
  $('.sheet', root)?.classList.remove('show');
  setTimeout(() => (root.innerHTML = ''), 260);
}

function peoplePicker(selected, label = 'Wer?') {
  return `<label class="f"><span>${label}</span></label>
    <div class="chips" data-picker>
      ${people().map((p) => `<button type="button" class="chip toggle ${selected.includes(p.key) ? 'on' : ''}" data-act="toggle-chip" data-key="${esc(p.key)}">${avatar(p.key)}${esc(p.name)}</button>`).join('')}
    </div>
    <div class="row" style="margin-top:10px">
      <input class="input" data-new-guest placeholder="＋ Gast ohne Account (z. B. Mama)" style="min-height:42px;padding:9px 12px">
      <button type="button" class="btn ghost sm" data-act="add-guest-inline">Hinzufügen</button>
    </div>`;
}

function openItemEditor(catId, itemId = null, preset = {}) {
  const c = S.cats.find((c) => c.id === catId);
  const it = itemId ? S.items.find((i) => i.id === itemId) : null;
  const v = it || { type: c.layout === 'travel' ? (/unterk|hotel|schlaf/i.test(c.name) ? 'hotel' : 'flight') : null, people: c.layout === 'travel' ? [meKey()] : [], ...preset };
  const t = TYPES[v.type] || TYPES.other;
  let fields = '';
  if (c.layout === 'travel') {
    fields = `
      <label class="f"><span>Art</span></label>
      <div class="chips" data-types>${Object.entries(TYPES).map(([k, x]) => `<button type="button" class="chip toggle ${k === v.type ? 'on' : ''}" data-act="pick-type" data-val="${k}">${x.e} ${x.n}</button>`).join('')}</div>
      <input type="hidden" name="type" value="${esc(v.type || 'other')}">
      <label class="f"><span>Titel</span><input class="input" name="title" required value="${esc(v.title)}" data-ph="titlePh" placeholder="${esc(t.titlePh)}"></label>
      <label class="f"><span data-lbl="ref">${t.ref}</span><input class="input" name="ref" value="${esc(v.ref)}" data-ph="refPh" placeholder="${esc(t.refPh)}" autocapitalize="characters"></label>
      <div class="two dt">
        <label class="f"><span data-lbl="start">${t.start}</span><input class="input" type="datetime-local" name="start_at" value="${toInput(v.start_at)}"></label>
        <label class="f"><span data-lbl="end">${t.end}</span><input class="input" type="datetime-local" name="end_at" value="${toInput(v.end_at)}"></label>
      </div>
      <label class="f"><span data-lbl="loc">${t.loc}</span><input class="input" name="location" value="${esc(v.location)}" data-ph="locPh" placeholder="${esc(t.locPh)}"></label>
      ${peoplePicker(v.people, 'Wer ist dabei?')}
      <label class="f"><span>Notizen</span><textarea class="input" name="notes" placeholder="z. B. Gepäck, Sitzplatz, wer abholt …">${esc(v.notes)}</textarea></label>`;
  } else if (c.layout === 'allocation') {
    fields = `
      <label class="f"><span>Gastgeber / Ort / Zimmer</span><input class="input" name="title" required value="${esc(v.title)}" placeholder="z. B. Bei Mama, Gästezimmer Bruder"></label>
      <div class="two">
        <label class="f"><span>Plätze</span><input class="input" type="number" min="0" inputmode="numeric" name="capacity" value="${esc(v.capacity ?? '')}" placeholder="z. B. 2"></label>
        <label class="f"><span>Adresse</span><input class="input" name="location" value="${esc(v.location)}" placeholder="optional"></label>
      </div>
      <div class="two dt">
        <label class="f"><span>Von</span><input class="input" type="datetime-local" name="start_at" value="${toInput(v.start_at)}"></label>
        <label class="f"><span>Bis</span><input class="input" type="datetime-local" name="end_at" value="${toInput(v.end_at)}"></label>
      </div>
      ${peoplePicker(v.people, 'Wer schläft hier?')}
      <label class="f"><span>Notizen</span><textarea class="input" name="notes" placeholder="z. B. Luftmatratze mitbringen, Schlüssel bei Nachbarin …">${esc(v.notes)}</textarea></label>`;
  } else {
    fields = `
      <label class="f"><span>Was?</span><input class="input" name="title" required value="${esc(v.title)}" placeholder="z. B. 2 Kisten Bier, Raclette-Grill"></label>
      ${peoplePicker(v.people, 'Wer übernimmt?')}
      <label class="f row" style="gap:10px"><input type="checkbox" name="done" ${v.done ? 'checked' : ''} style="width:22px;height:22px"> <span style="margin:0;color:var(--ink)">Erledigt</span></label>
      <label class="f"><span>Notizen</span><textarea class="input" name="notes">${esc(v.notes)}</textarea></label>`;
  }
  openSheet(`${esc(c.emoji)} ${it ? 'Bearbeiten' : esc(c.name)}`, `
    <form data-form="item" data-cat="${c.id}" data-id="${it?.id || ''}" data-layout="${c.layout}">
      ${fields}
      <div class="sheet-foot">
        ${it ? `<button type="button" class="btn danger" data-act="delete-item" data-id="${it.id}" style="flex:0 0 auto">Löschen</button>` : ''}
        <button class="btn">${it ? 'Speichern' : 'Hinzufügen'}</button>
      </div>
    </form>`);
}

function openCategoryEditor(catId = null) {
  const c = catId ? S.cats.find((c) => c.id === catId) : { emoji: '📌', layout: 'travel' };
  openSheet(catId ? 'Kategorie bearbeiten' : 'Neue Kategorie', `
    <form data-form="category" data-id="${catId || ''}">
      <label class="f"><span>Name</span><input class="input" name="name" required value="${esc(c.name)}" placeholder="z. B. Schlafplätze Silvester, Restaurants, Weiterreise"></label>
      <label class="f"><span>Emoji</span>
        <input class="input" name="emoji" value="${esc(c.emoji)}" maxlength="8" style="font-size:22px;width:90px;text-align:center">
        <div class="emoji-row" data-emoji-for="emoji">${CAT_EMOJIS.map((e) => `<button type="button" data-act="pick-emoji" data-val="${e}">${e}</button>`).join('')}</div>
      </label>
      <label class="f"><span>Form</span></label>
      <input type="hidden" name="layout" value="${c.layout}">
      ${Object.entries(LAYOUTS).map(([k, l]) => `<button type="button" class="layout-opt ${k === c.layout ? 'on' : ''}" data-act="pick-layout" data-val="${k}">
        <span class="lo-emoji">${l.e}</span><span><b>${l.n}</b><br><span class="small muted">${l.d}</span></span></button>`).join('')}
      <div class="sheet-foot">
        ${catId ? `<button type="button" class="btn danger" data-act="delete-cat" data-id="${catId}" style="flex:0 0 auto">Löschen</button>` : ''}
        <button class="btn">${catId ? 'Speichern' : 'Erstellen'}</button>
      </div>
    </form>`);
}

function openGuestEditor(guestId = null) {
  const g = guestId ? S.guests.find((g) => g.id === guestId) : {};
  openSheet(guestId ? 'Gast bearbeiten' : 'Gast ohne Account', `
    <p class="small muted" style="margin:4px 0 0">Für Leute, die sich nicht registrieren (z. B. Familie). Du kannst sie trotzdem zuteilen und ihre Anreise eintragen.</p>
    <form data-form="guest" data-id="${guestId || ''}">
      <label class="f"><span>Name</span><input class="input" name="name" required value="${esc(g.name)}" placeholder="z. B. Mama"></label>
      <label class="f"><span>Notiz</span><input class="input" name="note" value="${esc(g.note)}" placeholder="z. B. kommt mit Hund, Telefonnummer …"></label>
      <div class="sheet-foot">
        ${guestId ? `<button type="button" class="btn danger" data-act="delete-guest" data-id="${guestId}" style="flex:0 0 auto">Löschen</button>` : ''}
        <button class="btn">${guestId ? 'Speichern' : 'Hinzufügen'}</button>
      </div>
    </form>`);
}

// ---------------------------------------------------------------------
//  Kalender-Export
// ---------------------------------------------------------------------
function exportIcs(scope) {
  const icsEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const dt = (s) => tsNorm(s).replace(/[-:]/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const its = S.items.filter((i) => i.start_at && (scope === 'all' || i.people.includes(meKey())));
  if (!its.length) return toast('Keine Termine mit Uhrzeit vorhanden', true);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Crew//Planner//DE', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsEsc(S.plan.title)}`];
  for (const it of its) {
    const c = S.cats.find((c) => c.id === it.category_id);
    const e = it.type ? TYPES[it.type]?.e : c?.emoji;
    const desc = [c?.name, it.ref && `Ref: ${it.ref}`, it.people.length && `Wer: ${it.people.map(personName).join(', ')}`, it.notes].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${it.id}@crew`, `DTSTAMP:${stamp}`, `DTSTART:${dt(it.start_at)}`,
      it.end_at ? `DTEND:${dt(it.end_at)}` : 'DURATION:PT1H',
      `SUMMARY:${icsEsc(`${e || ''} ${it.title}`.trim())}`, `DESCRIPTION:${icsEsc(desc)}`);
    if (it.location) lines.push(`LOCATION:${icsEsc(it.location)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${S.plan.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'plan'}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------------------------------------------------------------------
//  Aktionen
// ---------------------------------------------------------------------
async function share(url, title) {
  if (navigator.share) { try { await navigator.share({ title, text: `Komm in unseren Plan „${title}“ auf Crew`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  await navigator.clipboard?.writeText(url); toast('Link kopiert 📋');
}

async function addGuest(name, note = null) {
  return chk(await sb.from('guests').insert({ plan_id: S.plan.id, name, note }).select().single());
}

const ACT = {
  'close-sheet': () => closeSheet(),
  'auth-mode': (el) => renderAuth(el.dataset.mode),
  logout: async () => { unsubscribe(); await sb.auth.signOut(); },
  'new-plan': () => openSheet('Neuer Plan', planForm()),
  'join-code': () => openSheet('Plan beitreten', `
    <form data-form="join"><label class="f"><span>Einladungscode oder Link</span><input class="input" name="code" required placeholder="z. B. 3f9a1c2b7e4d"></label>
    <button class="btn block" style="margin-top:18px">Beitreten</button></form>`),
  seg: (el) => {
    const seg = el.closest('[data-seg]');
    $$('button', seg).forEach((b) => b.classList.toggle('on', b === el));
    const form = el.closest('form');
    form.elements[seg.dataset.seg].value = el.dataset.val;
    const row = $('[data-emoji-for]', form);
    if (row && seg.dataset.seg === 'kind') {
      row.innerHTML = KIND_EMOJIS[el.dataset.val].map((e) => `<button type="button" data-act="pick-emoji" data-val="${e}">${e}</button>`).join('');
      form.elements.emoji.value = KIND_EMOJIS[el.dataset.val][0];
    }
  },
  'pick-emoji': (el) => { const f = el.closest('form'); f.elements[el.closest('[data-emoji-for]').dataset.emojiFor].value = el.dataset.val; },
  'pick-layout': (el) => {
    const f = el.closest('form'); f.elements.layout.value = el.dataset.val;
    $$('.layout-opt', f).forEach((b) => b.classList.toggle('on', b === el));
  },
  'pick-type': (el) => {
    const f = el.closest('form'); const t = TYPES[el.dataset.val];
    f.elements.type.value = el.dataset.val;
    $$('[data-types] .chip', f).forEach((b) => b.classList.toggle('on', b === el));
    $$('[data-lbl]', f).forEach((s) => (s.textContent = t[s.dataset.lbl]));
    $$('[data-ph]', f).forEach((i) => (i.placeholder = t[i.dataset.ph]));
  },
  'toggle-chip': (el) => el.classList.toggle('on'),
  'add-guest-inline': async (el) => {
    const inp = $('[data-new-guest]', el.closest('form'));
    const name = inp.value.trim(); if (!name) return inp.focus();
    try {
      const g = await addGuest(name);
      S.guests.push(g);
      const k = 'g:' + g.id;
      $('[data-picker]', el.closest('form')).insertAdjacentHTML('beforeend',
        `<button type="button" class="chip toggle on" data-act="toggle-chip" data-key="${esc(k)}">${avatar(k)}${esc(g.name)}</button>`);
      inp.value = '';
    } catch (e) { fail(e); }
  },
  invite: () => share(inviteUrl(), S.plan.title),
  'copy-invite': async () => { await navigator.clipboard?.writeText(inviteUrl()); toast('Link kopiert 📋'); },
  'rotate-invite': async () => {
    if (!confirm('Neuen Link erzeugen? Der alte Link funktioniert dann nicht mehr.')) return;
    try { chk(await sb.rpc('rotate_invite', { p_plan: S.plan.id })); await refresh(); toast('Neuer Link erstellt'); } catch (e) { fail(e); }
  },
  'quick-add': () => openSheet('Was trägst du ein?', `
    <div class="stack" style="margin-top:10px">
      ${S.cats.map((c) => `<button class="layout-opt" data-act="new-item" data-cat="${c.id}"><span class="lo-emoji">${esc(c.emoji)}</span><span><b>${esc(c.name)}</b><br><span class="small muted">${LAYOUTS[c.layout].n}</span></span></button>`).join('')}
      <div class="row" style="margin-top:14px">
        <button class="btn ghost grow" data-act="new-cat">＋ Kategorie</button>
        <button class="btn ghost grow" data-act="new-guest">＋ Gast</button>
      </div>
    </div>`),
  'open-cat': (el) => go(`/p/${S.plan.id}/c/${el.dataset.id}`),
  'new-cat': () => openCategoryEditor(),
  'edit-cat': (el) => openCategoryEditor(el.dataset.id),
  'delete-cat': async (el) => {
    const c = S.cats.find((c) => c.id === el.dataset.id);
    if (!confirm(`Kategorie „${c.name}“ mit allen Einträgen löschen?`)) return;
    try { chk(await sb.from('categories').delete().eq('id', c.id)); closeSheet(); await loadPlan(S.plan.id); go(`/p/${S.plan.id}`); } catch (e) { fail(e); }
  },
  'new-item': (el) => openItemEditor(el.dataset.cat),
  'edit-item': (el) => { const it = S.items.find((i) => i.id === el.dataset.id); if (it) openItemEditor(it.category_id, it.id); },
  'delete-item': async (el) => {
    if (!confirm('Eintrag löschen?')) return;
    try { chk(await sb.from('items').delete().eq('id', el.dataset.id)); closeSheet(); await refresh(); } catch (e) { fail(e); }
  },
  'toggle-done': async (el) => {
    const it = S.items.find((i) => i.id === el.dataset.id);
    try { chk(await sb.from('items').update({ done: !it.done }).eq('id', it.id)); await refresh(); } catch (e) { fail(e); }
  },
  claim: async (el) => {
    try { chk(await sb.from('items').update({ people: [meKey()] }).eq('id', el.dataset.id)); toast('Danke! 🙌'); await refresh(); } catch (e) { fail(e); }
  },
  'assign-person': (el) => {
    const key = el.dataset.key, cat = el.dataset.cat;
    const hosts = S.items.filter((i) => i.category_id === cat);
    if (!hosts.length) return toast('Leg zuerst einen Ort an', true);
    openSheet(`Wohin mit ${esc(personName(key))}?`, `<div class="stack" style="margin-top:10px">
      ${hosts.map((h) => {
        const free = h.capacity ? h.capacity - h.people.length : null;
        return `<button class="layout-opt" data-act="assign-to" data-key="${esc(key)}" data-id="${h.id}" ${free !== null && free <= 0 ? 'style="opacity:.55"' : ''}>
          <span class="lo-emoji">🛏️</span><span class="grow"><b>${esc(h.title)}</b><br><span class="small muted">${h.people.length}${h.capacity ? '/' + h.capacity : ''} belegt${free !== null ? ` · ${free > 0 ? free + ' frei' : 'voll'}` : ''}</span></span></button>`;
      }).join('')}</div>`);
  },
  'assign-to': async (el) => {
    const h = S.items.find((i) => i.id === el.dataset.id);
    if (h.capacity && h.people.length >= h.capacity && !confirm('Dort ist eigentlich schon alles voll. Trotzdem zuteilen?')) return;
    try { chk(await sb.from('items').update({ people: [...h.people, el.dataset.key] }).eq('id', h.id)); closeSheet(); toast('Zugeteilt ✅'); await refresh(); } catch (e) { fail(e); }
  },
  'new-guest': () => openGuestEditor(),
  'edit-guest': (el) => openGuestEditor(el.dataset.id),
  'delete-guest': async (el) => {
    if (!confirm('Gast löschen? Er wird auch aus allen Einträgen entfernt.')) return;
    const key = 'g:' + el.dataset.id;
    try {
      await Promise.all(S.items.filter((i) => i.people.includes(key)).map((i) =>
        sb.from('items').update({ people: i.people.filter((k) => k !== key) }).eq('id', i.id).then(chk)));
      chk(await sb.from('guests').delete().eq('id', el.dataset.id));
      closeSheet(); await refresh();
    } catch (e) { fail(e); }
  },
  'edit-info': () => openSheet('Info-Karte', `<form data-form="info">
    <label class="f"><span>Für alle sichtbar</span><textarea class="input" name="info" rows="8" placeholder="📍 Adresse: …&#10;🔑 Türcode: …&#10;📶 WLAN: …&#10;☎️ Notfall: …">${esc(S.plan.info)}</textarea></label>
    <button class="btn block" style="margin-top:16px">Speichern</button></form>`),
  ics: (el) => exportIcs(el.dataset.scope),
  'remove-member': async (el) => {
    if (!confirm(`${personName('u:' + el.dataset.id)} aus dem Plan entfernen?`)) return;
    try { chk(await sb.from('plan_members').delete().eq('plan_id', S.plan.id).eq('user_id', el.dataset.id)); await refresh(); } catch (e) { fail(e); }
  },
  'leave-plan': async () => {
    if (!confirm('Plan wirklich verlassen?')) return;
    try { chk(await sb.from('plan_members').delete().eq('plan_id', S.plan.id).eq('user_id', uid())); S.plan = null; unsubscribe(); go('/'); } catch (e) { fail(e); }
  },
  'delete-plan': async () => {
    if (!confirm(`„${S.plan.title}“ endgültig löschen? Alle Einträge sind dann weg.`)) return;
    try { chk(await sb.from('plans').delete().eq('id', S.plan.id)); S.plan = null; unsubscribe(); toast('Plan gelöscht'); go('/'); } catch (e) { fail(e); }
  },
};

// ---------------------------------------------------------------------
//  Formulare
// ---------------------------------------------------------------------
const fd = (f) => Object.fromEntries(new FormData(f).entries());

const FORMS = {
  auth: async (f) => {
    const mode = f.dataset.mode, v = fd(f), msg = $('.auth-msg', f);
    try {
      if (mode === 'login') {
        chk(await sb.auth.signInWithPassword({ email: v.email, password: v.password }));
      } else if (mode === 'register') {
        const d = chk(await sb.auth.signUp({ email: v.email, password: v.password, options: { data: { display_name: v.name.trim() }, emailRedirectTo: redirectUrl() } }));
        if (!d.session) msg.innerHTML = '<div class="hint"><span class="h-emoji">📬</span><div><b>Fast fertig!</b> Bitte bestätige deine E-Mail-Adresse über den Link, den wir dir geschickt haben.</div></div>';
      } else if (mode === 'forgot') {
        chk(await sb.auth.resetPasswordForEmail(v.email, { redirectTo: redirectUrl() }));
        msg.innerHTML = '<div class="hint"><span class="h-emoji">📬</span><div>Wenn ein Account existiert, ist der Link unterwegs.</div></div>';
      } else if (mode === 'recovery') {
        chk(await sb.auth.updateUser({ password: v.password }));
        S.recovery = false; toast('Passwort geändert ✅'); go('/');
      }
    } catch (e) {
      const m = /invalid login/i.test(e.message) ? 'E-Mail oder Passwort falsch.' : /not confirmed/i.test(e.message) ? 'Bitte bestätige zuerst deine E-Mail-Adresse.' : /already registered/i.test(e.message) ? 'Diese E-Mail ist bereits registriert.' : e.message;
      msg.innerHTML = `<span style="color:var(--danger)">${esc(m)}</span>`;
    }
  },
  'new-plan': async (f) => {
    const v = fd(f);
    try {
      const id = chk(await sb.rpc('create_plan', {
        p_title: v.title.trim(), p_kind: v.kind, p_emoji: v.emoji, p_location: nn(v.location),
        p_start: nn(v.start_date), p_end: nn(v.end_date), p_description: nn(v.description),
      }));
      closeSheet(); toast('Plan erstellt 🎉'); go('/p/' + id);
    } catch (e) { fail(e); }
  },
  'edit-plan': async (f) => {
    const v = fd(f);
    try {
      chk(await sb.from('plans').update({
        title: v.title.trim(), kind: v.kind, emoji: v.emoji || '✈️', location: nn(v.location),
        start_date: nn(v.start_date), end_date: nn(v.end_date), description: nn(v.description), info: nn(v.info),
      }).eq('id', S.plan.id));
      toast('Gespeichert ✅'); await refresh();
    } catch (e) { fail(e); }
  },
  info: async (f) => {
    try { chk(await sb.from('plans').update({ info: nn(fd(f).info) }).eq('id', S.plan.id)); closeSheet(); await refresh(); } catch (e) { fail(e); }
  },
  join: async (f) => {
    const raw = fd(f).code.trim();
    const code = raw.includes('/join/') ? raw.split('/join/')[1].split(/[?#/]/)[0] : raw;
    try { const id = chk(await sb.rpc('join_plan', { p_code: code })); closeSheet(); toast('Du bist dabei! 🎉'); go('/p/' + id); } catch (e) { fail(e); }
  },
  item: async (f) => {
    const v = fd(f), layout = f.dataset.layout, id = f.dataset.id;
    const row = {
      plan_id: S.plan.id, category_id: f.dataset.cat,
      title: v.title.trim(),
      type: layout === 'travel' ? v.type || 'other' : null,
      ref: nn(v.ref?.trim()), location: nn(v.location?.trim()), notes: nn(v.notes?.trim()),
      start_at: nn(v.start_at), end_at: nn(v.end_at),
      capacity: v.capacity ? parseInt(v.capacity, 10) : null,
      people: $$('[data-picker] .chip.on', f).map((b) => b.dataset.key),
    };
    if (layout === 'list') row.done = !!v.done;
    if (row.start_at && row.end_at && row.end_at < row.start_at) return toast('Ende liegt vor dem Start', true);
    const btn = $('button:not([type])', f); btn.disabled = true;
    try {
      if (id) chk(await sb.from('items').update(row).eq('id', id));
      else chk(await sb.from('items').insert(row));
      closeSheet(); await refresh();
    } catch (e) { fail(e); btn.disabled = false; }
  },
  category: async (f) => {
    const v = fd(f), id = f.dataset.id;
    const row = { name: v.name.trim(), emoji: v.emoji || '📌', layout: v.layout };
    try {
      if (id) chk(await sb.from('categories').update(row).eq('id', id));
      else {
        const sort = Math.max(0, ...S.cats.map((c) => c.sort || 0)) + 10;
        const c = chk(await sb.from('categories').insert({ ...row, plan_id: S.plan.id, sort }).select().single());
        closeSheet(); await loadPlan(S.plan.id); return go(`/p/${S.plan.id}/c/${c.id}`);
      }
      closeSheet(); await refresh();
    } catch (e) { fail(e); }
  },
  guest: async (f) => {
    const v = fd(f), id = f.dataset.id;
    try {
      if (id) chk(await sb.from('guests').update({ name: v.name.trim(), note: nn(v.note) }).eq('id', id));
      else await addGuest(v.name.trim(), nn(v.note));
      closeSheet(); await refresh();
    } catch (e) { fail(e); }
  },
  profile: async (f) => {
    try {
      S.profile = chk(await sb.from('profiles').update({ display_name: fd(f).display_name.trim() }).eq('id', uid()).select().single());
      if (S.plan) S.profiles[uid()] = S.profile;
      toast('Gespeichert ✅'); renderMe();
    } catch (e) { fail(e); }
  },
};

// ---------------------------------------------------------------------
//  Events & Start
// ---------------------------------------------------------------------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (e.target.closest('a[target="_blank"]')) return; // externe Links normal öffnen
  e.preventDefault();
  ACT[el.dataset.act]?.(el, e);
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  FORMS[f.dataset.form]?.(f);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
  if (e.key === 'Enter' && e.target.matches('[data-new-guest]')) { e.preventDefault(); ACT['add-guest-inline'](e.target); }
});
window.addEventListener('hashchange', router);

(async function start() {
  if (!configured) return renderSetup();
  if (/type=recovery/.test(location.hash + location.search)) S.recovery = true;
  let ready = false;
  // Supabase empfiehlt: im Callback keine weiteren Supabase-Aufrufe direkt awaiten → setTimeout
  sb.auth.onAuthStateChange((event, session) => {
    const was = S.session?.user?.id;
    S.session = session;
    if (!ready) return;
    if (event === 'PASSWORD_RECOVERY') { S.recovery = true; setTimeout(router); }
    else if (event === 'SIGNED_OUT') { S.profile = null; S.plan = null; S.authMode = 'login'; setTimeout(router); }
    else if (event === 'SIGNED_IN' && was !== session?.user?.id) { S.profile = null; setTimeout(router); }
  });
  const { data } = await sb.auth.getSession();
  S.session = data.session;
  ready = true;
  if (/access_token|type=|error_description/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');
  router();
})();
