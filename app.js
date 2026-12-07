// =====================================================================
//  Crew v3 – Reisen, Events & Ausflüge gemeinsam planen
//  Kernidee: Wer ist wann wo – und wie kommt er hin.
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
const TEMPLATES = {
  event: { e: '🎉', n: 'Event', d: 'Party, Silvester, Hochzeit: ein Ort, Gäste reisen an und brauchen evtl. Schlafplätze', cls: 'party', emojis: ['🎉', '🎆', '🥳', '🍾', '🎂', '💍', '🎄', '🪩'] },
  roadtrip: { e: '🚗', n: 'Roadtrip', d: 'Gemeinsam unterwegs: Route, Zwischenstopps, Hotels, Leute steigen zu oder früher aus', cls: 'trip', emojis: ['🚗', '🏔️', '🗺️', '🏕️', '🌄', '🛣️', '🚐', '🏰'] },
  group: { e: '⛵', n: 'Gruppenreise', d: 'Segeln, Ski, Airbnb: Anreise, Stationen, Einkaufsliste, Abholungen', cls: 'event', emojis: ['⛵', '🎿', '🏝️', '🏡', '🌍', '🏖️', '🚤', '🍻'] },
};
const MODULES = {
  route: { e: '🗺️', n: 'Route & Stationen', d: 'Mehrere Orte nacheinander, Gruppenfahrten' },
  travel: { e: '✈️', n: 'Reisen', d: 'Anreise, Abreise, Abholung' },
  sleep: { e: '🛏️', n: 'Schlafplätze', d: 'Wer schläft wann wo' },
  program: { e: '🎉', n: 'Programm', d: 'Termine mit Zusagen' },
  lists: { e: '✅', n: 'Listen', d: 'Einkauf, Wer bringt was' },
  map: { e: '📍', n: 'Karte', d: 'Alle Orte auf einer Karte' },
};
const MODES = {
  flight: { e: '✈️', n: 'Flug' }, train: { e: '🚆', n: 'Zug' }, car: { e: '🚗', n: 'Auto' },
  bus: { e: '🚌', n: 'Bus' }, other: { e: '📍', n: 'Sonstiges' },
};
const PHASES = {
  arrival: { e: '🛬', n: 'Anreise', add: 'Anreise eintragen' },
  departure: { e: '🛫', n: 'Abreise', add: 'Abreise eintragen' },
  move: { e: '🚗', n: 'Gruppenfahrt', add: 'Fahrt eintragen' },
  onward: { e: '🧭', n: 'Danach', add: 'Weiterreise eintragen' },
};
const HUES = [255, 160, 30, 200, 330, 95, 0, 45, 280, 185];
const LIST_EMOJIS = ['🛒', '🍾', '🎒', '🍕', '🎁', '🎶', '🧹', '📝'];

// ---------------------------------------------------------------------
//  State & Helfer
// ---------------------------------------------------------------------
const S = {
  session: null, profile: null, plans: [],
  plan: null, parent: null, children: [], members: [], profiles: {},
  parts: [], stations: [], legs: [], stays: [], nights: [], events: [], rsvps: [], lists: [], listItems: [],
  channel: null, channelPlan: null, render: null, authMode: 'login', recovery: false,
};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const chk = ({ data, error }) => { if (error) throw error; return data; };
const uid = () => S.session?.user?.id;
const isOwner = () => S.plan && S.plan.owner_id === uid();
const nn = (v) => (v === '' || v === undefined ? null : v);
const numOrNull = (v) => (v === '' || v == null || isNaN(+v) ? null : +v);
const has = (m) => (S.plan?.modules || []).includes(m);
const tplCls = (p) => TEMPLATES[p?.template]?.cls || 'trip';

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
const parseDate = (s) => { if (!s) return null; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const dKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (k, n) => { const d = parseDate(k); d.setDate(d.getDate() + n); return dKey(d); };
const dateOf = (ts) => (ts ? tsNorm(ts).slice(0, 10) : null);
const toInput = (s) => (s ? tsNorm(s).slice(0, 16) : '');
const fTime = (d) => d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
const fDayShort = (d) => d.toLocaleDateString('de-AT', { weekday: 'short', day: 'numeric', month: 'numeric' });
const fDayLong = (d) => d.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
const fDM = (k) => (k ? parseDate(k).toLocaleDateString('de-AT', { day: 'numeric', month: 'numeric' }) : '?');
const sameDay = (a, b) => a && b && a.toDateString() === b.toDateString();
const minK = (...ks) => ks.filter(Boolean).sort()[0] || null;
const maxK = (...ks) => ks.filter(Boolean).sort().at(-1) || null;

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
  if (today <= b) return { t: 'Läuft gerade', past: false };
  return { t: 'Vorbei', past: true };
}

// --- Personen --------------------------------------------------------
const me = () => S.parts.find((p) => p.user_id && p.user_id === uid());
const part = (id) => S.parts.find((p) => p.id === id);
const pName = (id) => part(id)?.name || '(entfernt)';
const hue = (k) => { let h = 0; for (const c of String(k)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const initials = (n) => String(n).trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
function sortedParts() {
  const m = me();
  return S.parts.slice().sort((a, b) => (a === m ? -1 : b === m ? 1 : a.name.localeCompare(b.name, 'de')));
}
function avatar(id, cls = '') {
  const p = part(id);
  return `<span class="av ${cls} ${p && !p.user_id ? 'open' : ''}" style="--h:${hue(id)}" title="${esc(p?.name)}">${esc(initials(p?.name || '?'))}</span>`;
}
const pChip = (id) => `<span class="chip">${avatar(id)}${esc(pName(id))}${id === me()?.id ? ' <span class="muted">(du)</span>' : ''}</span>`;
function avStack(ids, max = 6) {
  const shown = ids.slice(0, max).map((k) => avatar(k)).join('');
  const more = ids.length > max ? `<span class="av" style="--h:0;filter:grayscale(1)">+${ids.length - max}</span>` : '';
  return `<div class="av-stack">${shown}${more}</div>`;
}
const namesList = (ids) => ids.map(pName).join(', ');

// --- Reisen ----------------------------------------------------------
const legKeyTime = (l) => parseTs(l.phase === 'arrival' ? l.arr_at || l.dep_at : l.dep_at || l.arr_at);
const byTime = (a, b) => (legKeyTime(a) || 9e15) - (legKeyTime(b) || 9e15);
const legsOf = (pid, phase) => S.legs.filter((l) => l.participants.includes(pid) && (!phase || l.phase === phase)).sort(byTime);
const arrivalOf = (pid) => legsOf(pid, 'arrival').at(-1) || null;
const departureOf = (pid) => legsOf(pid, 'departure')[0] || null;
const placeLabel = (code, place) => code && place && !place.includes(code) ? `${place} (${code})` : (place || code || '?');
const shortPlace = (code, place) => code || (place ? place.split(/[,(]/)[0].trim() : '?');
const route = (l) => `${esc(shortPlace(l.dep_code, l.dep_place))} → ${esc(shortPlace(l.arr_code, l.arr_place))}`;
const fmtRef = (r) => { const m = String(r || '').match(/^([A-Z][A-Z0-9]|[0-9][A-Z])(\d+[A-Z]?)$/); return m ? `${m[1]} ${m[2]}` : String(r || ''); };
const normRef = (r) => {
  const s = String(r || '').toUpperCase().replace(/\s+/g, '');
  const m = s.match(/^([A-Z][A-Z0-9]|[0-9][A-Z])(\d{1,4})([A-Z]?)$/);
  return m ? m[1] + parseInt(m[2], 10) + m[3] : s;
};
function companions(l, pid) {
  const set = new Set(l.participants.filter((x) => x !== pid));
  if (l.ref) {
    const d = dateOf(l.dep_at || l.arr_at);
    S.legs.filter((o) => o !== l && o.ref && normRef(o.ref) === normRef(l.ref) && dateOf(o.dep_at || o.arr_at) === d)
      .forEach((o) => o.participants.forEach((x) => x !== pid && set.add(x)));
  }
  return [...set];
}
const pickupOpen = (l) => l.phase === 'arrival' && l.needs_pickup && !l.pickup_by;

// --- Stationen & Anwesenheit ------------------------------------------
const stationsSorted = () => S.stations.slice().sort((a, b) => (a.start_date || '9').localeCompare(b.start_date || '9'));
const station = (id) => S.stations.find((s) => s.id === id);
const stationHue = (id) => HUES[Math.max(0, stationsSorted().findIndex((s) => s.id === id)) % HUES.length];
const planStart = () => minK(S.plan.start_date, ...S.stations.map((s) => s.start_date));
const planEnd = () => maxK(S.plan.end_date, ...S.stations.map((s) => s.end_date));

// Zeitraum einer Person: manuell > aus An-/Abreise > ganzer Plan (unbekannt)
function presence(pid) {
  const p = part(pid), a = arrivalOf(pid), d = departureOf(pid), mv = legsOf(pid, 'move');
  // Gruppenfahrten zählen als bekannt: ab der ersten Fahrt dabei, ohne Abreise bis Planende
  const fromT = dateOf(a?.arr_at || a?.dep_at) || dateOf(mv[0]?.dep_at || mv[0]?.arr_at);
  const toT = dateOf(d?.dep_at || d?.arr_at) || (mv.length ? planEnd() : null);
  const from = p?.from_date || fromT || planStart();
  const to = p?.to_date || toT || planEnd();
  const src = p?.from_date || p?.to_date ? 'manual' : (fromT || toT) ? 'travel' : 'unknown';
  return { from, to, src, known: src !== 'unknown' };
}
function planDays() {
  let a = planStart(), b = planEnd();
  for (const p of S.parts) { const pr = presence(p.id); a = minK(a, pr.from); b = maxK(b, pr.to); }
  if (!a || !b || b < a) return [];
  const out = [];
  for (let k = a; k <= b && out.length < 60; k = addDays(k, 1)) out.push(k);
  return out;
}
const planNights = () => planDays().slice(0, -1);
const presentNights = (pid, nights = planNights()) => { const pr = presence(pid); return nights.filter((n) => n >= pr.from && n < pr.to); };
const presentOn = (pid, day) => { const pr = presence(pid); return day >= pr.from && day <= pr.to; };
function stationOnNight(n) { return stationsSorted().filter((s) => s.start_date && s.end_date && s.start_date <= n && n < s.end_date).at(-1) || null; }
function stationOnDay(d) { return stationsSorted().filter((s) => s.start_date && s.end_date && s.start_date <= d && d <= s.end_date).at(-1) || null; }

// Schlafen
const stay = (id) => S.stays.find((s) => s.id === id);
const stayHue = (id) => HUES[(Math.max(0, S.stays.findIndex((s) => s.id === id)) + 1) % HUES.length];
const stayShort = (s) => (s?.name || '?').replace(/^(bei|im|in der|in|beim)\s+/i, '').slice(0, 18);
const nightOf = (pid, n) => S.nights.find((x) => x.participant_id === pid && x.night === n);
function implicitStay(n) {
  const st = stationOnNight(n);
  return S.stays.find((s) => s.everyone && (st ? s.station_id === st.id : !s.station_id)) || null;
}
function nightStay(pid, n) {
  const x = nightOf(pid, n);
  if (x) return { stay: stay(x.stay_id), implicit: false };
  const im = implicitStay(n);
  return im ? { stay: im, implicit: true } : null;
}
function sleepSummary(pid) {
  if (part(pid)?.local) return { pres: [], counts: {}, missing: 0, home: true };
  const pres = presentNights(pid), known = presence(pid).known;
  const counts = {}; let missing = 0, unknown = 0;
  for (const n of pres) {
    const ns = nightStay(pid, n);
    if (ns?.stay) counts[ns.stay.id] = (counts[ns.stay.id] || 0) + 1;
    else if (known) missing++; else unknown++;
  }
  return { pres, counts, missing, unknown, known };
}

// Gemeinsam ankommen/abfahren
function shareGroups(phase) {
  const cands = S.legs.filter((l) => l.phase === phase && l.participants.length)
    .map((l) => {
      const t = phase === 'arrival' ? parseTs(l.arr_at) : parseTs(l.dep_at);
      const loc = ((phase === 'arrival' ? (l.arr_code || l.arr_place) : (l.dep_code || l.dep_place)) || '').trim().toLowerCase();
      return { l, t, loc };
    })
    .filter((c) => c.t && c.loc).sort((a, b) => a.t - b.t);
  const groups = [];
  for (const c of cands) {
    const g = groups.find((g) => g.loc === c.loc && sameDay(g.t, c.t) && Math.abs(g.last - c.t) <= 90 * 60e3);
    if (g) { g.legs.push(c.l); g.last = c.t; } else groups.push({ loc: c.loc, t: c.t, last: c.t, legs: [c.l] });
  }
  return groups.filter((g) => g.legs.length > 1).map((g) => ({
    ...g, label: phase === 'arrival' ? shortPlace(g.legs[0].arr_code, g.legs[0].arr_place) : shortPlace(g.legs[0].dep_code, g.legs[0].dep_place),
    people: [...new Set(g.legs.flatMap((l) => l.participants))],
  })).filter((g) => g.people.length > 1 && g.legs.some((l) => !l.ref || g.legs.some((o) => o !== l && normRef(o.ref) !== normRef(l.ref))));
}

// --- Links ------------------------------------------------------------
const mapsUrl = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const flightUrl = (r) => `https://www.flightradar24.com/data/flights/${encodeURIComponent(normRef(r).toLowerCase())}`;
const inviteUrl = () => `${location.origin}${location.pathname}#/join/${S.plan.invite_code}`;

// ---------------------------------------------------------------------
//  Externe Dienste: Flugsuche & Geocoding (gratis, ohne Key)
// ---------------------------------------------------------------------
async function fetchJson(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? await r.json() : null; }
  catch { return null; } finally { clearTimeout(t); }
}
async function adsbdbRoute(ref) {
  const get = async (cs) => (await fetchJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`))?.response?.flightroute || null;
  let fr = await get(ref);
  if (!fr) {
    const m = ref.match(/^([A-Z][A-Z0-9]|[0-9][A-Z])(\d+[A-Z]?)$/);
    if (m) {
      const a = (await fetchJson(`https://api.adsbdb.com/v0/airline/${m[1]}`))?.response;
      const icao = Array.isArray(a) ? a[0]?.icao : a?.icao;
      if (icao) fr = await get(icao + m[2]);
    }
  }
  if (!fr?.origin || !fr?.destination) return null;
  const ap = (x) => ({ code: x.iata_code || x.icao_code, name: x.municipality || x.name, lat: x.latitude, lng: x.longitude });
  return { dep: ap(fr.origin), arr: ap(fr.destination) };
}
async function lookupFlight(refRaw, date) {
  const ref = normRef(refRaw);
  if (date) {
    const exact = chk(await sb.from('flight_cache').select('*').eq('ref', ref).eq('date', date).maybeSingle());
    if (exact?.dep_time) return { ...exact, src: 'exact' };
  }
  const prev = chk(await sb.from('flight_cache').select('*').eq('ref', ref).order('date', { ascending: false }).limit(1))?.[0];
  if (prev?.dep_code && prev?.arr_code) return { ...prev, src: 'previous' };
  const r = await adsbdbRoute(ref);
  if (r) return {
    src: 'route', dep_code: r.dep.code, dep_name: r.dep.name, dep_lat: r.dep.lat, dep_lng: r.dep.lng,
    arr_code: r.arr.code, arr_name: r.arr.name, arr_lat: r.arr.lat, arr_lng: r.arr.lng,
  };
  return null;
}
async function geocode(q) {
  if (!q) return null;
  const j = await fetchJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=de&q=${encodeURIComponent(q)}`);
  return j?.[0] ? { lat: +j[0].lat, lng: +j[0].lon } : null;
}

// ---------------------------------------------------------------------
//  Daten laden
// ---------------------------------------------------------------------
async function loadProfile() {
  S.profile = chk(await sb.from('profiles').select('*').eq('id', uid()).maybeSingle()) || { id: uid(), display_name: S.session.user.email.split('@')[0] };
}
async function loadPlans() {
  S.plans = chk(await sb.from('plans').select('*').order('start_date', { ascending: true, nullsFirst: false }));
}
async function loadPlan(id) {
  const plan = chk(await sb.from('plans').select('*').eq('id', id).maybeSingle());
  if (!plan) { S.plan = null; return; }
  const q = (t, o) => { let x = sb.from(t).select('*').eq('plan_id', id); if (o) x = x.order(o); return x; };
  const [members, parts, stations, legs, stays, nights, events, rsvps, lists, listItems, children] = (await Promise.all([
    q('plan_members'), q('participants', 'created_at'), q('stations', 'start_date'), q('legs'), q('stays', 'created_at'), q('nights'),
    q('events'), q('rsvps'), q('lists', 'created_at'), q('list_items', 'created_at'),
    sb.from('plans').select('*').eq('parent_id', id),
  ])).map(chk);
  const parent = plan.parent_id ? chk(await sb.from('plans').select('*').eq('id', plan.parent_id).maybeSingle()) : null;
  const ids = members.map((m) => m.user_id);
  const profs = ids.length ? chk(await sb.from('profiles').select('*').in('id', ids)) : [];
  legs.forEach((l) => (l.participants = l.participants || []));
  plan.modules = plan.modules || [];
  Object.assign(S, {
    plan, parent, children, members, parts, stations, legs, stays, nights, events, rsvps, lists, listItems,
    profiles: Object.fromEntries(profs.map((p) => [p.id, p])),
  });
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
      reloadTimer = setTimeout(() => { if (S.plan?.id === id && !$('#sheet-root').innerHTML) refresh().catch(() => {}); }, 500);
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
    try { const pid = chk(await sb.rpc('join_plan', { p_code: pending })); return go('/p/' + pid); }
    catch (e) { fail(e); return go('/'); }
  }
  try {
    if (!seg.length) { unsubscribe(); S.plan = null; return await renderHome(); }
    if (seg[0] === 'me') return await renderMe();
    if (seg[0] === 'p' && seg[1]) {
      if (S.plan?.id !== seg[1]) { showLoading(); await loadPlan(seg[1]); }
      if (!S.plan) { toast('Plan nicht gefunden', true); return go('/'); }
      if (!me()) return renderWhoAreYou();
      const v = seg[2];
      if (v === 'g') return renderGuest(seg[3]);
      if (v === 's') return renderStation(seg[3]);
      if (v === 'travel') return renderTravel(seg[3] || 'arrival');
      if (v === 'sleep') return renderSleep();
      if (v === 'program') return renderProgram();
      if (v === 'map') return renderMap();
      if (v === 'more') return renderMore();
      if (v === 'list') return renderList(seg[3]);
      return renderOverview();
    }
    go('/');
  } catch (e) {
    fail(e);
    show(`<div class="card empty" style="margin-top:60px"><div class="e-emoji">😕</div><b>Das hat nicht geklappt</b><br><span class="small">${esc(e?.message)}</span><br><br><button class="btn" data-act="reload">Neu laden</button></div>`);
  }
}
const showLoading = () => { $('#view').innerHTML = '<div class="spinner"></div>'; $('#tabbar-root').innerHTML = ''; };
function show(html, tabs = '') { $('#view').innerHTML = html; $('#tabbar-root').innerHTML = tabs; }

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
      <div class="badge-emoji ${tplCls(p)}">${esc(p.emoji)}</div>
      <div class="grow"><h3>${esc(p.title)}</h3>
        <div class="small muted">${esc(TEMPLATES[p.template]?.n || '')} · ${esc(planDates(p))}${p.location ? ' · ' + esc(p.location) : ''}</div>
        ${p.parent_id ? '<div class="tiny muted">↳ Folgeplan</div>' : ''}
        ${c && !c.past ? `<div class="chip accent tiny" style="margin-top:6px">${esc(c.t)}</div>` : ''}</div>
      <div class="muted">›</div></a>`;
  };
  const name = S.profile?.display_name?.split(' ')[0] || '';
  show(`
    <div class="topbar"><div class="brand grow"><span class="logo">👥</span> Crew</div>
      <a class="icon-btn" href="#/me" style="text-decoration:none" title="Profil">👤</a></div>
    <h1 style="margin-top:12px">Hallo ${esc(name)} 👋</h1>
    <p class="muted" style="margin:6px 0 18px">Was planen wir als Nächstes?</p>
    <div class="row"><button class="btn grow" data-act="new-plan">＋ Neuer Plan</button><button class="btn ghost" data-act="join-code">🔗 Code</button></div>
    <div class="section">${upcoming.length ? `<div class="section-head"><h2>Anstehend</h2></div>${upcoming.map(card).join('')}`
      : `<div class="card empty"><div class="e-emoji">🗺️</div><b>Noch keine Pläne</b><br><span class="small">Leg einen Plan an oder tritt mit einem Einladungscode bei.</span></div>`}</div>
    ${past.length ? `<div class="section"><div class="section-head"><h2>Vergangen</h2></div>${past.map(card).join('')}</div>` : ''}
  `);
}

// ---------------------------------------------------------------------
//  „Wer bist du?“
// ---------------------------------------------------------------------
function renderWhoAreYou() {
  S.render = renderWhoAreYou;
  const open = S.parts.filter((p) => !p.user_id).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const myName = S.profiles[uid()]?.display_name || S.profile?.display_name || '';
  const sub = (p) => {
    const bits = [];
    const pr = presence(p.id); if (pr.known) bits.push(`📅 ${fDM(pr.from)}–${fDM(pr.to)}`);
    if (arrivalOf(p.id)) bits.push('🛬 Anreise eingetragen');
    return bits.join(' · ') || 'Noch nichts eingetragen';
  };
  show(`
    <div class="topbar"><a class="icon-btn" href="#/" style="text-decoration:none">‹</a><div class="title"></div></div>
    <div class="hero ${tplCls(S.plan)}" style="padding:18px"><div class="emoji" style="font-size:34px">${esc(S.plan.emoji)}</div>
      <h2 style="color:#fff;margin-top:8px">${esc(S.plan.title)}</h2><div class="meta">${esc(planDates(S.plan))}${S.plan.location ? ' · ' + esc(S.plan.location) : ''}</div></div>
    <h1 style="margin-top:26px">Wer bist du?</h1>
    <p class="muted" style="margin:6px 0 16px">Wenn der Organisator dich schon angelegt hat, wähle dein Profil. Dann gehören die eingetragenen Daten dir.</p>
    ${open.length ? open.map((p) => `<button class="card tap who" data-act="claim" data-id="${p.id}">
        ${avatar(p.id, 'lg')}<div class="grow" style="text-align:left"><h3>${esc(p.name)}</h3><div class="small muted">${esc(sub(p))}</div></div><span class="btn sm">Das bin ich</span></button>`).join('')
      : '<div class="card muted small">Es gibt keine offenen Profile.</div>'}
    <div class="section"><div class="section-head"><h2>Ich bin neu</h2></div>
      <form class="card" data-form="add-self"><label class="f" style="margin-top:0"><span>Dein Name im Plan</span>
        <input class="input" name="name" required value="${esc(myName)}"></label>
        <button class="btn block" style="margin-top:14px">Beitreten</button></form></div>
  `);
}

// ---------------------------------------------------------------------
//  Gemeinsame Bausteine
// ---------------------------------------------------------------------
function tabbar(active) {
  const id = S.plan.id;
  const t = (key, href, ico, label) => `<a href="#/p/${id}${href}" class="${active === key ? 'on' : ''}"><span class="ti">${ico}</span>${label}</a>`;
  return `<nav class="tabbar">
    ${t('home', '', '🏠', 'Übersicht')}
    ${has('travel') ? t('travel', '/travel', '✈️', 'Reisen') : ''}
    ${has('sleep') ? t('sleep', '/sleep', '🛏️', 'Schlafen') : ''}
    ${has('program') ? t('program', '/program', '🎉', 'Programm') : ''}
    ${has('map') ? t('map', '/map', '📍', 'Karte') : ''}
    ${!has('map') || !has('program') || !has('sleep') || !has('travel') ? t('more', '/more', '⚙️', 'Mehr') : ''}</nav>`;
}
function planTopbar(title = '', back = '#/', gear = true) {
  return `<div class="topbar">
    <a class="icon-btn" href="${back}" style="text-decoration:none" aria-label="Zurück">‹</a>
    <div class="title">${esc(title)}</div>
    ${gear ? `<a class="icon-btn" href="#/p/${S.plan.id}/more" style="text-decoration:none" aria-label="Mehr">⚙️</a>` : ''}
  </div>`;
}
const empty = (e, t, d, btn = '') => `<div class="card empty"><div class="e-emoji">${e}</div><b>${t}</b><br><span class="small">${d}</span>${btn ? `<div style="margin-top:14px">${btn}</div>` : ''}</div>`;
const linkify = (s) => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

function legLine(l, pid) {
  if (!l) return '';
  const t = legKeyTime(l);
  const comp = pid ? companions(l, pid) : [];
  return `<div><b>${t ? `${esc(fDayShort(t))} · ${esc(fTime(t))}` : 'Zeit offen'}</b> · ${MODES[l.mode].e} ${l.ref ? `<span class="mono">${esc(fmtRef(l.ref))}</span> · ` : ''}${route(l)}</div>
    ${comp.length ? `<div class="small muted">mit ${esc(namesList(comp))}</div>` : ''}
    ${l.phase === 'arrival' && l.pickup_by ? `<div class="small muted">🚗 ${esc(pName(l.pickup_by))} holt ab</div>` : ''}
    ${pickupOpen(l) ? '<div class="small warn-text">Abholung noch offen</div>' : ''}`;
}

// ---------------------------------------------------------------------
//  Zeitleiste „Wer ist wann wo“
// ---------------------------------------------------------------------
function timelineHtml() {
  const days = planDays();
  if (!days.length) return `<div class="hint warn"><span class="h-emoji">📅</span><div>Für die Zeitleiste fehlt ein Datum. ${isOwner() ? `<a href="#/p/${S.plan.id}/more">Plan-Datum setzen</a>` : ''}</div></div>`;
  const N = days.length, col = (d) => days.indexOf(d) + 2;
  const parts = sortedParts();
  let row = 1, html = '';
  // Kopfzeile
  html += `<div class="tl-name" style="grid-row:${row}"></div>` + days.map((d, i) => {
    const dt = parseDate(d), wk = dt.toLocaleDateString('de-AT', { weekday: 'short' }).slice(0, 2);
    const ev = S.events.some((e) => dateOf(e.start_at) === d);
    return `<div class="tl-day ${dt.getDay() % 6 === 0 ? 'we' : ''}" style="grid-row:${row};grid-column:${i + 2}">${wk}<b>${dt.getDate()}.</b>${ev ? '<i class="tl-ev"></i>' : ''}</div>`;
  }).join('');
  row++;
  // Stationen
  const sts = stationsSorted().filter((s) => s.start_date && s.end_date);
  if (sts.length) {
    html += `<div class="tl-name tiny muted" style="grid-row:${row}">Orte</div>`;
    for (const s of sts) {
      const a = maxK(s.start_date, days[0]), b = minK(s.end_date, days.at(-1));
      if (a > b) continue;
      html += `<a class="tl-bar tl-st" href="#/p/${S.plan.id}/s/${s.id}" style="grid-row:${row};grid-column:${col(a)}/${col(b) + 1};--h:${stationHue(s.id)}">${esc(s.name)}</a>`;
    }
    row++;
  }
  // Personen
  for (const p of parts) {
    const pr = presence(p.id), a = arrivalOf(p.id), d = departureOf(p.id);
    html += `<a class="tl-name" href="#/p/${S.plan.id}/g/${p.id}" style="grid-row:${row}">${avatar(p.id)}<span>${esc(p.name.split(' ')[0])}</span></a>`;
    const inDays = days.filter((x) => x >= pr.from && x <= pr.to);
    if (!inDays.length) { row++; continue; }
    // Segmente nach Station
    const segs = [];
    for (const x of inDays) {
      const st = p.local ? null : stationOnDay(x);
      const k = st?.id || '-';
      if (segs.length && segs.at(-1).k === k) segs.at(-1).to = x; else segs.push({ k, st, from: x, to: x });
    }
    segs.forEach((g, i) => {
      const first = i === 0, last = i === segs.length - 1;
      const left = first && a ? `${MODES[a.mode].e}${a.arr_at ? ' ' + fTime(parseTs(a.arr_at)) : ''}${pickupOpen(a) ? ' ⚠︎' : ''}` : '';
      const right = last && d ? `${d.dep_at ? fTime(parseTs(d.dep_at)) + ' ' : ''}${MODES[d.mode].e}` : '';
      const cls = p.local ? 'local' : !pr.known ? 'unknown' : '';
      html += `<a class="tl-bar ${cls}" href="#/p/${S.plan.id}/g/${p.id}" style="grid-row:${row};grid-column:${col(g.from)}/${col(g.to) + 1};--h:${g.st ? stationHue(g.st.id) : 220}">
        <span>${esc(left || (p.local && first ? 'zu Hause' : !pr.known && first ? 'noch offen' : ''))}</span><span>${esc(right)}</span></a>`;
    });
    row++;
  }
  return `<div class="tl-wrap"><div class="gantt" style="grid-template-columns:86px repeat(${N}, minmax(36px, 1fr));min-width:${86 + N * 38}px">${html}</div></div>
    <div class="tl-legend tiny muted"><span><i class="tl-key"></i>Anwesend (Farbe = Ort)</span><span><i class="tl-key unknown"></i>noch keine Reisedaten</span><span><i class="tl-key local"></i>zu Hause</span></div>`;
}

// ---------------------------------------------------------------------
//  Übersicht (Hauptbildschirm)
// ---------------------------------------------------------------------
function renderOverview() {
  S.render = renderOverview;
  const p = S.plan, c = countdown(p), parts = sortedParts();
  const travelers = parts.filter((x) => !x.local);
  const noArr = has('travel') ? travelers.filter((x) => !arrivalOf(x.id) && !x.from_date && !legsOf(x.id, 'move').length) : [];
  const pickups = S.legs.filter(pickupOpen);
  const openNights = has('sleep') ? parts.reduce((s, x) => s + sleepSummary(x.id).missing, 0) : 0;
  const alerts = [
    noArr.length && `<a class="alert" href="#/p/${p.id}/travel/arrival">🛬 <b>${noArr.length}</b> ohne Anreise</a>`,
    pickups.length && `<a class="alert" href="#/p/${p.id}/travel/arrival">🚗 <b>${pickups.length}</b> Abholung offen</a>`,
    openNights && `<a class="alert" href="#/p/${p.id}/sleep">🛏️ <b>${openNights}</b> ${openNights === 1 ? 'Nacht' : 'Nächte'} ohne Platz</a>`,
  ].filter(Boolean);

  const sts = stationsSorted();
  const moves = S.legs.filter((l) => l.phase === 'move').sort(byTime);
  const showStations = has('route') || sts.length > 1;
  const stationCard = (s) => {
    const nightsAt = planNights().filter((n) => stationOnNight(n)?.id === s.id);
    const who = S.parts.filter((x) => !x.local && s.start_date && planDays().some((d) => d >= s.start_date && d <= (s.end_date || d) && presentOn(x.id, d) && stationOnDay(d)?.id === s.id));
    const hotel = S.stays.filter((x) => x.station_id === s.id);
    return `<a class="card tap station" href="#/p/${p.id}/s/${s.id}" style="text-decoration:none;--h:${stationHue(s.id)}">
      <div class="row"><span class="dot" style="--h:${stationHue(s.id)}"></span><div class="grow"><b>${esc(s.name)}</b>
        <div class="small muted">${s.start_date ? `${esc(fDayShort(parseDate(s.start_date)))} – ${esc(fDayShort(parseDate(s.end_date || s.start_date)))}` : 'Datum offen'}${nightsAt.length ? ` · ${nightsAt.length} ${nightsAt.length === 1 ? 'Nacht' : 'Nächte'}` : ''}</div></div>
        ${who.length ? avStack(who.map((x) => x.id), 5) : ''}</div>
      ${hotel.length ? `<div class="small" style="margin-top:8px">🛏️ ${hotel.map((h) => esc(h.name) + (h.everyone ? '' : '')).join(', ')}</div>` : ''}
    </a>`;
  };
  const moveRow = (l) => `<div class="move tap" data-act="edit-leg" data-id="${l.id}">${MODES[l.mode].e} <b>${legKeyTime(l) ? esc(fDayShort(legKeyTime(l)) + ' ' + fTime(legKeyTime(l))) : 'Zeit offen'}</b> · ${route(l)}${l.participants.length && l.participants.length < travelers.length ? ` <span class="muted">(${esc(namesList(l.participants))})</span>` : ''}</div>`;
  // Stationen und Fahrten chronologisch mischen
  const routeItems = [...sts.map((s) => ({ k: s.start_date || '9', h: stationCard(s) })), ...moves.map((l) => ({ k: tsNorm(l.dep_at || l.arr_at || '9999').slice(0, 16), h: moveRow(l) }))]
    .sort((a, b) => a.k.localeCompare(b.k));

  const guestRow = (x) => {
    const pr = presence(x.id), a = arrivalOf(x.id), d = departureOf(x.id), s = sleepSummary(x.id);
    const sleepTxt = Object.entries(s.counts).map(([sid, k]) => `${esc(stay(sid)?.name)} (${k})`).join(', ');
    return `<a class="card tap guest" href="#/p/${p.id}/g/${x.id}" style="text-decoration:none">
      <div class="row">${avatar(x.id, 'lg')}<div class="grow"><b>${esc(x.name)}</b>${x.id === me()?.id ? ' <span class="muted small">(du)</span>' : ''}
        <div class="small muted">${x.local ? '🏠 vor Ort zu Hause' : pr.known ? `📅 ${fDM(pr.from)} – ${fDM(pr.to)}` : 'Zeitraum noch offen'}${!x.user_id ? ' · Profil offen' : ''}</div></div><span class="muted">›</span></div>
      ${has('travel') && a ? `<div class="g-row"><span class="gi">🛬</span><div class="grow">${legLine(a, x.id)}</div></div>` : ''}
      ${has('sleep') && !x.local && (sleepTxt || s.missing) ? `<div class="g-row"><span class="gi">🛏️</span><div class="grow">${sleepTxt}${s.missing ? `${sleepTxt ? '<br>' : ''}<span class="warn-text">${s.missing} ${s.missing === 1 ? 'Nacht' : 'Nächte'} ohne Platz</span>` : ''}</div></div>` : ''}
      ${has('travel') && d ? `<div class="g-row"><span class="gi">🛫</span><div class="grow">${legLine(d, x.id)}</div></div>` : ''}
    </a>`;
  };

  show(`
    ${planTopbar('', '#/')}
    <div class="hero ${tplCls(p)}" style="padding:20px">
      <div class="row" style="align-items:flex-start"><div class="emoji" style="font-size:36px">${esc(p.emoji)}</div><div class="grow"></div>
        <button class="btn white sm" data-act="invite">＋ Einladen</button></div>
      <h1 style="font-size:26px">${esc(p.title)}</h1>
      <div class="meta">${esc(planDates(p))}${p.location ? ' · 📍 ' + esc(p.location) : ''}</div>
      ${c ? `<div class="count">⏳ ${esc(c.t)}</div>` : ''}
      ${S.parent ? `<a class="tiny" href="#/p/${S.parent.id}" style="color:#fff;display:block;margin-top:10px">↩ Folgeplan von ${esc(S.parent.title)}</a>` : ''}
    </div>
    ${alerts.length ? `<div class="alerts">${alerts.join('')}</div>` : ''}

    <div class="section"><div class="section-head"><h2>Wer ist wann wo</h2><button class="link-btn small" data-act="new-part">＋ Person</button></div>
      <div class="card" style="padding:12px 0 10px">${timelineHtml()}</div></div>

    ${showStations ? `<div class="section"><div class="section-head"><h2>${has('route') ? 'Route' : 'Orte'}</h2>
        <div class="row" style="gap:14px">${has('route') ? '<button class="link-btn small" data-act="new-move">＋ Fahrt</button>' : ''}<button class="link-btn small" data-act="new-station">＋ Ort</button></div></div>
      ${routeItems.length ? routeItems.map((x) => x.h).join('') : empty('🗺️', 'Noch keine Stationen', 'Leg die Orte an, an denen ihr seid, z. B. Zwischenstopps mit Hotel.')}</div>` : ''}

    <div class="section"><div class="section-head"><h2>Leute <span class="muted" style="font-weight:600">${parts.length}</span></h2><button class="link-btn small" data-act="invite">Einladen</button></div>
      ${parts.map(guestRow).join('')}</div>

    ${has('lists') ? `<div class="section"><div class="section-head"><h2>Listen</h2><button class="link-btn small" data-act="new-list">＋ Liste</button></div>
      <div class="grid">${S.lists.map((l) => {
        const its = S.listItems.filter((i) => i.list_id === l.id);
        const done = its.filter((i) => i.done).length;
        return `<a class="tile" href="#/p/${p.id}/list/${l.id}" style="text-decoration:none"><span class="t-emoji">${esc(l.emoji)}</span><span class="t-name">${esc(l.name)}</span>
          <span class="t-sub">${its.length ? `${done}/${its.length} erledigt` : 'Noch leer'}</span></a>`;
      }).join('')}</div></div>` : ''}

    ${p.info ? `<div class="section"><div class="section-head"><h2>Info</h2></div><div class="card info-text">${linkify(esc(p.info))}</div></div>` : ''}
  `, tabbar('home'));
}

// ---------------------------------------------------------------------
//  Station
// ---------------------------------------------------------------------
function renderStation(sid) {
  const s = station(sid);
  if (!s) return go('/p/' + S.plan.id);
  S.render = () => renderStation(sid);
  const days = planDays().filter((d) => s.start_date && d >= s.start_date && d <= (s.end_date || s.start_date));
  const who = sortedParts().filter((x) => days.some((d) => presentOn(x.id, d) && stationOnDay(d)?.id === s.id));
  const stays = S.stays.filter((x) => x.station_id === s.id);
  const evs = S.events.filter((e) => e.station_id === s.id || (!e.station_id && days.includes(dateOf(e.start_at)) && stationOnDay(dateOf(e.start_at))?.id === s.id))
    .sort((a, b) => (parseTs(a.start_at) || 9e15) - (parseTs(b.start_at) || 9e15));
  const ins = S.legs.filter((l) => ['arrival', 'move'].includes(l.phase) && dateOf(l.arr_at || l.dep_at) && days.includes(dateOf(l.arr_at || l.dep_at))).sort(byTime);
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <div class="row between" style="margin-bottom:4px"><h1><span class="dot big" style="--h:${stationHue(s.id)}"></span> ${esc(s.name)}</h1>
      <button class="icon-btn" data-act="edit-station" data-id="${s.id}">✏️</button></div>
    <p class="muted" style="margin:0 0 6px">${s.start_date ? `${esc(fDayLong(parseDate(s.start_date)))} – ${esc(fDayLong(parseDate(s.end_date || s.start_date)))}` : 'Datum offen'}</p>
    ${s.place ? `<a class="small" href="${mapsUrl(s.place)}" target="_blank" rel="noopener">📍 ${esc(s.place)}</a>` : ''}
    ${s.notes ? `<p class="small" style="white-space:pre-wrap">${esc(s.notes)}</p>` : ''}

    <div class="section"><div class="section-head"><h2>🛏️ Unterkunft</h2><button class="link-btn small" data-act="new-stay" data-station="${s.id}">＋ Unterkunft</button></div>
      ${stays.length ? stays.map((h) => `<div class="card tap" data-act="edit-stay" data-id="${h.id}" style="padding:12px 14px"><b>${esc(h.name)}</b>
        ${h.everyone ? '<span class="chip good tiny" style="margin-left:6px">alle schlafen hier</span>' : h.capacity ? `<span class="chip tiny" style="margin-left:6px">${h.capacity} Plätze</span>` : ''}
        ${h.address ? `<div class="small muted">📍 ${esc(h.address)}</div>` : ''}${h.notes ? `<div class="small muted">${esc(h.notes)}</div>` : ''}</div>`).join('')
      : '<div class="card small muted">Keine Unterkunft eingetragen.</div>'}</div>

    <div class="section"><div class="section-head"><h2>👥 Dabei (${who.length})</h2></div>
      <div class="card" style="padding:6px 14px">${who.map((x, i) => {
        const pr = presence(x.id), from = maxK(pr.from, s.start_date), to = minK(pr.to, s.end_date);
        return `<a class="row" href="#/p/${S.plan.id}/g/${x.id}" style="padding:9px 0;text-decoration:none;${i ? 'border-top:1px solid var(--line)' : ''}">${avatar(x.id)}<div class="grow"><b>${esc(x.name)}</b></div>
          <span class="small muted">${from === s.start_date && to === s.end_date ? 'ganze Zeit' : `${fDM(from)} – ${fDM(to)}`}</span></a>`;
      }).join('') || '<div class="small muted" style="padding:10px 0">Noch niemand.</div>'}</div></div>

    ${ins.length ? `<div class="section"><div class="section-head"><h2>🛬 Ankünfte</h2></div>${ins.map((l) => `<div class="card tap" data-act="edit-leg" data-id="${l.id}" style="padding:12px 14px">${legLine(l)}<div class="small muted">${esc(namesList(l.participants))}</div></div>`).join('')}</div>` : ''}

    ${has('program') ? `<div class="section"><div class="section-head"><h2>🎉 Programm</h2><button class="link-btn small" data-act="new-event" data-station="${s.id}">＋ Termin</button></div>
      ${evs.length ? evs.map((e) => `<div class="card tap" data-act="event" data-id="${e.id}" style="padding:12px 14px"><b>${e.start_at ? esc(fDayShort(parseTs(e.start_at)) + ' ' + fTime(parseTs(e.start_at))) + ' · ' : ''}${esc(e.title)}</b>${e.place ? `<div class="small muted">📍 ${esc(e.place)}</div>` : ''}</div>`).join('') : '<div class="card small muted">Noch nichts geplant.</div>'}</div>` : ''}
  `, tabbar('home'));
}

// ---------------------------------------------------------------------
//  Person
// ---------------------------------------------------------------------
function renderGuest(pid) {
  const x = part(pid);
  if (!x) return go('/p/' + S.plan.id);
  S.render = () => renderGuest(pid);
  const isMe = x.id === me()?.id, pr = presence(pid), s = sleepSummary(pid);
  const legCard = (l) => `<div class="card tap" data-act="edit-leg" data-id="${l.id}" style="padding:12px 14px">
      <div class="row" style="align-items:flex-start"><div class="ico">${MODES[l.mode].e}</div><div class="grow">${legLine(l, pid)}
      ${l.notes ? `<div class="small muted" style="margin-top:4px">${esc(l.notes)}</div>` : ''}</div></div></div>`;
  const phaseBlock = (ph) => {
    const ls = legsOf(pid, ph);
    if (ph === 'onward' && !ls.length) return `<button class="btn plain block" style="margin-top:10px" data-act="new-leg" data-phase="onward" data-pid="${pid}">🧭 Weiterreise danach eintragen</button>`;
    return `<div class="section"><div class="section-head"><h2>${PHASES[ph].e} ${PHASES[ph].n}</h2>
      <button class="link-btn small" data-act="new-leg" data-phase="${ph}" data-pid="${pid}">＋ Abschnitt</button></div>
      ${ls.length ? ls.map(legCard).join('') : `<button class="card tap add-card" data-act="new-leg" data-phase="${ph}" data-pid="${pid}">＋ ${PHASES[ph].add}</button>`}
      ${ph === 'onward' && ls.length ? `<button class="btn ghost block" style="margin-top:10px" data-act="followup" data-pid="${pid}">🧭 Daraus einen Folgeplan machen</button>` : ''}
    </div>`;
  };
  const pickupsDone = S.legs.filter((l) => l.pickup_by === pid);
  const moves = legsOf(pid, 'move');
  const evs = S.events.slice().sort((a, b) => (parseTs(a.start_at) || 9e15) - (parseTs(b.start_at) || 9e15)).filter((e) => !e.start_at || presentOn(pid, dateOf(e.start_at)) || x.local);
  const tasks = S.listItems.filter((i) => i.participant_id === pid);
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <div class="row" style="margin:6px 0 4px">${avatar(pid, 'xl')}
      <div class="grow"><h1 style="font-size:26px">${esc(x.name)}${isMe ? ' <span class="muted" style="font-size:16px">(du)</span>' : ''}</h1>
      <div class="small muted">${x.user_id ? `✓ Mit Account verknüpft${S.profiles[x.user_id] ? ` (${esc(S.profiles[x.user_id].display_name)})` : ''}` : 'Profil noch nicht übernommen'}</div>
      ${x.note ? `<div class="small" style="margin-top:4px">${esc(x.note)}</div>` : ''}</div>
      <button class="icon-btn" data-act="edit-part" data-id="${pid}" aria-label="Bearbeiten">✏️</button></div>

    <div class="card tap" data-act="edit-part" data-id="${pid}" style="margin-top:14px">
      <div class="row"><div class="ico">${x.local ? '🏠' : '📅'}</div><div class="grow">
        <b>${x.local ? 'Vor Ort zu Hause' : `${pr.known ? '' : 'vermutlich '}${esc(fDayShort(parseDate(pr.from)))} – ${esc(fDayShort(parseDate(pr.to)))}`}</b>
        <div class="small muted">${x.local ? 'Braucht keinen Schlafplatz' : pr.src === 'manual' ? 'Zeitraum manuell gesetzt' : pr.src === 'travel' ? 'Aus An- und Abreise berechnet' : 'Noch keine Reisedaten, daher ganzer Zeitraum angenommen'}</div></div>
        <span class="muted small">ändern</span></div></div>

    ${has('travel') ? phaseBlock('arrival') : ''}

    ${has('sleep') && !x.local ? `<div class="section"><div class="section-head"><h2>🛏️ Schlafplatz</h2>${s.pres.length ? `<button class="link-btn small" data-act="assign-all" data-pid="${pid}">Alle Nächte setzen</button>` : ''}</div>
      ${s.pres.length ? `<div class="card" style="padding:6px 14px">${s.pres.map((n, i) => {
        const ns = nightStay(pid, n);
        return `<div class="row tap" data-act="night" data-pid="${pid}" data-night="${n}" style="padding:10px 0;cursor:pointer;${i ? 'border-top:1px solid var(--line)' : ''}">
          <div class="grow small"><b>${esc(fDayShort(parseDate(n)))}</b> <span class="muted">→ ${esc(fDayShort(parseDate(addDays(n, 1))))}</span></div>
          ${ns?.stay ? `<span class="chip st ${ns.implicit ? 'implicit' : ''}" style="--h:${stayHue(ns.stay.id)}">${esc(ns.stay.name)}</span>` : s.known ? '<span class="chip warn">kein Platz</span>' : '<span class="chip">offen</span>'}</div>`;
      }).join('')}</div>` : '<div class="card small muted">Keine Übernachtung im Zeitraum.</div>'}</div>` : ''}

    ${moves.length ? `<div class="section"><div class="section-head"><h2>🚗 Gruppenfahrten</h2></div>${moves.map(legCard).join('')}</div>` : ''}
    ${pickupsDone.length ? `<div class="section"><div class="section-head"><h2>🚗 Holt ab</h2></div>${pickupsDone.map((l) => `<div class="card tap" data-act="edit-leg" data-id="${l.id}" style="padding:12px 14px"><b>${esc(namesList(l.participants))}</b> · ${legKeyTime(l) ? esc(fDayShort(legKeyTime(l)) + ' ' + fTime(legKeyTime(l))) : ''} · ${esc(shortPlace(l.arr_code, l.arr_place))}</div>`).join('')}</div>` : ''}

    ${has('travel') && !x.local ? phaseBlock('departure') : ''}
    ${has('travel') && !x.local ? phaseBlock('onward') : ''}

    ${has('program') && evs.length ? `<div class="section"><div class="section-head"><h2>🎉 Programm</h2></div><div class="card" style="padding:6px 14px">
      ${evs.map((e, i) => `<div class="row" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}"><div class="grow small"><b>${esc(e.title)}</b>
        <div class="muted">${e.start_at ? esc(fDayShort(parseTs(e.start_at)) + ' · ' + fTime(parseTs(e.start_at))) : ''}</div></div>${rsvpButtons(e.id, pid)}</div>`).join('')}
    </div></div>` : ''}
    ${tasks.length ? `<div class="section"><div class="section-head"><h2>✅ Übernimmt</h2></div><div class="card small">${tasks.map((t) => `${t.done ? '✓' : '•'} ${esc(t.title)}`).join('<br>')}</div></div>` : ''}
  `, tabbar('home'));
}

// ---------------------------------------------------------------------
//  Reisen-Board
// ---------------------------------------------------------------------
function renderTravel(phase) {
  if (!PHASES[phase]) phase = 'arrival';
  S.render = () => renderTravel(phase);
  const phases = Object.keys(PHASES).filter((k) => k !== 'move' || has('route'));
  const legs = S.legs.filter((l) => l.phase === phase).sort(byTime);
  const missing = ['arrival', 'departure'].includes(phase) ? sortedParts().filter((x) => !x.local && !legsOf(x.id, phase).length && !(phase === 'arrival' ? x.from_date || legsOf(x.id, 'move').length : x.to_date)) : [];
  const merged = [];
  for (const l of legs) {
    const key = l.ref ? `${normRef(l.ref)}|${dateOf(l.dep_at || l.arr_at)}` : null;
    const m = key && merged.find((x) => x.key === key);
    if (m) m.members.push(l); else merged.push({ key, l, members: [l] });
  }
  const days = [];
  for (const g of merged) {
    const t = legKeyTime(g.l), k = t ? dKey(t) : 'zz';
    let d = days.find((d) => d.k === k);
    if (!d) days.push((d = { k, t, legs: [] }));
    d.legs.push(g);
  }
  days.sort((a, b) => a.k.localeCompare(b.k));
  const groups = ['arrival', 'departure'].includes(phase) ? shareGroups(phase) : [];
  const m = me();
  const row = (g) => {
    const l = g.l, multi = g.members.length > 1;
    const main = phase === 'arrival' ? parseTs(l.arr_at) : parseTs(l.dep_at);
    const other = phase === 'arrival' ? parseTs(l.dep_at) : parseTs(l.arr_at);
    const chips = multi
      ? g.members.flatMap((mm) => mm.participants.map((pid) => `<button class="chip toggle" data-act="edit-leg" data-id="${mm.id}">${avatar(pid)}${esc(pName(pid))}</button>`)).join('')
      : l.participants.map(pChip).join('');
    const pick = g.members.find((x) => x.pickup_by) || g.members.find(pickupOpen);
    return `<div class="card ${multi ? '' : 'tap'} board" ${multi ? '' : `data-act="edit-leg" data-id="${l.id}"`}>
      <div class="b-time">${main ? fTime(main) : '–:–'}<div class="tiny muted">${phase === 'arrival' ? 'an' : 'ab'}</div></div>
      <div class="grow">
        <div class="b-route">${MODES[l.mode].e} ${route(l)}</div>
        <div class="small muted">${[l.ref ? `<a class="mono" href="${l.mode === 'flight' ? flightUrl(l.ref) : mapsUrl(l.ref)}" target="_blank" rel="noopener">${esc(fmtRef(l.ref))}</a>` : '',
          other ? `${phase === 'arrival' ? 'ab' : 'an'} ${esc(fTime(other))}${main && !sameDay(other, main) ? ' (' + esc(fDayShort(other)) + ')' : ''}` : ''].filter(Boolean).join(' · ')}</div>
        <div class="chips" style="margin-top:8px">${chips || '<span class="small muted">Niemand zugeordnet</span>'}</div>
        ${pick?.pickup_by ? `<div class="pickup ok">🚗 ${esc(pName(pick.pickup_by))} holt ab</div>` : pick ? `<div class="pickup open">⚠︎ Abholung offen ${m ? `<button class="btn sm" data-act="pickup-me" data-id="${pick.id}">Ich hole ab</button>` : ''}</div>` : ''}
        ${multi ? '<div class="tiny muted" style="margin-top:6px">Gleiche Verbindung · tippe auf eine Person zum Bearbeiten</div>' : ''}
        ${l.notes && !multi ? `<div class="small muted" style="margin-top:6px">${esc(l.notes)}</div>` : ''}
      </div></div>`;
  };
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <div class="seg" style="margin:4px 0 16px">${phases.map((k) => `<a href="#/p/${S.plan.id}/travel/${k}" class="${k === phase ? 'on' : ''}">${PHASES[k].e} ${k === 'move' ? 'Fahrten' : PHASES[k].n}</a>`).join('')}</div>
    <button class="btn block" data-act="new-leg" data-phase="${phase}" style="margin-bottom:14px">＋ ${PHASES[phase].add}</button>
    ${missing.length ? `<div class="hint warn" style="margin-bottom:12px"><span class="h-emoji">⏳</span><div><b>Fehlt noch (${missing.length}):</b> ${missing.map((x) => `<a href="#/p/${S.plan.id}/g/${x.id}">${esc(x.name)}</a>`).join(', ')}</div></div>` : ''}
    ${groups.map((g) => `<div class="hint" style="margin-bottom:12px"><span class="h-emoji">🤝</span><div><b>${esc(namesList(g.people))}</b> ${phase === 'arrival' ? 'kommen' : 'starten'} am ${esc(fDayShort(g.t))} zwischen ${esc(fTime(g.t))} und ${esc(fTime(g.last))} in <b>${esc(g.label)}</b> ${phase === 'arrival' ? 'an. Gemeinsam weiter?' : 'los. Gemeinsam hinfahren?'}</div></div>`).join('')}
    ${days.length ? days.map((d) => `<div class="day-head">${d.k === 'zz' ? 'Ohne Datum' : esc(fDayLong(d.t))}</div>${d.legs.map(row).join('')}`).join('')
      : empty(PHASES[phase].e, `Noch nichts eingetragen`, phase === 'move' ? 'Wann fahrt ihr gemeinsam von wo nach wo? Z. B. „Mo 8:00 Wien → Graz“.' : phase === 'onward' ? 'Wer reist danach noch weiter? Daraus lässt sich ein Folgeplan machen.' : 'Mit Flugnummer werden Route und Zeiten automatisch gesucht.')}
  `, tabbar('travel'));
}

// ---------------------------------------------------------------------
//  Schlafen
// ---------------------------------------------------------------------
function renderSleep() {
  S.render = renderSleep;
  const nights = planNights(), parts = sortedParts(), travelers = parts.filter((x) => !x.local), locals = parts.filter((x) => x.local);
  const occ = (sid, n) => travelers.filter((x) => presentNights(x.id, [n]).length && nightStay(x.id, n)?.stay?.id === sid).length;
  const stayCard = (st) => {
    const maxOcc = Math.max(0, ...nights.map((n) => occ(st.id, n)));
    const over = st.capacity && maxOcc > st.capacity;
    return `<div class="card tap" data-act="edit-stay" data-id="${st.id}" style="padding:12px 14px">
      <div class="row"><span class="dot" style="--h:${stayHue(st.id)}"></span><div class="grow"><b>${esc(st.name)}</b>
        <div class="small muted">${[st.station_id ? '📍 ' + esc(station(st.station_id)?.name || '') : '', st.everyone ? 'alle Anwesenden' : '', st.address ? esc(st.address) : ''].filter(Boolean).join(' · ')}</div></div>
        <span class="chip ${over ? 'warn' : 'good'}">${st.capacity ? `max. ${maxOcc}/${st.capacity}` : `max. ${maxOcc}`}</span></div></div>`;
  };
  const totalMissing = travelers.reduce((s, x) => s + sleepSummary(x.id).missing, 0);
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <h1>Schlafplätze</h1>
    <p class="muted small" style="margin:6px 0 14px">Tippe auf ein Feld zum Zuteilen. Wer vor Ort zu Hause ist, taucht hier nicht auf. Blasse Felder kommen von einer Unterkunft „für alle“ an der Station.</p>
    ${!nights.length ? `<div class="hint warn"><span class="h-emoji">📅</span><div>Für die Matrix fehlt ein Datum.</div></div>` : `
      ${totalMissing ? `<div class="hint warn" style="margin-bottom:12px"><span class="h-emoji">🛏️</span><div><b>${totalMissing} ${totalMissing === 1 ? 'Nacht' : 'Nächte'} noch ohne Schlafplatz</b><div class="small muted">Gezählt nur bei Leuten mit bekanntem Zeitraum.</div></div></div>`
        : S.stays.length ? '<div class="hint" style="margin-bottom:12px"><span class="h-emoji">✅</span><div><b>Alle bekannten Nächte sind verteilt.</b></div></div>' : ''}
      <div class="mx-wrap"><table class="mx">
        <tr><th class="name"></th>${nights.map((n) => `<th>${esc(parseDate(n).toLocaleDateString('de-AT', { weekday: 'short' }))}<br>${esc(fDM(n))}</th>`).join('')}</tr>
        ${travelers.map((x) => {
          const pres = new Set(presentNights(x.id, nights)), known = presence(x.id).known;
          return `<tr><td class="name"><a href="#/p/${S.plan.id}/g/${x.id}">${esc(x.name.split(' ')[0])}</a></td>${nights.map((n) => {
            if (!pres.has(n)) return `<td><div class="cell absent" data-act="night" data-pid="${x.id}" data-night="${n}">·</div></td>`;
            const ns = nightStay(x.id, n);
            if (ns?.stay) return `<td><div class="cell st ${ns.implicit ? 'implicit' : ''}" style="--h:${stayHue(ns.stay.id)}" data-act="night" data-pid="${x.id}" data-night="${n}">${esc(stayShort(ns.stay))}</div></td>`;
            return `<td><div class="cell ${known ? 'missing' : 'unknown'}" data-act="night" data-pid="${x.id}" data-night="${n}">${known ? '?' : '·?'}</div></td>`;
          }).join('')}</tr>`;
        }).join('')}
      </table></div>
      <div class="small muted" style="margin-top:8px">· nicht da &nbsp; <span class="warn-text">?</span> da, ohne Platz &nbsp; ·? Zeitraum noch unbekannt</div>
      ${locals.length ? `<div class="small muted" style="margin-top:6px">🏠 Zu Hause: ${esc(locals.map((x) => x.name).join(', '))}</div>` : ''}`}
    <div class="section"><div class="section-head"><h2>Unterkünfte</h2><button class="link-btn small" data-act="new-stay">＋ Unterkunft</button></div>
      ${S.stays.length ? S.stays.map(stayCard).join('') : empty('🏠', 'Noch keine Unterkünfte', 'Hotel, Airbnb, Boot oder „Bei Mama · 2 Plätze“.', '<button class="btn" data-act="new-stay">＋ Unterkunft anlegen</button>')}
    </div>
  `, tabbar('sleep'));
}

// ---------------------------------------------------------------------
//  Programm
// ---------------------------------------------------------------------
function rsvpOf(eid, pid) { return S.rsvps.find((r) => r.event_id === eid && r.participant_id === pid)?.status; }
function rsvpButtons(eid, pid) {
  const st = rsvpOf(eid, pid);
  const b = (v, l) => `<button class="rs ${st === v ? 'on ' + v : ''}" data-act="rsvp" data-eid="${eid}" data-pid="${pid}" data-val="${v}">${l}</button>`;
  return `<div class="rsvp">${b('yes', '✓')}${b('maybe', '?')}${b('no', '✕')}</div>`;
}
function renderProgram() {
  S.render = renderProgram;
  const evs = S.events.slice().sort((a, b) => (parseTs(a.start_at) || 9e15) - (parseTs(b.start_at) || 9e15));
  const days = [];
  for (const e of evs) {
    const t = parseTs(e.start_at), k = t ? dKey(t) : 'zz';
    let d = days.find((d) => d.k === k);
    if (!d) days.push((d = { k, t, evs: [] }));
    d.evs.push(e);
  }
  const m = me();
  const card = (e) => {
    const yes = S.parts.filter((p) => rsvpOf(e.id, p.id) === 'yes').map((p) => p.id);
    const maybe = S.parts.filter((p) => rsvpOf(e.id, p.id) === 'maybe').length;
    const open = S.parts.filter((p) => !rsvpOf(e.id, p.id)).length;
    const a = parseTs(e.start_at), b = parseTs(e.end_at), st = station(e.station_id) || (a && S.stations.length > 1 ? stationOnDay(dKey(a)) : null);
    return `<div class="card">
      <div class="row" style="align-items:flex-start">
        <div class="b-time">${a ? fTime(a) : '–'}${b ? `<div class="tiny muted">bis ${fTime(b)}</div>` : ''}</div>
        <div class="grow tap" data-act="event" data-id="${e.id}" style="cursor:pointer"><h3>${esc(e.title)}</h3>
          ${st ? `<span class="chip tiny st" style="--h:${stationHue(st.id)}">${esc(st.name)}</span> ` : ''}
          ${e.place ? `<a class="small muted" href="${mapsUrl(e.place)}" target="_blank" rel="noopener" style="text-decoration:none">📍 ${esc(e.place)}</a>` : ''}
          ${e.notes ? `<div class="small muted" style="margin-top:4px">${esc(e.notes)}</div>` : ''}</div>
      </div>
      <div class="row between" style="margin-top:10px">
        <div class="row" data-act="event" data-id="${e.id}" style="cursor:pointer">${yes.length ? avStack(yes, 6) : ''}<span class="small muted">${yes.length} dabei${maybe ? ` · ${maybe} vielleicht` : ''}${open ? ` · ${open} offen` : ''}</span></div>
        ${m ? rsvpButtons(e.id, m.id) : ''}
      </div></div>`;
  };
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <h1>Programm</h1>
    <p class="muted small" style="margin:6px 0 14px">✓ dabei · ? vielleicht · ✕ nicht dabei</p>
    <button class="btn block" data-act="new-event" style="margin-bottom:6px">＋ Programmpunkt</button>
    ${days.length ? days.map((d) => `<div class="day-head">${d.k === 'zz' ? 'Ohne Datum' : esc(fDayLong(d.t))}</div>${d.evs.map(card).join('')}`).join('')
      : empty('🎉', 'Noch kein Programm', 'Dinner, Party, Weingut, Ausflug: alles, wofür man sich zusammenfindet.')}
  `, tabbar('program'));
}

// ---------------------------------------------------------------------
//  Karte (Leaflet + OpenStreetMap)
// ---------------------------------------------------------------------
let leafletPromise;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletPromise) leafletPromise = new Promise((res, rej) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    s.onload = () => res(window.L); s.onerror = rej;
    document.head.appendChild(s);
  });
  return leafletPromise;
}
async function renderMap() {
  S.render = renderMap;
  const pts = [], lines = [];
  for (const s of stationsSorted()) if (s.lat != null) pts.push({ lat: s.lat, lng: s.lng, kind: 'station', title: `📍 ${s.name}`, sub: s.start_date ? `${fDM(s.start_date)} – ${fDM(s.end_date)}` : '' });
  for (const st of S.stays) if (st.lat != null) pts.push({ lat: st.lat, lng: st.lng, kind: 'stay', title: `🛏️ ${st.name}`, sub: '' });
  for (const e of S.events) if (e.lat != null) pts.push({ lat: e.lat, lng: e.lng, kind: 'event', title: `🎉 ${e.title}`, sub: e.start_at ? fDayShort(parseTs(e.start_at)) + ' ' + fTime(parseTs(e.start_at)) : '' });
  const hubs = {};
  for (const l of S.legs) {
    const add = (code, place, lat, lng, role) => {
      if (lat == null) return;
      const k = `${lat.toFixed(3)},${lng.toFixed(3)}`;
      hubs[k] ||= { lat, lng, title: placeLabel(code, place), arr: new Set(), dep: new Set(), main: false };
      l.participants.forEach((p) => hubs[k][role].add(pName(p)));
      if ((l.phase === 'arrival' && role === 'arr') || (l.phase === 'departure' && role === 'dep') || l.phase === 'move') hubs[k].main = true;
    };
    add(l.dep_code, l.dep_place, l.dep_lat, l.dep_lng, 'dep');
    add(l.arr_code, l.arr_place, l.arr_lat, l.arr_lng, 'arr');
    if (l.dep_lat != null && l.arr_lat != null) lines.push({ l, a: [l.dep_lat, l.dep_lng], b: [l.arr_lat, l.arr_lng] });
  }
  for (const h of Object.values(hubs)) pts.push({ lat: h.lat, lng: h.lng, kind: h.main ? 'hub' : 'origin', title: `${h.main ? '🛬' : '•'} ${h.title}`, sub: [h.arr.size ? 'an: ' + [...h.arr].join(', ') : '', h.dep.size ? 'ab: ' + [...h.dep].join(', ') : ''].filter(Boolean).join(' · ') });
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <h1>Karte</h1>
    <div class="legend small"><span><i class="dot" style="--h:280"></i>Stationen</span><span><i class="dot" style="--h:160"></i>Unterkünfte</span><span><i class="dot" style="--h:25"></i>Programm</span><span><i class="dot" style="--h:230"></i>An/Ab</span></div>
    <div id="map">${pts.length ? '<div class="spinner"></div>' : ''}</div>
    ${!pts.length ? empty('📍', 'Noch nichts auf der Karte', 'Adressen von Stationen, Unterkünften und Programmpunkten sowie Flughäfen aus der Flugsuche erscheinen hier automatisch.') : ''}
  `, tabbar('map'));
  if (!pts.length) return;
  try {
    const L = await loadLeaflet();
    if (S.render !== renderMap || !$('#map')) return;
    $('#map').innerHTML = '';
    const map = L.map('map');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    const color = { station: '#7c3aed', stay: '#12a150', event: '#e8590c', hub: '#2563eb', origin: '#868e96' };
    for (const ln of lines) L.polyline([ln.a, ln.b], { color: ln.l.phase === 'move' ? '#7c3aed' : ln.l.phase === 'arrival' ? '#2563eb' : '#868e96', weight: ln.l.phase === 'move' ? 3 : 2, dashArray: ln.l.phase === 'move' ? null : '6 6', opacity: 0.75 }).addTo(map);
    const markers = pts.map((p) => L.circleMarker([p.lat, p.lng], { radius: p.kind === 'origin' ? 6 : 9, color: '#fff', weight: 2, fillColor: color[p.kind], fillOpacity: 1 })
      .bindPopup(`<b>${esc(p.title)}</b>${p.sub ? `<br><span style="font-size:12px">${esc(p.sub)}</span>` : ''}`).addTo(map));
    const focus = pts.map((p, i) => [p, markers[i]]).filter(([p]) => p.kind !== 'origin');
    const grp = L.featureGroup((focus.length ? focus.map((x) => x[1]) : markers));
    map.fitBounds(grp.getBounds().pad(0.25), { maxZoom: 14 });
    if (focus.length === 1) map.setZoom(13);
  } catch (e) { $('#map').innerHTML = '<div class="empty small">Karte konnte nicht geladen werden.</div>'; }
}

// ---------------------------------------------------------------------
//  Setup / Auth
// ---------------------------------------------------------------------
function renderSetup() {
  show(`<div class="auth-wrap"><div class="brand"><span class="logo">👥</span> Crew</div>
    <div class="auth-hero"><h1>Fast geschafft ⚙️</h1><p>Trag in <b>config.js</b> deine Supabase-URL und den Key ein (siehe README) und lade die Seite neu.</p></div></div>`);
}
function renderAuth(mode = 'login') {
  S.authMode = mode; S.render = () => renderAuth(mode);
  const titles = {
    login: ['Willkommen zurück', 'Melde dich an, um deine Pläne zu sehen.'],
    register: ['Account anlegen', 'Damit du deine Anreise eintragen und alles sehen kannst.'],
    forgot: ['Passwort vergessen', 'Wir schicken dir einen Link zum Zurücksetzen.'],
    recovery: ['Neues Passwort', 'Wähle ein neues Passwort für deinen Account.'],
  };
  const joining = localStorage.getItem('crew.pendingJoin');
  show(`<div class="auth-wrap">
    <div class="brand"><span class="logo">👥</span> Crew</div>
    <div class="auth-hero">
      <div class="floating-emojis">✈️🏨🎉🛏️🍾</div>
      <h1>${titles[mode][0]}</h1><p>${titles[mode][1]}</p>
      ${joining ? '<div class="hint accent" style="margin-top:16px"><span class="h-emoji">💌</span><div>Du wurdest zu einem Plan eingeladen. Melde dich an oder leg einen Account an, dann geht’s direkt weiter.</div></div>' : ''}
    </div>
    <form class="card" data-form="auth" data-mode="${mode}" style="padding:20px">
      ${mode === 'register' ? '<label class="f" style="margin-top:0"><span>Name</span><input class="input" name="name" required autocomplete="name" placeholder="Wie dich die anderen sehen"></label>' : ''}
      ${mode !== 'recovery' ? `<label class="f" ${mode !== 'register' ? 'style="margin-top:0"' : ''}><span>E-Mail</span><input class="input" name="email" type="email" required autocomplete="email" placeholder="du@beispiel.at"></label>` : ''}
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
//  Listen
// ---------------------------------------------------------------------
function renderList(lid) {
  const l = S.lists.find((x) => x.id === lid);
  if (!l) return go('/p/' + S.plan.id);
  S.render = () => renderList(lid);
  const its = S.listItems.filter((i) => i.list_id === lid).sort((a, b) => a.done - b.done || new Date(a.created_at) - new Date(b.created_at));
  show(`
    ${planTopbar(S.plan.title, `#/p/${S.plan.id}`)}
    <div class="row between" style="margin-bottom:12px"><h1>${esc(l.emoji)} ${esc(l.name)}</h1><button class="icon-btn" data-act="edit-list" data-id="${l.id}">✏️</button></div>
    <form class="row" data-form="quick-item" data-list="${l.id}" style="margin-bottom:14px">
      <input class="input" name="title" required placeholder="Was wird gebraucht?"><button class="btn">＋</button></form>
    ${its.length ? `<div class="card" style="padding:6px 14px">${its.map((it, i) => `
      <div class="row list-row ${it.done ? 'done' : ''}" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}">
        <button class="check ${it.done ? 'on' : ''}" data-act="toggle-done" data-id="${it.id}" aria-label="Erledigt">${it.done ? '✓' : ''}</button>
        <div class="grow tap" data-act="edit-item" data-id="${it.id}" style="cursor:pointer"><div class="i-title">${esc(it.title)}</div></div>
        ${it.participant_id ? pChip(it.participant_id) : `<button class="btn ghost sm" data-act="claim-item" data-id="${it.id}">Ich mach’s</button>`}
      </div>`).join('')}</div>` : empty(l.emoji, 'Liste ist leer', 'Jeder kann sich Punkte nehmen.')}
  `, tabbar('home'));
}

// ---------------------------------------------------------------------
//  Mehr / Einstellungen
// ---------------------------------------------------------------------
function renderMore() {
  S.render = renderMore;
  const p = S.plan, own = isOwner();
  show(`
    ${planTopbar(p.title, `#/p/${p.id}`, false)}
    <h1>Mehr</h1>
    <div class="section"><div class="section-head"><h2>Einladen</h2></div>
      <div class="card">
        <div class="small muted">Ein Link für alle. Wer ihn öffnet, meldet sich an und wählt „Das bin ich“ oder legt sich neu an.</div>
        <div class="code-box" style="margin-top:10px">${esc(inviteUrl())}</div>
        <div class="row" style="margin-top:12px"><button class="btn grow" data-act="invite">Link teilen</button><button class="btn ghost" data-act="copy-invite">Kopieren</button></div>
        <div class="small muted" style="margin-top:10px">Code: <span class="mono"><b>${esc(p.invite_code)}</b></span>${own ? ` · <button class="link-btn small" data-act="rotate-invite">Neuen Code erzeugen</button>` : ''}</div>
      </div></div>

    <div class="section"><div class="section-head"><h2>Bausteine</h2></div>
      <div class="card">
        <div class="small muted" style="margin-bottom:10px">Was dieser Plan braucht. Ausgeblendete Bausteine verschwinden aus den Tabs, die Daten bleiben erhalten.</div>
        <div class="chips">${Object.entries(MODULES).map(([k, m]) => `<button class="chip toggle ${has(k) ? 'on' : ''}" data-act="toggle-module" data-val="${k}" ${own ? '' : 'disabled'}>${m.e} ${m.n}</button>`).join('')}</div>
        ${own ? '' : '<div class="small muted" style="margin-top:8px">Nur der Organisator kann das ändern.</div>'}
      </div></div>

    <div class="section"><div class="section-head"><h2>Teilnehmer</h2><button class="link-btn small" data-act="new-part">＋ Person</button></div>
      <div class="card" style="padding:6px 14px">${sortedParts().map((x, i) => `
        <div class="row" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}">${avatar(x.id)}
          <div class="grow"><b>${esc(x.name)}</b><div class="tiny muted">${x.user_id ? `Account: ${esc(S.profiles[x.user_id]?.display_name || '?')}${x.user_id === p.owner_id ? ' · Organisator' : ''}` : 'noch nicht übernommen'}${x.local ? ' · zu Hause' : ''}</div></div>
          <button class="btn plain sm" data-act="edit-part" data-id="${x.id}">Bearbeiten</button></div>`).join('')}</div></div>

    <div class="section"><div class="section-head"><h2>Kalender</h2></div>
      <div class="row"><button class="btn plain grow" data-act="ics" data-scope="mine">📆 Meine Termine</button><button class="btn plain grow" data-act="ics" data-scope="all">📆 Alle</button></div></div>

    ${S.children.length || S.parent ? `<div class="section"><div class="section-head"><h2>Folgepläne</h2></div>
      ${S.parent ? `<a class="card tap" href="#/p/${S.parent.id}" style="text-decoration:none;display:block">↩ Teil von <b>${esc(S.parent.title)}</b></a>` : ''}
      ${S.children.map((c) => `<a class="card tap" href="#/p/${c.id}" style="text-decoration:none;display:block">${esc(c.emoji)} <b>${esc(c.title)}</b> <span class="small muted">${esc(planDates(c))}</span></a>`).join('')}
    </div>` : ''}

    <div class="section"><div class="section-head"><h2>Plan-Details</h2></div>
      ${own ? planForm(p, 'edit-plan') : `<div class="card"><h3>${esc(p.emoji)} ${esc(p.title)}</h3><div class="small muted">${esc(planDates(p))}${p.location ? ' · ' + esc(p.location) : ''}</div><div class="small muted" style="margin-top:8px">Nur der Organisator kann die Details ändern.</div></div>`}</div>

    <div class="section">${own ? `<button class="btn danger block" data-act="delete-plan">Plan löschen</button>` : `<button class="btn danger block" data-act="leave-plan">Plan verlassen</button>`}</div>
  `, tabbar('more'));
}
function planForm(p = {}, form = 'new-plan') {
  const t = p.template || 'event';
  return `<form ${form === 'edit-plan' ? 'class="card"' : ''} data-form="${form}">
    <label class="f" style="margin-top:0"><span>Art</span></label>
    <input type="hidden" name="template" value="${t}">
    ${Object.entries(TEMPLATES).map(([k, v]) => `<button type="button" class="layout-opt ${k === t ? 'on' : ''}" data-act="pick-template" data-val="${k}">
      <span class="lo-emoji">${v.e}</span><span><b>${v.n}</b><br><span class="small muted">${v.d}</span></span></button>`).join('')}
    <label class="f"><span>Name</span><input class="input" name="title" required value="${esc(p.title)}" placeholder="Silvester, Toskana-Roadtrip, Segeln Kroatien …"></label>
    <label class="f"><span>Emoji</span>
      <input class="input" name="emoji" value="${esc(p.emoji || TEMPLATES[t].e)}" maxlength="8" style="font-size:22px;width:90px;text-align:center">
      <div class="emoji-row" data-emoji-for="emoji">${TEMPLATES[t].emojis.map((e) => `<button type="button" data-act="pick-emoji" data-val="${e}">${e}</button>`).join('')}</div></label>
    <label class="f"><span>Ort ${form === 'new-plan' ? '(wird die erste Station)' : ''}</span><input class="input" name="location" value="${esc(p.location)}" placeholder="Wien, Split …"></label>
    <div class="two"><label class="f"><span>Von</span><input class="input" type="date" name="start_date" value="${esc(p.start_date)}"></label>
      <label class="f"><span>Bis</span><input class="input" type="date" name="end_date" value="${esc(p.end_date)}"></label></div>
    <label class="f"><span>Beschreibung</span><textarea class="input" name="description" placeholder="Worum geht’s?">${esc(p.description)}</textarea></label>
    ${form === 'edit-plan' ? `<label class="f"><span>Info für alle</span><textarea class="input" name="info" rows="5" placeholder="Adresse, Türcode, WLAN, Notfallnummern …">${esc(p.info)}</textarea></label>` : ''}
    <button class="btn block" style="margin-top:20px">${form === 'edit-plan' ? 'Speichern' : 'Plan erstellen'}</button></form>`;
}
async function renderMe() {
  S.render = renderMe;
  if (!S.profile) await loadProfile();
  show(`
    <div class="topbar"><a class="icon-btn" href="#/" style="text-decoration:none">‹</a><div class="title">Profil</div></div>
    <div style="margin:10px 0 20px"><h2>${esc(S.profile.display_name)}</h2><div class="small muted">${esc(S.session.user.email)}</div></div>
    <form class="card" data-form="profile"><label class="f" style="margin-top:0"><span>Anzeigename</span><input class="input" name="display_name" required value="${esc(S.profile.display_name)}"></label>
      <button class="btn block" style="margin-top:16px">Speichern</button></form>
    <div class="section"><button class="btn plain block" data-act="logout">Abmelden</button></div>
    <p class="small muted" style="text-align:center;margin-top:24px">Tipp: In Safari „Teilen → Zum Home-Bildschirm“, dann läuft Crew wie eine App.</p>`);
}

// ---------------------------------------------------------------------
//  Bottom Sheets
// ---------------------------------------------------------------------
function openSheet(title, html) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="backdrop" data-act="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>
      <div class="sheet-head"><h2>${title}</h2><button class="icon-btn" data-act="close-sheet" aria-label="Schließen" style="box-shadow:none;background:var(--bg-2)">✕</button></div>
      ${html}</div>`;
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
function partPicker(selected, label = 'Wer?', allBtn = false) {
  return `<label class="f"><span>${label}${allBtn ? ' <button type="button" class="link-btn small" data-act="pick-all" style="float:right">alle</button>' : ''}</span></label>
    <div class="chips" data-picker>${sortedParts().map((p) => `<button type="button" class="chip toggle ${selected.includes(p.id) ? 'on' : ''}" data-act="toggle-chip" data-key="${p.id}">${avatar(p.id)}${esc(p.name)}</button>`).join('')}</div>
    <div class="row" style="margin-top:10px"><input class="input" data-new-part placeholder="＋ Weitere Person (Name)" style="min-height:42px;padding:9px 12px">
      <button type="button" class="btn ghost sm" data-act="add-part-inline">Anlegen</button></div>`;
}
const pickedParts = (f) => $$('[data-picker] .chip.on', f).map((b) => b.dataset.key);
const stationSelect = (name, cur, label = 'Station (optional)') => S.stations.length ? `<label class="f"><span>${label}</span><select class="input" name="${name}"><option value="">–</option>
  ${stationsSorted().map((s) => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${esc(s.name)}${s.start_date ? ` (${fDM(s.start_date)}–${fDM(s.end_date)})` : ''}</option>`).join('')}</select></label>` : '';

// --- Reiseabschnitt ---------------------------------------------------
function openLegEditor(legId = null, preset = {}) {
  const defPeople = preset.phase === 'move' ? S.parts.filter((x) => !x.local).map((x) => x.id) : me() ? [me().id] : [];
  const l = legId ? S.legs.find((x) => x.id === legId) : { phase: 'arrival', mode: preset.phase === 'move' ? 'car' : 'flight', participants: defPeople, ...preset };
  const date = dateOf(l.dep_at || l.arr_at) || (l.phase === 'departure' ? planEnd() : planStart()) || '';
  const hid = (n, v) => `<input type="hidden" name="${n}" value="${esc(v ?? '')}">`;
  const phases = Object.keys(PHASES).filter((k) => k !== 'move' || has('route') || l.phase === 'move');
  openSheet(legId ? 'Reise bearbeiten' : 'Reise eintragen', `
    <form data-form="leg" data-id="${legId || ''}">
      <div class="seg" data-seg="phase" style="margin-top:8px">${phases.map((k) => `<button type="button" class="${k === l.phase ? 'on' : ''}" data-act="seg" data-val="${k}">${PHASES[k].e} ${k === 'move' ? 'Fahrt' : PHASES[k].n}</button>`).join('')}</div>
      <input type="hidden" name="phase" value="${l.phase}">
      <div class="chips" data-modes style="margin-top:14px">${Object.entries(MODES).map(([k, m]) => `<button type="button" class="chip toggle ${k === l.mode ? 'on' : ''}" data-act="pick-mode" data-val="${k}">${m.e} ${m.n}</button>`).join('')}</div>
      <input type="hidden" name="mode" value="${l.mode}">
      <div class="flight-box ${l.mode === 'flight' ? '' : 'hidden'}">
        <div class="two">
          <label class="f"><span>Flugnummer</span><input class="input mono" name="ref_flight" value="${esc(l.mode === 'flight' ? fmtRef(l.ref) : '')}" placeholder="OS 112" autocapitalize="characters" autocomplete="off"></label>
          <label class="f"><span>Datum</span><input class="input" type="date" name="fdate" value="${esc(date)}"></label>
        </div>
        <button type="button" class="btn ghost block" style="margin-top:10px" data-act="lookup">🔎 Flug suchen</button>
        <div class="lookup-msg small" style="margin-top:8px"></div>
      </div>
      <label class="f ref-other ${l.mode === 'flight' ? 'hidden' : ''}"><span>Zug / Linie / Info</span><input class="input" name="ref_other" value="${esc(l.mode !== 'flight' ? l.ref : '')}" placeholder="RJX 762, Fahrgemeinschaft, Fähre …"></label>
      <label class="f"><span>Von</span><input class="input" name="dep_place" value="${esc(placeLabel(l.dep_code, l.dep_place) === '?' ? '' : placeLabel(l.dep_code, l.dep_place))}" placeholder="München (MUC), Wien, Salzburg Hbf …" data-coords="dep"></label>
      ${hid('dep_code', l.dep_code)}${hid('dep_lat', l.dep_lat)}${hid('dep_lng', l.dep_lng)}
      <label class="f"><span>Abfahrt / Abflug</span><input class="input" type="datetime-local" name="dep_at" value="${toInput(l.dep_at)}"></label>
      <label class="f"><span>Nach</span><input class="input" name="arr_place" value="${esc(placeLabel(l.arr_code, l.arr_place) === '?' ? '' : placeLabel(l.arr_code, l.arr_place))}" placeholder="Wien (VIE), Graz, Marina Kaštela …" data-coords="arr"></label>
      ${hid('arr_code', l.arr_code)}${hid('arr_lat', l.arr_lat)}${hid('arr_lng', l.arr_lng)}
      <label class="f"><span>Ankunft</span><input class="input" type="datetime-local" name="arr_at" value="${toInput(l.arr_at)}"></label>
      ${partPicker(l.participants, 'Wer reist hier?', true)}
      <div class="pickup-box ${l.phase === 'arrival' ? '' : 'hidden'}">
        <label class="f row" style="gap:10px"><input type="checkbox" name="needs_pickup" ${l.needs_pickup || l.pickup_by ? 'checked' : ''} style="width:22px;height:22px"><span style="margin:0;color:var(--ink)">Muss abgeholt werden</span></label>
        <label class="f"><span>Wer holt ab?</span><select class="input" name="pickup_by"><option value="">noch offen</option>
          ${sortedParts().map((p) => `<option value="${p.id}" ${p.id === l.pickup_by ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      </div>
      <label class="f"><span>Notizen</span><textarea class="input" name="notes" placeholder="Gepäck, Treffpunkt, Sitzplatz …">${esc(l.notes)}</textarea></label>
      <div class="sheet-foot">${legId ? `<button type="button" class="btn danger" data-act="delete-leg" data-id="${legId}" style="flex:0 0 auto">Löschen</button>` : ''}<button class="btn">${legId ? 'Speichern' : 'Eintragen'}</button></div>
    </form>`);
}
function splitPlace(v) {
  const m = String(v || '').match(/^(.*?)\s*\(([A-Z0-9]{3,4})\)\s*$/);
  return m ? { place: m[1].trim() || null, code: m[2] } : { place: nn(String(v || '').trim()), code: null };
}
async function doLookup(f) {
  const ref = f.elements.ref_flight.value.trim(), date = f.elements.fdate.value, msg = $('.lookup-msg', f);
  if (!ref) { msg.innerHTML = '<span class="warn-text">Bitte Flugnummer eingeben.</span>'; return; }
  msg.innerHTML = '<span class="muted">Suche …</span>';
  const r = await lookupFlight(ref, date).catch(() => null);
  if (!r) { msg.innerHTML = '<span class="warn-text">Nicht gefunden. Bitte Route und Zeiten aus der Buchung eintragen.</span>'; return; }
  const set = (n, v) => { if (f.elements[n]) f.elements[n].value = v ?? ''; };
  set('dep_place', placeLabel(r.dep_code, r.dep_name)); set('dep_code', r.dep_code); set('dep_lat', r.dep_lat); set('dep_lng', r.dep_lng);
  set('arr_place', placeLabel(r.arr_code, r.arr_name)); set('arr_code', r.arr_code); set('arr_lat', r.arr_lat); set('arr_lng', r.arr_lng);
  if (date && r.dep_time) {
    set('dep_at', `${date}T${r.dep_time}`);
    if (r.arr_time) set('arr_at', `${addDays(date, r.arr_day_offset || 0)}T${r.arr_time}`);
  }
  msg.innerHTML = r.src === 'exact' ? '✅ <b>Route und Zeiten übernommen</b>. Jemand aus euch hat diesen Flug schon eingetragen.'
    : r.src === 'previous' ? `🟡 Route und <b>übliche Zeiten</b> vom ${esc(fDayShort(parseDate(r.date)))} übernommen. Bitte mit der Buchung vergleichen.`
    : '✅ <b>Route gefunden.</b> Bitte noch die Zeiten aus der Buchung eintragen.';
}

// --- Station ----------------------------------------------------------
function openStationEditor(id = null) {
  const s = id ? station(id) : { start_date: stationsSorted().at(-1)?.end_date || planStart(), end_date: null };
  const lodge = id ? S.stays.find((x) => x.station_id === id && x.everyone) : null;
  openSheet(id ? 'Station bearbeiten' : 'Neue Station', `
    <form data-form="station" data-id="${id || ''}">
      <label class="f"><span>Name</span><input class="input" name="name" required value="${esc(s.name)}" placeholder="Graz, Segeltörn, Airbnb Split …"></label>
      <label class="f"><span>Ort / Adresse (für die Karte)</span><input class="input" name="place" value="${esc(s.place)}" placeholder="Graz, Marina Kaštela …"></label>
      <div class="two"><label class="f"><span>Ankunft</span><input class="input" type="date" name="start_date" value="${esc(s.start_date)}"></label>
        <label class="f"><span>Abfahrt</span><input class="input" type="date" name="end_date" value="${esc(s.end_date)}"></label></div>
      <label class="f"><span>Unterkunft für alle (optional)</span><input class="input" name="lodging" value="${esc(lodge?.name)}" placeholder="Hotel Weitzer, Boot, Airbnb …"></label>
      <label class="f"><span>Adresse der Unterkunft</span><input class="input" name="lodging_address" value="${esc(lodge?.address)}" placeholder="optional"></label>
      <div class="small muted" style="margin-top:6px">Mit „Unterkunft für alle“ gilt jeder, der in dieser Zeit da ist, automatisch als untergebracht. Für einzelne Zuteilungen nutze den Tab Schlafen.</div>
      <label class="f"><span>Notizen</span><textarea class="input" name="notes" placeholder="Parken, Check-in ab 15 Uhr …">${esc(s.notes)}</textarea></label>
      <div class="sheet-foot">${id ? `<button type="button" class="btn danger" data-act="delete-station" data-id="${id}" style="flex:0 0 auto">Löschen</button>` : ''}<button class="btn">${id ? 'Speichern' : 'Anlegen'}</button></div>
    </form>`);
}

// --- Unterkunft, Nacht-Zuteilung --------------------------------------
function openStayEditor(id = null, preset = {}) {
  const s = id ? stay(id) : { ...preset };
  openSheet(id ? 'Unterkunft bearbeiten' : 'Neue Unterkunft', `
    <form data-form="stay" data-id="${id || ''}">
      <label class="f"><span>Name</span><input class="input" name="name" required value="${esc(s.name)}" placeholder="Bei Mama, Hotel Riu, Airbnb …"></label>
      ${stationSelect('station_id', s.station_id)}
      <label class="f row" style="gap:10px"><input type="checkbox" name="everyone" ${s.everyone ? 'checked' : ''} style="width:22px;height:22px"><span style="margin:0;color:var(--ink)">Alle Anwesenden schlafen hier</span></label>
      <div class="two"><label class="f"><span>Plätze</span><input class="input" type="number" min="0" inputmode="numeric" name="capacity" value="${esc(s.capacity ?? '')}" placeholder="2"></label><div></div></div>
      <label class="f"><span>Adresse (für die Karte)</span><input class="input" name="address" value="${esc(s.address)}" placeholder="Straße Nr, Ort"></label>
      <label class="f"><span>Notizen</span><textarea class="input" name="notes" placeholder="Schlüssel, Luftmatratze mitbringen …">${esc(s.notes)}</textarea></label>
      <div class="sheet-foot">${id ? `<button type="button" class="btn danger" data-act="delete-stay" data-id="${id}" style="flex:0 0 auto">Löschen</button>` : ''}<button class="btn">${id ? 'Speichern' : 'Anlegen'}</button></div>
    </form>`);
}
function openNightSheet(pid, night, all = false) {
  const pres = presentNights(pid);
  const cur = !all && nightOf(pid, night)?.stay_id;
  const st = !all && stationOnNight(night);
  const options = S.stays.slice().sort((a, b) => (b.station_id === st?.id) - (a.station_id === st?.id));
  const title = all ? `${esc(pName(pid))}: alle Nächte` : `${esc(pName(pid))} · ${esc(fDayShort(parseDate(night)))}`;
  openSheet(title, `
    <p class="small muted" style="margin:4px 0 10px">${all ? `${pres.length} ${pres.length === 1 ? 'Nacht' : 'Nächte'} im Zeitraum.` : `Nacht ${esc(fDayShort(parseDate(night)))} → ${esc(fDayShort(parseDate(addDays(night, 1))))}${st ? ` · ${esc(st.name)}` : ''}`}</p>
    <div class="stack">${options.map((x) => {
      const o = all ? 0 : S.parts.filter((p) => p.id !== pid && !p.local && presentNights(p.id, [night]).length && nightStay(p.id, night)?.stay?.id === x.id).length;
      const full = !all && x.capacity && o >= x.capacity;
      return `<button class="layout-opt ${cur === x.id ? 'on' : ''}" data-act="set-night" data-pid="${pid}" data-night="${night || ''}" data-all="${all ? 1 : ''}" data-stay="${x.id}" ${full ? 'style="opacity:.6"' : ''}>
        <span class="dot" style="--h:${stayHue(x.id)};margin-top:6px"></span><span class="grow"><b>${esc(x.name)}</b><br>
        <span class="small muted">${[x.station_id ? station(x.station_id)?.name : '', all ? (x.capacity ? `${x.capacity} Plätze` : '') : `${o}${x.capacity ? '/' + x.capacity : ''} belegt${full ? ' · voll' : ''}`].filter(Boolean).map(esc).join(' · ')}</span></span></button>`;
    }).join('') || '<div class="small muted">Noch keine Unterkünfte angelegt.</div>'}
    <button class="btn ghost block" data-act="new-stay">＋ Neue Unterkunft</button>
    ${!all ? `<label class="row small" style="gap:10px;margin-top:6px"><input type="checkbox" data-apply-all style="width:20px;height:20px"> Für alle ${pres.length} Nächte von ${esc(pName(pid))} übernehmen</label>` : ''}
    <button class="btn plain block" data-act="set-local" data-pid="${pid}">🏠 ${esc(pName(pid))} ist vor Ort zu Hause</button>
    ${cur || all ? `<button class="btn plain block" data-act="clear-night" data-pid="${pid}" data-night="${night || ''}" data-all="${all ? 1 : ''}">Zuteilung entfernen</button>` : ''}
    </div>`);
}

// --- Programm ---------------------------------------------------------
function openEventEditor(id = null, preset = {}) {
  const e = id ? S.events.find((x) => x.id === id) : { ...preset };
  const st = e.station_id && station(e.station_id);
  openSheet(id ? 'Programmpunkt bearbeiten' : 'Neuer Programmpunkt', `
    <form data-form="event" data-id="${id || ''}">
      <label class="f"><span>Was?</span><input class="input" name="title" required value="${esc(e.title)}" placeholder="Dinner, Weingut-Tour, Feuerwerk …"></label>
      <label class="f"><span>Beginn</span><input class="input" type="datetime-local" name="start_at" value="${toInput(e.start_at) || ((st?.start_date || planStart()) ? (st?.start_date || planStart()) + 'T19:00' : '')}"></label>
      <label class="f"><span>Ende (optional)</span><input class="input" type="datetime-local" name="end_at" value="${toInput(e.end_at)}"></label>
      ${stationSelect('station_id', e.station_id)}
      <label class="f"><span>Ort / Adresse</span><input class="input" name="place" value="${esc(e.place)}" placeholder="Lokal, Adresse"></label>
      <label class="f"><span>Notizen</span><textarea class="input" name="notes" placeholder="Reservierung, Dresscode, Kosten …">${esc(e.notes)}</textarea></label>
      <div class="sheet-foot">${id ? `<button type="button" class="btn danger" data-act="delete-event" data-id="${id}" style="flex:0 0 auto">Löschen</button>` : ''}<button class="btn">${id ? 'Speichern' : 'Anlegen'}</button></div>
    </form>`);
}
function openEventDetail(id) {
  const e = S.events.find((x) => x.id === id);
  const a = parseTs(e.start_at);
  openSheet(esc(e.title), `
    <p class="small muted" style="margin:2px 0 12px">${a ? esc(fDayLong(a) + ' · ' + fTime(a)) : ''}${e.place ? ' · ' + esc(e.place) : ''}</p>
    <div class="card" style="padding:6px 14px">${sortedParts().map((p, i) => `<div class="row" style="padding:8px 0;${i ? 'border-top:1px solid var(--line)' : ''}">${avatar(p.id)}<div class="grow small"><b>${esc(p.name)}</b>${a && !p.local && !presentOn(p.id, dKey(a)) ? ' <span class="muted">(nicht da)</span>' : ''}</div>${rsvpButtons(e.id, p.id)}</div>`).join('')}</div>
    <div class="sheet-foot"><button class="btn plain" data-act="edit-event" data-id="${id}">Bearbeiten</button></div>`);
}

// --- Person, Listen, Folgeplan -----------------------------------------
function openPartEditor(id = null) {
  const p = id ? part(id) : {};
  const own = isOwner(), mine = p.user_id === uid();
  const pr = id ? presence(id) : null;
  openSheet(id ? 'Person bearbeiten' : 'Person anlegen', `
    ${!id ? '<p class="small muted" style="margin:4px 0 0">Optional: Leg eine Person an, wenn du schon etwas für sie eintragen willst. Sie wählt das Profil beim Beitreten mit „Das bin ich“.</p>' : ''}
    <form data-form="part" data-id="${id || ''}">
      <label class="f"><span>Name</span><input class="input" name="name" required value="${esc(p.name)}" placeholder="Mama, Anna …"></label>
      <label class="f row" style="gap:10px"><input type="checkbox" name="local" ${p.local ? 'checked' : ''} style="width:22px;height:22px"><span style="margin:0;color:var(--ink)">Vor Ort zu Hause (braucht keinen Schlafplatz)</span></label>
      <label class="f"><span>Zeitraum</span></label>
      <div class="small muted">Leer lassen = automatisch aus An- und Abreise${pr?.src === 'travel' ? ` (aktuell ${fDM(pr.from)} – ${fDM(pr.to)})` : ''}.</div>
      <div class="two"><label class="f"><span>Kommt am</span><input class="input" type="date" name="from_date" value="${esc(p.from_date)}"></label>
        <label class="f"><span>Geht am</span><input class="input" type="date" name="to_date" value="${esc(p.to_date)}"></label></div>
      <label class="f"><span>Notiz</span><input class="input" name="note" value="${esc(p.note)}" placeholder="Kommt mit Hund, Telefonnummer …"></label>
      ${id && p.user_id && (own || mine) && p.user_id !== S.plan.owner_id ? `<button type="button" class="btn plain block" style="margin-top:14px" data-act="unclaim" data-id="${id}">🔓 Verknüpfung mit Account lösen</button>` : ''}
      <div class="sheet-foot">${id && !p.user_id ? `<button type="button" class="btn danger" data-act="delete-part" data-id="${id}" style="flex:0 0 auto">Löschen</button>` : ''}<button class="btn">${id ? 'Speichern' : 'Anlegen'}</button></div>
    </form>`);
}
function openListEditor(id = null) {
  const l = id ? S.lists.find((x) => x.id === id) : { emoji: '🛒' };
  openSheet(id ? 'Liste bearbeiten' : 'Neue Liste', `
    <form data-form="list" data-id="${id || ''}">
      <label class="f"><span>Name</span><input class="input" name="name" required value="${esc(l.name)}" placeholder="Einkauf, Wer bringt was, Packliste …"></label>
      <label class="f"><span>Emoji</span><input class="input" name="emoji" value="${esc(l.emoji)}" maxlength="8" style="font-size:22px;width:90px;text-align:center">
        <div class="emoji-row" data-emoji-for="emoji">${LIST_EMOJIS.map((e) => `<button type="button" data-act="pick-emoji" data-val="${e}">${e}</button>`).join('')}</div></label>
      <div class="sheet-foot">${id ? `<button type="button" class="btn danger" data-act="delete-list" data-id="${id}" style="flex:0 0 auto">Löschen</button>` : ''}<button class="btn">${id ? 'Speichern' : 'Anlegen'}</button></div>
    </form>`);
}
function openItemEditor(id) {
  const it = S.listItems.find((x) => x.id === id);
  openSheet('Eintrag', `
    <form data-form="item" data-id="${id}">
      <label class="f"><span>Was?</span><input class="input" name="title" required value="${esc(it.title)}"></label>
      <label class="f"><span>Wer übernimmt?</span><select class="input" name="participant_id"><option value="">Niemand</option>
        ${sortedParts().map((p) => `<option value="${p.id}" ${p.id === it.participant_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <div class="sheet-foot"><button type="button" class="btn danger" data-act="delete-item" data-id="${id}" style="flex:0 0 auto">Löschen</button><button class="btn">Speichern</button></div>
    </form>`);
}
function openFollowup(pid) {
  const on = S.legs.filter((l) => l.phase === 'onward');
  const base = on.filter((l) => l.participants.includes(pid)).sort(byTime)[0] || on[0];
  const dest = base ? shortPlace(null, base.arr_place) || base.arr_code : '';
  const pre = base ? [...new Set(on.filter((l) => (l.arr_code || l.arr_place) === (base.arr_code || base.arr_place)).flatMap((l) => l.participants))] : [pid];
  const start = dateOf(base?.arr_at || base?.dep_at) || S.plan.end_date || '';
  openSheet('🧭 Folgeplan erstellen', `
    <p class="small muted" style="margin:4px 0 0">Neuer Plan mit eigenem Einladungslink. Die ausgewählten Personen werden als Profile übernommen.</p>
    <form data-form="followup">
      <label class="f"><span>Name</span><input class="input" name="title" required value="${esc(dest ? `Weiter nach ${dest}` : '')}" placeholder="Barcelona"></label>
      <label class="f"><span>Ort</span><input class="input" name="location" value="${esc(dest)}"></label>
      <div class="two"><label class="f"><span>Von</span><input class="input" type="date" name="start_date" value="${esc(start)}"></label><label class="f"><span>Bis</span><input class="input" type="date" name="end_date"></label></div>
      ${partPicker(pre, 'Wer ist dabei?')}
      <div class="sheet-foot"><button class="btn">Folgeplan erstellen</button></div>
    </form>`);
}

// ---------------------------------------------------------------------
//  Kalender-Export
// ---------------------------------------------------------------------
function exportIcs(scope) {
  const icsEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const dt = (s) => tsNorm(s).replace(/[-:]/g, '');
  const dd = (k) => k.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const m = me();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Crew//Planner//DE', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsEsc(S.plan.title)}`];
  let n = 0;
  const push = (arr) => { lines.push('BEGIN:VEVENT', ...arr, 'END:VEVENT'); n++; };
  for (const l of S.legs) {
    if (!(l.dep_at || l.arr_at) || (scope === 'mine' && !l.participants.includes(m?.id) && l.pickup_by !== m?.id)) continue;
    const who = namesList(l.participants);
    push([`UID:${l.id}@crew`, `DTSTAMP:${stamp}`, `DTSTART:${dt(l.dep_at || l.arr_at)}`, l.dep_at && l.arr_at ? `DTEND:${dt(l.arr_at)}` : 'DURATION:PT1H',
      `SUMMARY:${icsEsc(`${PHASES[l.phase].e} ${scope === 'mine' && l.participants.includes(m?.id) ? '' : who + ': '}${l.ref ? fmtRef(l.ref) + ' ' : ''}${shortPlace(l.dep_code, l.dep_place)} → ${shortPlace(l.arr_code, l.arr_place)}`.replace(/\s+/g, ' '))}`,
      `DESCRIPTION:${icsEsc([PHASES[l.phase].n, `Wer: ${who}`, l.pickup_by && `Abholung: ${pName(l.pickup_by)}`, l.notes].filter(Boolean).join('\n'))}`,
      `LOCATION:${icsEsc(placeLabel(l.dep_code, l.dep_place))}`]);
  }
  for (const e of S.events) {
    if (!e.start_at || (scope === 'mine' && m && rsvpOf(e.id, m.id) === 'no')) continue;
    push([`UID:${e.id}@crew`, `DTSTAMP:${stamp}`, `DTSTART:${dt(e.start_at)}`, e.end_at ? `DTEND:${dt(e.end_at)}` : 'DURATION:PT2H', `SUMMARY:${icsEsc('🎉 ' + e.title)}`, `DESCRIPTION:${icsEsc(e.notes || '')}`, `LOCATION:${icsEsc(e.place || '')}`]);
  }
  for (const s of S.stations) {
    if (!s.start_date || !s.end_date) continue;
    push([`UID:${s.id}@crew`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${dd(s.start_date)}`, `DTEND;VALUE=DATE:${dd(addDays(s.end_date, 1))}`, `SUMMARY:${icsEsc('📍 ' + s.name)}`, `LOCATION:${icsEsc(s.place || '')}`]);
  }
  if (!n) return toast('Keine Termine vorhanden', true);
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
const db = {
  ins: async (t, row) => chk(await sb.from(t).insert({ plan_id: S.plan.id, ...row }).select().single()),
  upd: async (t, id, row) => chk(await sb.from(t).update(row).eq('id', id)),
  del: async (t, id) => chk(await sb.from(t).delete().eq('id', id)),
};
async function setNights(pid, nights, stayId) {
  if (stayId) chk(await sb.from('nights').upsert(nights.map((n) => ({ plan_id: S.plan.id, participant_id: pid, night: n, stay_id: stayId }))));
  else for (const n of nights) chk(await sb.from('nights').delete().eq('participant_id', pid).eq('night', n));
}
async function act(fn) { try { await fn(); } catch (e) { fail(e); } }

const ACT = {
  reload: () => location.reload(),
  'close-sheet': () => closeSheet(),
  'auth-mode': (el) => renderAuth(el.dataset.mode),
  logout: async () => { unsubscribe(); await sb.auth.signOut(); },
  'new-plan': () => openSheet('Neuer Plan', planForm()),
  'join-code': () => openSheet('Plan beitreten', `<form data-form="join"><label class="f"><span>Einladungscode oder Link</span><input class="input" name="code" required placeholder="3f9a1c2b7e"></label>
    <button class="btn block" style="margin-top:18px">Beitreten</button></form>`),
  seg: (el) => {
    const seg = el.closest('[data-seg]'), form = el.closest('form');
    $$('button', seg).forEach((b) => b.classList.toggle('on', b === el));
    form.elements[seg.dataset.seg].value = el.dataset.val;
    if (seg.dataset.seg === 'phase') $('.pickup-box', form)?.classList.toggle('hidden', el.dataset.val !== 'arrival');
  },
  'pick-template': (el) => {
    const f = el.closest('form'), t = el.dataset.val;
    f.elements.template.value = t;
    $$('[data-act=pick-template]', f).forEach((b) => b.classList.toggle('on', b === el));
    const row = $('[data-emoji-for]', f);
    row.innerHTML = TEMPLATES[t].emojis.map((e) => `<button type="button" data-act="pick-emoji" data-val="${e}">${e}</button>`).join('');
    if (Object.values(TEMPLATES).some((x) => x.emojis.includes(f.elements.emoji.value)) || !f.elements.emoji.value) f.elements.emoji.value = TEMPLATES[t].e;
  },
  'pick-emoji': (el) => { el.closest('form').elements[el.closest('[data-emoji-for]').dataset.emojiFor].value = el.dataset.val; },
  'pick-mode': (el) => {
    const f = el.closest('form');
    f.elements.mode.value = el.dataset.val;
    $$('[data-modes] .chip', f).forEach((b) => b.classList.toggle('on', b === el));
    $('.flight-box', f).classList.toggle('hidden', el.dataset.val !== 'flight');
    $('.ref-other', f).classList.toggle('hidden', el.dataset.val === 'flight');
  },
  lookup: (el) => doLookup(el.closest('form')),
  'toggle-chip': (el) => el.classList.toggle('on'),
  'pick-all': (el) => { const chips = $$('[data-picker] .chip', el.closest('form')); const on = chips.every((c) => c.classList.contains('on')); chips.forEach((c) => c.classList.toggle('on', !on)); },
  'add-part-inline': async (el) => {
    const f = el.closest('form'), inp = $('[data-new-part]', f), name = inp.value.trim();
    if (!name) return inp.focus();
    await act(async () => {
      const p = await db.ins('participants', { name });
      S.parts.push(p);
      $('[data-picker]', f).insertAdjacentHTML('beforeend', `<button type="button" class="chip toggle on" data-act="toggle-chip" data-key="${p.id}">${avatar(p.id)}${esc(p.name)}</button>`);
      inp.value = '';
    });
  },
  claim: (el) => act(async () => { chk(await sb.rpc('claim_participant', { p_participant: el.dataset.id })); toast('Willkommen! 🎉'); await refresh(); go('/p/' + S.plan.id); }),
  invite: () => share(inviteUrl(), S.plan.title),
  'copy-invite': async () => { await navigator.clipboard?.writeText(inviteUrl()); toast('Link kopiert 📋'); },
  'rotate-invite': () => { if (confirm('Neuen Code erzeugen? Der alte Link funktioniert dann nicht mehr.')) act(async () => { chk(await sb.rpc('rotate_invite', { p_plan: S.plan.id })); await refresh(); toast('Neuer Code erstellt'); }); },
  'toggle-module': (el) => {
    if (!isOwner()) return;
    const k = el.dataset.val, mods = new Set(S.plan.modules);
    mods.has(k) ? mods.delete(k) : mods.add(k);
    act(async () => { chk(await sb.from('plans').update({ modules: [...mods] }).eq('id', S.plan.id)); await refresh(); });
  },
  'new-leg': (el) => openLegEditor(null, { phase: el.dataset.phase || 'arrival', ...(el.dataset.pid ? { participants: [el.dataset.pid] } : {}) }),
  'new-move': () => openLegEditor(null, { phase: 'move' }),
  'edit-leg': (el) => openLegEditor(el.dataset.id),
  'delete-leg': (el) => { if (confirm('Reiseabschnitt löschen?')) act(async () => { await db.del('legs', el.dataset.id); closeSheet(); await refresh(); }); },
  'pickup-me': (el) => act(async () => { await db.upd('legs', el.dataset.id, { pickup_by: me().id, needs_pickup: true }); toast('Danke! 🚗'); await refresh(); }),
  'new-station': () => openStationEditor(),
  'edit-station': (el) => openStationEditor(el.dataset.id),
  'delete-station': (el) => { if (confirm('Station löschen? Unterkünfte und Termine bleiben erhalten.')) act(async () => { await db.del('stations', el.dataset.id); closeSheet(); go('/p/' + S.plan.id); }); },
  'new-stay': (el) => openStayEditor(null, el.dataset.station ? { station_id: el.dataset.station } : {}),
  'edit-stay': (el) => openStayEditor(el.dataset.id),
  'delete-stay': (el) => { if (confirm('Unterkunft löschen? Zuteilungen dorthin werden entfernt.')) act(async () => { await db.del('stays', el.dataset.id); closeSheet(); await refresh(); }); },
  night: (el) => openNightSheet(el.dataset.pid, el.dataset.night),
  'assign-all': (el) => openNightSheet(el.dataset.pid, null, true),
  'set-night': (el) => {
    const pid = el.dataset.pid, all = el.dataset.all || $('[data-apply-all]')?.checked;
    const ns = all ? presentNights(pid) : [el.dataset.night];
    if (!ns.length) return toast('Keine Nächte im Zeitraum', true);
    act(async () => { await setNights(pid, ns, el.dataset.stay); closeSheet(); await refresh(); });
  },
  'clear-night': (el) => { const pid = el.dataset.pid, ns = el.dataset.all ? presentNights(pid) : [el.dataset.night]; act(async () => { await setNights(pid, ns, null); closeSheet(); await refresh(); }); },
  'set-local': (el) => act(async () => { await db.upd('participants', el.dataset.pid, { local: true }); closeSheet(); toast('Als „zu Hause“ markiert'); await refresh(); }),
  'new-event': (el) => openEventEditor(null, el.dataset.station ? { station_id: el.dataset.station } : {}),
  'edit-event': (el) => openEventEditor(el.dataset.id),
  event: (el) => openEventDetail(el.dataset.id),
  'delete-event': (el) => { if (confirm('Programmpunkt löschen?')) act(async () => { await db.del('events', el.dataset.id); closeSheet(); await refresh(); }); },
  rsvp: (el) => act(async () => {
    const { eid, pid, val } = el.dataset;
    if (rsvpOf(eid, pid) === val) chk(await sb.from('rsvps').delete().eq('event_id', eid).eq('participant_id', pid));
    else chk(await sb.from('rsvps').upsert({ plan_id: S.plan.id, event_id: eid, participant_id: pid, status: val }));
    const inSheet = !!el.closest('.sheet');
    await loadPlan(S.plan.id); S.render?.();
    if (inSheet) { openEventDetail(eid); $('#sheet-root .sheet')?.classList.add('show'); $('#sheet-root .backdrop')?.classList.add('show'); }
  }),
  'new-part': () => openPartEditor(),
  'edit-part': (el) => openPartEditor(el.dataset.id),
  'delete-part': (el) => { if (confirm('Person löschen? Sie wird aus allen Reisen, Nächten und Zusagen entfernt.')) act(async () => { await db.del('participants', el.dataset.id); closeSheet(); go('/p/' + S.plan.id); await refresh(); }); },
  unclaim: (el) => { if (confirm('Verknüpfung lösen? Das Profil kann dann wieder übernommen werden.')) act(async () => { chk(await sb.rpc('unclaim_participant', { p_participant: el.dataset.id })); closeSheet(); await refresh(); }); },
  followup: (el) => openFollowup(el.dataset.pid),
  'new-list': () => openListEditor(),
  'edit-list': (el) => openListEditor(el.dataset.id),
  'delete-list': (el) => { if (confirm('Liste mit allen Einträgen löschen?')) act(async () => { await db.del('lists', el.dataset.id); closeSheet(); go('/p/' + S.plan.id); }); },
  'edit-item': (el) => openItemEditor(el.dataset.id),
  'delete-item': (el) => act(async () => { await db.del('list_items', el.dataset.id); closeSheet(); await refresh(); }),
  'toggle-done': (el) => act(async () => { const it = S.listItems.find((i) => i.id === el.dataset.id); await db.upd('list_items', it.id, { done: !it.done }); await refresh(); }),
  'claim-item': (el) => act(async () => { await db.upd('list_items', el.dataset.id, { participant_id: me().id }); toast('Danke! 🙌'); await refresh(); }),
  ics: (el) => exportIcs(el.dataset.scope),
  'leave-plan': () => { if (confirm('Plan wirklich verlassen?')) act(async () => { chk(await sb.from('plan_members').delete().eq('plan_id', S.plan.id).eq('user_id', uid())); S.plan = null; unsubscribe(); go('/'); }); },
  'delete-plan': () => { if (confirm(`„${S.plan.title}“ endgültig löschen?`)) act(async () => { chk(await sb.from('plans').delete().eq('id', S.plan.id)); S.plan = null; unsubscribe(); toast('Plan gelöscht'); go('/'); }); },
};

// ---------------------------------------------------------------------
//  Formulare
// ---------------------------------------------------------------------
const fd = (f) => Object.fromEntries(new FormData(f).entries());
async function busy(f, fn) {
  const btn = $('button:not([type])', f); if (btn) btn.disabled = true;
  try { await fn(); } catch (e) { fail(e); } finally { if (btn) btn.disabled = false; }
}
async function withCoords(row, text, old, latK = 'lat', lngK = 'lng') {
  if (text && text !== old) { const g = await geocode(text); row[latK] = g?.lat ?? null; row[lngK] = g?.lng ?? null; }
  if (!text) { row[latK] = null; row[lngK] = null; }
}
const FORMS = {
  auth: async (f) => {
    const mode = f.dataset.mode, v = fd(f), msg = $('.auth-msg', f);
    try {
      if (mode === 'login') chk(await sb.auth.signInWithPassword({ email: v.email, password: v.password }));
      else if (mode === 'register') {
        const d = chk(await sb.auth.signUp({ email: v.email, password: v.password, options: { data: { display_name: v.name.trim() }, emailRedirectTo: redirectUrl() } }));
        if (!d.session) msg.innerHTML = '<div class="hint"><span class="h-emoji">📬</span><div><b>Fast fertig!</b> Bitte bestätige deine E-Mail-Adresse über den Link in der Mail.</div></div>';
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
  'add-self': (f) => busy(f, async () => { chk(await sb.rpc('add_self', { p_plan: S.plan.id, p_name: fd(f).name.trim() })); toast('Willkommen! 🎉'); await refresh(); go('/p/' + S.plan.id); }),
  'new-plan': (f) => busy(f, async () => {
    const v = fd(f);
    const id = chk(await sb.rpc('create_plan', { p_title: v.title.trim(), p_template: v.template, p_emoji: v.emoji, p_location: nn(v.location?.trim()), p_start: nn(v.start_date), p_end: nn(v.end_date), p_description: nn(v.description) }));
    closeSheet(); toast('Plan erstellt 🎉'); go('/p/' + id);
  }),
  'edit-plan': (f) => busy(f, async () => {
    const v = fd(f);
    chk(await sb.from('plans').update({ title: v.title.trim(), template: v.template, emoji: v.emoji || '✈️', location: nn(v.location), start_date: nn(v.start_date), end_date: nn(v.end_date), description: nn(v.description), info: nn(v.info) }).eq('id', S.plan.id));
    toast('Gespeichert ✅'); await refresh();
  }),
  join: (f) => busy(f, async () => {
    const raw = fd(f).code.trim();
    const code = raw.includes('/join/') ? raw.split('/join/')[1].split(/[?#/]/)[0] : raw;
    const id = chk(await sb.rpc('join_plan', { p_code: code })); closeSheet(); go('/p/' + id);
  }),
  leg: (f) => busy(f, async () => {
    const v = fd(f), id = f.dataset.id, mode = v.mode;
    const dep = splitPlace(v.dep_place), arr = splitPlace(v.arr_place);
    const row = {
      phase: v.phase, mode, ref: nn(mode === 'flight' ? normRef(v.ref_flight) : v.ref_other?.trim()),
      participants: pickedParts(f),
      dep_place: dep.place, dep_code: dep.code || nn(v.dep_code), dep_lat: numOrNull(v.dep_lat), dep_lng: numOrNull(v.dep_lng), dep_at: nn(v.dep_at),
      arr_place: arr.place, arr_code: arr.code || nn(v.arr_code), arr_lat: numOrNull(v.arr_lat), arr_lng: numOrNull(v.arr_lng), arr_at: nn(v.arr_at),
      needs_pickup: v.phase === 'arrival' && (!!v.needs_pickup || !!v.pickup_by), pickup_by: v.phase === 'arrival' ? nn(v.pickup_by) : null,
      notes: nn(v.notes?.trim()),
    };
    if (!row.participants.length) return toast('Bitte mindestens eine Person auswählen', true);
    if (row.dep_at && row.arr_at && row.arr_at < row.dep_at) return toast('Ankunft liegt vor der Abfahrt', true);
    for (const side of ['dep', 'arr']) {
      if (row[side + '_lat'] == null && (row[side + '_place'] || row[side + '_code'])) {
        const q = mode === 'flight' ? `${row[side + '_code'] || row[side + '_place']} airport` : [row[side + '_place'], row[side + '_code']].filter(Boolean).join(' ');
        const g = await geocode(q); if (g) { row[side + '_lat'] = g.lat; row[side + '_lng'] = g.lng; }
      }
    }
    if (id) await db.upd('legs', id, row); else await db.ins('legs', row);
    if (mode === 'flight' && row.ref && row.dep_at) {
      const date = row.dep_at.slice(0, 10);
      await sb.from('flight_cache').upsert({
        ref: row.ref, date, dep_code: row.dep_code, dep_name: row.dep_place, dep_lat: row.dep_lat, dep_lng: row.dep_lng,
        arr_code: row.arr_code, arr_name: row.arr_place, arr_lat: row.arr_lat, arr_lng: row.arr_lng,
        dep_time: tsNorm(row.dep_at).slice(11, 16), arr_time: row.arr_at ? tsNorm(row.arr_at).slice(11, 16) : null,
        arr_day_offset: row.arr_at ? Math.round((parseDate(row.arr_at) - parseDate(row.dep_at)) / 864e5) : 0,
      });
    }
    closeSheet(); await refresh();
  }),
  station: (f) => busy(f, async () => {
    const v = fd(f), id = f.dataset.id, old = id ? station(id) : null;
    const row = { name: v.name.trim(), place: nn(v.place?.trim()), start_date: nn(v.start_date), end_date: nn(v.end_date), notes: nn(v.notes?.trim()) };
    if (row.start_date && row.end_date && row.end_date < row.start_date) return toast('Abfahrt liegt vor der Ankunft', true);
    await withCoords(row, row.place, old?.place);
    const sid = id ? (await db.upd('stations', id, row), id) : (await db.ins('stations', row)).id;
    const lodge = S.stays.find((x) => x.station_id === sid && x.everyone);
    const lname = v.lodging?.trim(), laddr = nn(v.lodging_address?.trim());
    if (lname) {
      const srow = { name: lname, address: laddr, station_id: sid, everyone: true };
      await withCoords(srow, laddr, lodge?.address);
      if (lodge) await db.upd('stays', lodge.id, srow); else await db.ins('stays', srow);
    } else if (lodge) await db.del('stays', lodge.id);
    closeSheet(); await refresh();
  }),
  stay: (f) => busy(f, async () => {
    const v = fd(f), id = f.dataset.id, old = id ? stay(id) : null;
    const row = { name: v.name.trim(), station_id: nn(v.station_id), everyone: !!v.everyone, capacity: v.capacity ? parseInt(v.capacity, 10) : null, address: nn(v.address?.trim()), notes: nn(v.notes?.trim()) };
    await withCoords(row, row.address, old?.address);
    if (id) await db.upd('stays', id, row); else await db.ins('stays', row);
    closeSheet(); await refresh();
  }),
  event: (f) => busy(f, async () => {
    const v = fd(f), id = f.dataset.id, old = id ? S.events.find((e) => e.id === id) : null;
    const row = { title: v.title.trim(), start_at: nn(v.start_at), end_at: nn(v.end_at), station_id: nn(v.station_id), place: nn(v.place?.trim()), notes: nn(v.notes?.trim()) };
    await withCoords(row, row.place, old?.place);
    if (id) await db.upd('events', id, row); else await db.ins('events', row);
    closeSheet(); await refresh();
  }),
  part: (f) => busy(f, async () => {
    const v = fd(f), id = f.dataset.id;
    const row = { name: v.name.trim(), note: nn(v.note?.trim()), local: !!v.local, from_date: nn(v.from_date), to_date: nn(v.to_date) };
    if (row.from_date && row.to_date && row.to_date < row.from_date) return toast('„Geht am“ liegt vor „Kommt am“', true);
    if (id) await db.upd('participants', id, row); else await db.ins('participants', row);
    closeSheet(); await refresh();
  }),
  list: (f) => busy(f, async () => {
    const v = fd(f), id = f.dataset.id, row = { name: v.name.trim(), emoji: v.emoji || '📝' };
    if (id) { await db.upd('lists', id, row); closeSheet(); await refresh(); }
    else { const l = await db.ins('lists', row); closeSheet(); await loadPlan(S.plan.id); go(`/p/${S.plan.id}/list/${l.id}`); }
  }),
  'quick-item': (f) => busy(f, async () => { await db.ins('list_items', { list_id: f.dataset.list, title: fd(f).title.trim() }); await refresh(); $('form[data-form=quick-item] input')?.focus(); }),
  item: (f) => busy(f, async () => { const v = fd(f); await db.upd('list_items', f.dataset.id, { title: v.title.trim(), participant_id: nn(v.participant_id) }); closeSheet(); await refresh(); }),
  followup: (f) => busy(f, async () => {
    const v = fd(f);
    const id = chk(await sb.rpc('create_followup', { p_parent: S.plan.id, p_title: v.title.trim(), p_location: nn(v.location), p_start: nn(v.start_date), p_end: nn(v.end_date), p_participants: pickedParts(f) }));
    closeSheet(); toast('Folgeplan erstellt 🧭'); go('/p/' + id);
  }),
  profile: (f) => busy(f, async () => {
    S.profile = chk(await sb.from('profiles').update({ display_name: fd(f).display_name.trim() }).eq('id', uid()).select().single());
    toast('Gespeichert ✅'); renderMe();
  }),
};

// ---------------------------------------------------------------------
//  Events & Start
// ---------------------------------------------------------------------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const a = e.target.closest('a[href]');
  if (a && a !== el && el.contains(a)) return;
  e.preventDefault();
  ACT[el.dataset.act]?.(el, e);
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  FORMS[f.dataset.form]?.(f);
});
document.addEventListener('input', (e) => {
  const c = e.target.dataset?.coords;
  if (c) { const f = e.target.form; ['code', 'lat', 'lng'].forEach((k) => f.elements[`${c}_${k}`] && (f.elements[`${c}_${k}`].value = '')); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
  if (e.key === 'Enter' && e.target.matches('[data-new-part]')) { e.preventDefault(); ACT['add-part-inline'](e.target); }
});
window.addEventListener('hashchange', router);

(async function start() {
  if (!configured) return renderSetup();
  if (/type=recovery/.test(location.hash + location.search)) S.recovery = true;
  let ready = false;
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
