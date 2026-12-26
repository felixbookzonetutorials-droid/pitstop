/* Pit Stop: toilets drivers can actually stop at.
   Plain JavaScript, no build step. Map: MapLibre GL + OpenFreeMap tiles (free, no key). */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} }
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- what each kind of stop means for a driver
const CAT = {
  supermarket: { label: 'Supermarket', group: 'park', park: 'Customer car park', ps: 3, cost: 'Free customer toilets in most large stores, no purchase needed' },
  services: { label: 'Motorway services', group: 'park', park: 'Large free car park', ps: 3, cost: 'Free, open 24 hours' },
  fuel: { label: 'Fuel station', group: 'park', park: 'Forecourt: pull into a bay, not a pump', ps: 3, tu: 1, cost: 'Ask at the till. Not every forecourt has a customer toilet' },
  mcd_dt: { label: "McDonald's drive-thru", group: 'mcd', park: 'Customer car park', ps: 3, cost: 'Some branches need a door code printed on a receipt' },
  mcd: { label: "McDonald's", group: 'mcd', park: 'Street parking, check the signs', ps: 1, cost: 'Some branches need a door code printed on a receipt' },
  public: { label: 'Public toilet', group: 'public', park: 'Street parking, check the signs', ps: 1, cost: null },
  community: { label: 'Community Toilet Scheme', group: 'community', park: 'Street parking, check the signs', ps: 1, cost: 'Free, no purchase needed' },
  pub: { label: 'Pub', group: 'cust', park: 'Street parking, check the signs', ps: 1, cost: 'Customer toilets, ask staff' },
  cafe: { label: 'Café / restaurant', group: 'cust', park: 'Street parking, check the signs', ps: 1, cost: 'Customer toilets, ask staff' },
  shop: { label: 'Shop', group: 'cust', park: 'Street parking, check the signs', ps: 1, cost: 'Customer toilets, ask staff' },
  station: { label: 'Tube / rail station', group: 'station', park: 'Hard to stop, little space', ps: 0, cost: null },
  ev: { label: 'EV charging hub', group: 'ev', park: 'Charging bays', ps: 3, cost: null }
};
const GROUPS = [
  { k: 'park', label: 'Supermarkets, fuel & services', color: '#00703c' },
  { k: 'mcd', label: "McDonald's", color: '#d0342c' },
  { k: 'public', label: 'Public toilets', color: '#1d6fd1' },
  { k: 'community', label: 'Community scheme', color: '#0b8a8a' },
  { k: 'cust', label: 'Pubs & cafés', color: '#c7781a' },
  { k: 'station', label: 'Stations', color: '#7d8790' },
  { k: 'ev', label: '⚡ EV charging hubs', color: '#7b3fe4', off: true }
];
const GCOL = Object.fromEntries(GROUPS.map(g => [g.k, g.color]));
const NEEDS = [{ k: 'open', label: 'Open now' }, { k: 'tc', label: 'Trusted chains' }, { k: 'free', label: 'Free' }, { k: 'parking', label: 'Easy parking' }, { k: 'h24', label: 'Open 24 h' }, { k: 'wc', label: 'Accessible' }];

// ---------- state
const saved = store.get('ps-filters', null);
const S = {
  T: [], byId: new Map(), pos: null, heading: null, speed: 0, follow: true, drive: false, voice: true,
  cats: new Set(saved ? saved.c : GROUPS.filter(g => !g.off).map(g => g.k)), needs: new Set(saved ? saved.n : []),
  walk: store.get('ps-mode', 'drive') === 'walk', alerted: new Map(), lastAlert: 0, alert: null, sel: null, panel: null, demo: null, routes: [], apt: null
};
const fb = store.get('ps-feedback', {});
S.imp = store.get('ps-units', 'imp') !== 'metric';
S.nav = store.get('ps-nav', 'google');
// electric-car drivers: charging hubs on the map, a Charge list, and hub alerts in Drive mode
S.ev = store.get('ps-ev', false); S.evMin = store.get('ps-evkw', 50); S.evNets = store.get('ps-evnets', []);
if (S.ev) S.cats.add('ev');
// your car: Tesla-only sites are offered to Tesla drivers alone; other makes can also leave out every Tesla site
S.car = store.get('ps-car', 'other'); S.noTesla = store.get('ps-notesla', false); S.tapp = store.get('ps-teslaapp', false);
const needsApp = t => S.car !== 'tesla' && !S.tapp && teslaOf(t) === 'app';
const teslaOf = t => t.ev && t.ev.tesla ? (((typeof fb === 'object' && fb[t.sid]) || {}).to || (t.rep && t.rep.teslaOnly) ? 'only' : t.ev.tesla) : '';
const TESLA = { only: '⛔ Teslas only', app: '⚠️ Tesla site: other cars need the Tesla app', card: '✓ Tesla site, any car, pay by card' };
function evOk(t) { return !t.ev || ((S.car === 'tesla' || (teslaOf(t) !== 'only' && !(S.noTesla && teslaOf(t)))) && ((t.ev.kw || 0) >= S.evMin && (!S.evNets.length || S.evNets.includes(t.ev.op)))) }
S.share = store.get('ps-usage', true);
const favs = store.get('ps-favs', {});
const APPLE = /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent) && !/android/i.test(navigator.userAgent);
// anonymous usage counts, sent once a day with the daily check-in (see About & privacy)
function count(k) { const c = store.get('ps-cnt', {}); c[k] = (c[k] || 0) + 1; store.set('ps-cnt', c) }

// ---------- geometry helpers (km)
function km(a, b) { const kx = Math.cos((a[1] + b[1]) / 2 * Math.PI / 180) * 111.32; return Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * 110.54) }
function bearing(a, b) { const kx = Math.cos((a[1] + b[1]) / 2 * Math.PI / 180) * 111.32; return (Math.atan2((b[0] - a[0]) * kx, (b[1] - a[1]) * 110.54) * 180 / Math.PI + 360) % 360 }
// walking ~5 km/h; driving ~22 km/h for the first 8 km of road, then ~40 km/h, as longer trips use faster roads
function mins(d) { const road = d * 1.35; return Math.max(1, Math.round(S.walk ? d * 1.25 * 12 : (Math.min(road, 8) / 22 + Math.max(0, road - 8) / 40) * 60)) }
function minsTxt(d) { return mins(d) + ' min' + (S.walk ? ' walk' : '') }
// distances: miles and feet by default (UK), kilometres and metres as a setting
function distTxt(d) {
  if (!S.imp) return d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1) + ' km';
  const mi = d * 0.621371; if (mi < 0.1) return Math.max(50, Math.round(d * 3280.84 / 50) * 50) + ' ft';
  return (mi < 10 ? mi.toFixed(1) : Math.round(mi)) + ' mi';
}
function distSpoken(d) {
  if (!S.imp) { const m = Math.max(50, Math.round(d * 20) * 50); return m >= 1000 ? (m / 1000).toFixed(1).replace('.0', '') + (m === 1000 ? ' kilometre' : ' kilometres') : m + ' metres' }
  const mi = d * 0.621371; if (mi < 0.1) return Math.max(50, Math.round(d * 3280.84 / 50) * 50) + ' feet';
  const v = mi < 10 ? mi.toFixed(1) : String(Math.round(mi)); return v + (v === '1.0' || v === '1' ? ' mile' : ' miles');
}

// ---------- stop helpers
function evToilet(t) { return t.rep && t.rep.toilet ? 'yes' : t.ev ? t.ev.toilet : '' }
// "4 chargers", "1 charger"
const chargers = t => { const n = t.ev.bays || t.ev.rapid || 1; return n + (n === 1 ? ' charger' : ' chargers') };
function tuOf(t) { if (t.c === 'ev') return evToilet(t) === 'unknown' ? 2 : 0; return CAT[t.c].tu || 0 }
function reportsFor(t) { return fb[t.sid] || {} }
function isFree(t) { const f = (t.f || '').toLowerCase(); if (t.c === 'station') return /free/.test(f); if (!f) return true; return /free|^0|none|no charge/.test(f) }
function is24(t) { return t.c === 'services' || !!(t.hs && t.hs.all) || /24\s*(\/\s*7|h|hours|hrs)|24-hour|always open|Mo-Su 00:00-24:00/i.test(t.h || '') }
// opening state right now: {open, until, opens, day, shut} or null when hours are unknown
function openState(t) { if (t.c === 'services') return { open: true, all: true }; return window.PSHours ? PSHours.state(t.hs) : null }
function isClosed(t) { const o = openState(t); return !!(o && o.open === false) }
function openTxt(o, long) {
  if (!o) return '';
  if (o.shut) return long ? '⚠️ Temporarily closed' : 'Closed';
  if (o.open) return o.all ? (long ? '🟢 Open 24 hours' : 'Open 24 h') : (long ? `🟢 Open now${o.until ? ' · until ' + o.until : ''}` : 'Open now');
  return long ? `🔴 Closed now${o.opens ? ' · opens ' + o.opens + (o.day ? ' ' + o.day : '') : ''}` : 'Closed';
}
function costText(t) { const c = CAT[t.c]; if (c.cost) return c.cost; const f = t.f || ''; if (!f) return 'Free (as listed)'; if (/paid/i.test(f)) return 'Paid'; return f }
function score(t) { const c = CAT[t.c]; let s = c.ps - tuOf(t) + (t.tc ? 1 : 0) + (t.rep && t.rep.toilet ? 2 : 0); if (isFree(t)) s += 1; if (is24(t)) s += 1; const r = fb[t.sid]; if (r) s += (r.up || 0) * 0.5 - (r.down || 0); return s }
function walkScore(t) {
  const base = { public: 3, community: 3, station: 2, cafe: 2, pub: 2, shop: 1, mcd: 2, mcd_dt: 2, supermarket: 2, services: 1, fuel: 0, ev: 0 }[t.c] || 0;
  let s = base - (t.c === 'ev' ? (evToilet(t) === 'unknown' ? 0 : -1) : 0) + (t.rep && t.rep.toilet ? 2 : 0) + (isFree(t) ? 1 : 0) + (is24(t) ? 0.5 : 0) + (t.w ? 0.25 : 0);
  const r = fb[t.sid]; if (r) s += (r.up || 0) * 0.5 - (r.down || 0); return s;
}
function matches(t) {
  const c = CAT[t.c]; if (!S.cats.has(c.group)) return false;
  if ((t.rep && t.rep.toilet === false) || (fb[t.sid] && fb[t.sid].nt)) return false;
  if (t.ev && !evOk(t)) return false;
  if (S.needs.has('tc') && !t.tc) return false;
  if (S.needs.has('free') && !isFree(t)) return false;
  if (S.needs.has('parking') && !S.walk && c.ps < 3) return false;
  if (S.needs.has('h24') && !is24(t)) return false;
  if (S.needs.has('open') && isClosed(t)) return false;
  if (S.needs.has('wc') && !t.w) return false;
  return true;
}
const NAVS = { google: 'Google Maps', waze: 'Waze', apple: 'Apple Maps' };
function navApps() { return ['google', 'waze', 'apple'].filter(a => !(a === 'waze' && S.walk) && !(a === 'apple' && !APPLE)) }
function navPref() { const a = navApps(); return a.includes(S.nav) ? S.nav : 'google' }
function navUrlFor(app, t) {
  if (app === 'waze') return `https://waze.com/ul?ll=${t.la},${t.lo}&navigate=yes`;
  if (app === 'apple') return `https://maps.apple.com/?daddr=${t.la},${t.lo}&dirflg=${S.walk ? 'w' : 'd'}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${t.la},${t.lo}&travelmode=${S.walk ? 'walking' : 'driving'}`;
}
function navUrl(t) { return navUrlFor(navPref(), t) }
function here() { return S.pos || (map ? [map.getCenter().lng, map.getCenter().lat] : [-0.12, 51.5]) }

// ---------- map
const map = new maplibregl.Map({
  container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
  center: store.get('ps-last', null) || [-2.5, 54.3], zoom: store.get('ps-last', null) ? 13 : 4.8, attributionControl: { compact: true }, pitchWithRotate: false
});
map.touchPitch && map.touchPitch.disable();
const carEl = document.createElement('div'); carEl.className = 'car';
carEl.innerHTML = '<svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="13" fill="#1d6fd1" stroke="#fff" stroke-width="3"/><path d="M15 6 L21 21 L15 17.5 L9 21 Z" fill="#fff"/></svg>';
const carMk = new maplibregl.Marker({ element: carEl, rotationAlignment: 'map' });
let mapReady = false;

function stopsGeo() {
  return { type: 'FeatureCollection', features: S.T.filter(matches).map(t => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [t.lo, t.la] },
    properties: { id: t.id, col: GCOL[CAT[t.c].group], big: CAT[t.c].ps >= 3 || t.tc ? 1 : 0, s: score(t) }
  })) };
}
function refreshStops() { if (mapReady) map.getSource('stops').setData(stopsGeo()) }
function setSel(t) {
  if (!mapReady) return;
  map.getSource('sel').setData({ type: 'FeatureCollection', features: t ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [t.lo, t.la] }, properties: {} }] : [] });
}

map.on('load', () => {
  map.addSource('stops', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('sel', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'sel-ring', type: 'circle', source: 'sel', paint: { 'circle-radius': 18, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 4, 'circle-stroke-color': '#111' } });
  map.addLayer({ id: 'stops', type: 'circle', source: 'stops', layout: { 'circle-sort-key': ['get', 's'] }, paint: {
    'circle-color': ['get', 'col'],
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, ['case', ['==', ['get', 'big'], 1], 2.4, 1.6], 10, ['case', ['==', ['get', 'big'], 1], 4.5, 3.2], 14, ['case', ['==', ['get', 'big'], 1], 9, 6.5], 17, ['case', ['==', ['get', 'big'], 1], 13, 9]],
    'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 13, 2]
  } });
  map.on('click', 'stops', e => { const f = e.features && e.features[0]; if (f) openStop(S.byId.get(f.properties.id), false) });
  map.on('mouseenter', 'stops', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'stops', () => map.getCanvas().style.cursor = '');
  for (const a of AIRPORTS) {
    const el = document.createElement('div'); el.className = 'aptmk'; el.textContent = '✈'; el.title = a.n;
    el.addEventListener('click', ev => { ev.stopPropagation(); openAirport(a) });
    new maplibregl.Marker({ element: el }).setLngLat([a.lon, a.lat]).addTo(map);
  }
  mapReady = true; refreshStops(); if (S.sel) setSel(S.sel); mapMsg(false);
});
map.on('dragstart', () => { S.follow = false });

// ---------- never leave a blank map: explain and offer a reload
function mapMsg(show) { const m = $('mapmsg'); if (m) m.hidden = !show }
map.on('error', () => { if (!mapReady) mapMsg(true) });
setTimeout(() => { if (!mapReady) mapMsg(true) }, 15000);
$('mapReload').onclick = () => location.reload();
// phones can take the map's graphics memory away while the app is in the background; repaint or reload on return
let glLost = false;
try { const cv = map.getCanvas && map.getCanvas(); if (cv && cv.addEventListener) { cv.addEventListener('webglcontextlost', () => { glLost = true }); cv.addEventListener('webglcontextrestored', () => { glLost = false; try { map.triggerRepaint() } catch (e) {} }) } } catch (e) {}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  try { map.resize(); map.triggerRepaint && map.triggerRepaint() } catch (e) {}
  setTimeout(() => { if (glLost) { try { sessionStorage.setItem('ps-relaunch', '1') } catch (e) {} location.reload() } }, 1500);
});
$('recenter').onclick = () => { S.follow = true; if (S.pos) map.easeTo({ center: S.pos, zoom: Math.max(map.getZoom(), 14) }); else if (S.gpsDenied) toast(/iphone|ipad/i.test(navigator.userAgent) ? 'Location is off. Turn it on in Settings → Safari → Location, then reopen Pit Stop' : 'Location is off. Tap the icon left of the web address → Permissions → Location → Allow'); else { toast('Finding you…'); startGPS() } };

// ---------- GPS
let watchId = null, lastFix = null;
function gpsStatus(txt, cls) { const g = $('gps'); g.className = 'pill ' + (cls || ''); g.querySelector('span').textContent = txt }
function startGPS() {
  if (!('geolocation' in navigator)) { gpsStatus('No GPS on this device', 'err'); return }
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  navigator.geolocation.getCurrentPosition(p => { if (!S.pos && !S.demo) onPosition([p.coords.longitude, p.coords.latitude], null, null, p.coords.accuracy) }, () => {}, { enableHighAccuracy: false, maximumAge: 600000, timeout: 8000 });
  watchId = navigator.geolocation.watchPosition(p => {
    if (S.demo) return;
    onPosition([p.coords.longitude, p.coords.latitude], p.coords.heading, p.coords.speed, p.coords.accuracy);
  }, err => {
    gpsStatus(err.code === 1 ? 'Location off' : 'GPS signal lost', 'err'); S.gpsDenied = err.code === 1;
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
function onPosition(c, heading, speed, acc) {
  const prev = lastFix; lastFix = { c, t: Date.now() };
  if ((heading == null || isNaN(heading)) && prev && km(prev.c, c) > 0.015) heading = bearing(prev.c, c);
  if (heading != null && !isNaN(heading)) S.heading = heading;
  if (speed == null || isNaN(speed)) speed = prev ? km(prev.c, c) * 1000 / Math.max(1, (lastFix.t - prev.t) / 1000) : 0;
  const first = !S.pos; S.speed = speed; S.pos = c;
  if (!S.demo && (first || !S.savedAt || Date.now() - S.savedAt > 60000)) { store.set('ps-last', [+c[0].toFixed(4), +c[1].toFixed(4)]); S.savedAt = Date.now() }
  gpsStatus(S.demo ? 'Test drive' : (acc && acc > 100 ? 'GPS weak' : 'GPS on') + (S.speed > 2 ? ' · ' + Math.round(S.speed * 2.237) + ' mph' : ''), 'ok');
  carMk.setLngLat(c).addTo(map); carMk.setRotation(S.heading || 0);
  if (first && !S.demo) {
    // the first fix always brings the map to the person, even if they touched the map while waiting
    S.follow = true; S.centeredOnce = true; map.easeTo({ center: c, zoom: S.walk ? 16 : 14, duration: 1200 });
    if (S.panel === 'now') openNow(); else if (S.panel === 'check') openCheck(S.welcomeOpen);
  } else if (S.follow) {
    const opts = { center: c, duration: 900 };
    if (S.drive) { opts.zoom = S.speed > 22 ? 13 : S.speed > 12 ? 14.5 : 15.5; if (S.heading != null && S.speed > 3) opts.bearing = S.heading }
    else if (!S.centeredOnce) { opts.zoom = S.walk ? 16 : 14; S.centeredOnce = true }
    map.easeTo(opts);
  }
  if (S.drive) { updateAlert(); scan(); updateStrip() } else suggestDrive();
  visitWatch(c);
  if (S.panel === 'now' && S.nowAt && (km(S.nowAt, c) > 0.15 || Date.now() - S.nowT > 30000)) openNow(true);
}

// ---------- noticed you're driving? offer Drive mode (it can't start itself: phones need a tap before speaking)
function suggestDrive() {
  if (S.walk || S.demo || S.drive) { S.fastSince = 0; return }
  if (S.speed > 6.7) { S.fastSince = S.fastSince || Date.now() } else { S.fastSince = 0; return }   // 15 mph
  if (Date.now() - S.fastSince < 20000 || Date.now() - store.get('ps-suggested', 0) < 30 * 60000 || !$('suggest').hidden) return;
  store.set('ps-suggested', Date.now()); $('suggest').hidden = false;
}
function hideSuggest() { const s = $('suggest'); if (s) s.hidden = true }
$('sgYes').onclick = () => { hideSuggest(); if (!S.drive) $('aDrive').click() };
$('sgNo').onclick = hideSuggest;

// ---------- drive mode: watch the road ahead and alert
function scan() {
  if (!S.pos || S.heading == null || S.alert) return;
  const now = Date.now(); if (now - S.lastAlert < 45000) return;
  const v = S.speed * 3.6, ahead = Math.min(2.2, Math.max(0.6, 0.35 + v / 60 * 0.9)), side = v > 70 ? 0.35 : 0.22;
  const hr = S.heading * Math.PI / 180, fx = Math.sin(hr), fy = Math.cos(hr), kx = Math.cos(S.pos[1] * Math.PI / 180) * 111.32;
  let best = null;
  for (const t of S.T) {
    if (Math.abs(t.la - S.pos[1]) > 0.03 || !matches(t) || score(t) < 2 || (tuOf(t) && !(S.ev && t.ev)) || isClosed(t)) continue; // no alerts where a toilet is not likely (forecourts, unknown EV hubs), except hubs for EV drivers, or where the place is closed
    const seen = S.alerted.get(t.id); if (seen && now - seen < 30 * 60000) continue;
    const dx = (t.lo - S.pos[0]) * kx, dy = (t.la - S.pos[1]) * 110.54, a = dx * fx + dy * fy, s = dx * fy - dy * fx;
    if (a > 0.12 && a < ahead && Math.abs(s) < side) { const sc = score(t) * 2 + (S.ev && t.ev ? 6 : 0) - a * 2 - Math.abs(s) * 4; if (!best || sc > best.sc) best = { t, a, s, sc } }
  }
  if (best) fire(best);
}
// where a stop is relative to the car: a = km ahead (negative = behind), s = km to the right (negative = left)
function rel(t) {
  const hr = S.heading * Math.PI / 180, fx = Math.sin(hr), fy = Math.cos(hr), kx = Math.cos(S.pos[1] * Math.PI / 180) * 111.32;
  const dx = (t.lo - S.pos[0]) * kx, dy = (t.la - S.pos[1]) * 110.54;
  return { a: dx * fx + dy * fy, s: dx * fy - dy * fx, d: Math.hypot(dx, dy) };
}
function alertWords(b) {
  const side = b.s > 0.03 ? 'right' : b.s < -0.03 ? 'left' : 'ahead';
  if (b.a < 0.09 && side !== 'ahead') return { side, dist: 'Now', spoken: 'now', head: `Now on your ${side}` };
  const a = S.imp ? Math.max(b.a, 0.015) : Math.max(0.05, Math.round(Math.max(b.a, 0.05) * 20) / 20);
  const dist = distTxt(a), spoken = distSpoken(a);
  return { side, dist, spoken, head: `${dist} ${side === 'ahead' ? 'ahead' : 'on your ' + side}` };
}
function showAlert() {
  const b = S.alert, t = b.t, w = alertWords(b);
  $('alArrow').textContent = w.side === 'left' ? '↰' : w.side === 'right' ? '↱' : '↑';
  $('alBig').textContent = `${w.head}: ${t.ev ? '⚡ ' : ''}${t.n}`;
  return w;
}
function fire(b) {
  const t = b.t, c = CAT[t.c]; S.alerted.set(t.id, Date.now()); S.lastAlert = Date.now(); S.alert = { ...b, minD: rel(t).d, firedAt: Date.now() };
  const w = showAlert();
  $('alSmall').textContent = t.ev ? `⚡ ${t.ev.mcd ? "McDonald's · " : ''}${chargers(t)}, up to ${t.ev.kw} kW · toilet ${evToilet(t) === 'yes' ? 'confirmed' : 'likely'}` : `${t.tc ? '✓ ' : ''}${c.label} · ${c.park}`;
  $('alGo').href = navUrl(t); $('alert').hidden = false; $('strip').hidden = true; setSel(t);
  // speak at most twice per stop: once now, once as a short reminder when it is alongside
  const where = `${w.spoken} ${w.side === 'ahead' ? 'ahead' : 'on your ' + w.side}`;
  const line = t.ev ? `Charging hub ${where}: ${t.ev.mcd ? "McDonald's, " : ''}${t.ev.op || t.n}. ${chargers(t)}, up to ${t.ev.kw} kilowatts. ${needsApp(t) ? 'You need the Tesla app here. ' : ''}${({ yes: 'Toilet confirmed.', likely: 'Toilet likely.', unknown: 'Toilet not confirmed.' })[evToilet(t)]}`
    : `Your next pit stop is ${where}: ${t.n}. ${c.park}.`;
  count('alert'); chime(); setTimeout(() => say(line), 650);
  clearTimeout(fire.tm); fire.tm = setTimeout(() => { if (S.alert && S.alert.t === t) dismissAlert() }, 4 * 60000);
}
// called on every GPS reading: count the distance down, and clear the alert once the stop is behind you
function updateAlert() {
  const b = S.alert; if (!b || !S.pos || S.heading == null) return;
  const r = rel(b.t);
  if (r.a < -0.03 || r.d > b.minD + 0.3) { dismissAlert(); S.lastAlert = Date.now() - 37000; return } // passed or turned away: look again in ~8 s
  b.minD = Math.min(b.minD, r.d); b.a = r.a; b.s = r.s; const w = showAlert();
  if (w.dist === 'Now' && !b.saidNow && Date.now() - b.firedAt > 6000) { b.saidNow = true; say(`Pit stop on your ${w.side} now.`) }
}
function dismissAlert() { S.alert = null; $('alert').hidden = true; setSel(S.sel); S.stripT = 0 }
// Drive mode: the nearest good stops, each with an arrow showing where it is relative to your direction of travel
function updateStrip() {
  const el = $('strip'); if (!el) return;
  if (!S.drive || !S.pos || S.heading == null || S.alert) { el.hidden = true; return }
  const now = Date.now(); if (now - (S.stripT || 0) < 900) return; S.stripT = now;
  const rows = [];
  for (const t of S.T) {
    if (Math.abs(t.la - S.pos[1]) > 0.03 || !matches(t) || score(t) < 2 || (tuOf(t) && !(S.ev && t.ev)) || isClosed(t)) continue;
    const r = rel(t); if (r.d > 3.2 || r.a < -0.08) continue; rows.push({ t, ...r, fav: !!favs[t.sid] });
  }
  rows.sort((x, y) => (x.a < 0) - (y.a < 0) || x.d - y.d);
  const top = []; for (const o of rows) { if (top.some(q => km([q.t.lo, q.t.la], [o.t.lo, o.t.la]) < 0.06)) continue; top.push(o); if (top.length === 5) break }
  if (!top.length) { el.hidden = true; return }
  el.innerHTML = top.map(o => { const ang = Math.round(Math.atan2(o.s, o.a) * 180 / Math.PI), nm = o.t.ev ? '⚡ ' + (o.t.ev.mcd ? "McDonald's" : o.t.ev.op || 'EV hub') : (o.t.br || o.t.n.split(',')[0]);
    return `<button class="chipx" data-id="${o.t.id}"><span class="ar"><span style="display:inline-block;transform:rotate(${ang}deg)">↑</span></span>${o.fav ? '★ ' : ''}${esc(nm.length > 16 ? nm.slice(0, 15).trim() + '…' : nm)}<span class="ds">${distTxt(o.d)}</span></button>` }).join('');
  el.hidden = false; el.querySelectorAll('.chipx').forEach(b => b.onclick = () => openStop(S.byId.get(+b.dataset.id), true));
}
$('alSkip').onclick = () => { dismissAlert(); S.lastAlert = Date.now() };
$('alGo').addEventListener('click', () => { count('nav'); if (S.alert) rememberVisit(S.alert.t); setTimeout(dismissAlert, 300) });

// ---------- sound
const audio = { ctx: null, voice: null, primed: false };
function unlockAudio() {
  try { audio.ctx = audio.ctx || new (window.AudioContext || window.webkitAudioContext)(); if (audio.ctx.state !== 'running') audio.ctx.resume() } catch (e) {}
  try { if ('speechSynthesis' in window && !audio.primed) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); audio.primed = true } } catch (e) {}
}
function chime() { const c = audio.ctx; if (!c) return; try { const t = c.currentTime; [880, 1318.5].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; const s0 = t + i * .17; g.gain.setValueAtTime(.0001, s0); g.gain.exponentialRampToValueAtTime(.4, s0 + .02); g.gain.exponentialRampToValueAtTime(.0001, s0 + .55); o.connect(g); g.connect(c.destination); o.start(s0); o.stop(s0 + .6) }) } catch (e) {} }
function pickVoice() { try { const vs = speechSynthesis.getVoices(); audio.voice = vs.find(v => /en[-_]GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null } catch (e) {} }
if ('speechSynthesis' in window) { pickVoice(); try { speechSynthesis.onvoiceschanged = pickVoice } catch (e) {} }
function say(text, force) {
  if ((!S.voice && !force) || !('speechSynthesis' in window)) return;
  if (ear) { try { ear.abort() } catch (e) {} } // the microphone must not hear the app ("your next pit stop" would wake it)
  audio.saidAt = Date.now();
  try { const go = () => { const u = new SpeechSynthesisUtterance(text); u.lang = 'en-GB'; if (audio.voice) u.voice = audio.voice; speechSynthesis.resume(); speechSynthesis.speak(u) };
    if (speechSynthesis.speaking || speechSynthesis.pending) { speechSynthesis.cancel(); setTimeout(go, 120) } else go() } catch (e) {}
}

// ---------- keep the screen on while Pit Stop is open (setting, on by default)
S.awake = store.get('ps-awake', true);
let wake = null, nsv = null;
const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
function noSleepVideo() {   // fallback for phones without the Wake Lock API: a tiny invisible looping video keeps the screen on
  if (!nsv) { nsv = document.createElement('video'); nsv.src = 'nosleep.mp4'; nsv.muted = true; nsv.loop = true; nsv.playsInline = true; nsv.setAttribute('playsinline', ''); nsv.setAttribute('muted', '');
    nsv.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none'; document.body.appendChild(nsv) }
  const p = nsv.play(); if (p && p.catch) p.catch(() => {});
}
async function keepAwake() {
  if (!S.awake || document.visibilityState !== 'visible') return;
  let ok = false;
  try { if ('wakeLock' in navigator) { if (wake && !wake.released) return; wake = await navigator.wakeLock.request('screen'); ok = true; wake.addEventListener('release', () => { wake = null; setTimeout(keepAwake, 1000) }) } } catch (e) {}
  if (!ok || IOS) noSleepVideo();
}
function letSleep() { try { if (wake) wake.release() } catch (e) {} wake = null; if (nsv) nsv.pause() }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake() });
document.addEventListener('pointerdown', keepAwake, { passive: true });
setInterval(() => { if (S.awake && !wake) keepAwake() }, 20000);

// ---------- panels
const body = $('body');
function setPanel(name) {
  S.panel = name;
  for (const [id, n] of [['aApt', 'apt'], ['aFilt', 'filt'], ['aCheck', 'check'], ['aCharge', 'charge']]) $(id).setAttribute('aria-pressed', name === n);
  layoutFab();
}
function head(title) { return `<div class="h"><h2>${title}</h2><button class="x" data-close aria-label="Close">×</button></div>` }
function wireClose() { const x = body.querySelector('[data-close]'); if (x) x.onclick = () => { body.innerHTML = ''; setPanel(null); S.sel = null; setSel(null) } }
function itemHTML(t, d, extra) {
  const c = CAT[t.c];
  const meta = t.ev ? `${t.ev.mcd ? "🍔 McDonald's · " : ''}⚡ ${chargers(t)} · ${t.ev.kw} kW${teslaOf(t) ? ' · <b>' + TESLA[teslaOf(t)] + '</b>' : t.ev.op ? ' · ' + esc(t.ev.op) : ''} · toilet ${({ yes: 'confirmed', likely: 'likely', unknown: 'unknown' })[evToilet(t)]}`
    : S.walk ? `${esc(c.label)} · ${['cust', 'mcd'].includes(c.group) ? 'customers' : isFree(t) ? 'free' : 'paid'}${t.w ? ' · ♿' : ''}`
    : `${t.tc ? '✓ ' : ''}${esc(c.label)} · ${c.ps >= 3 ? 'car park' : c.ps ? 'street parking' : 'hard to stop'}`;
  const o = openState(t), ot = o ? `<span class="${o.open ? 'op' : 'cl'}">${openTxt(o)}</span>` : '';
  return `<span class="dot" style="background:${GCOL[c.group]}"></span><span style="min-width:0"><div class="t">${favs[t.sid] ? '★ ' : ''}${esc(t.n)}</div><div class="m">${extra || ''}${t.rep && t.rep.toilet ? '✓ Verified · ' : ''}${meta}${ot ? ' · ' + ot : ''}</div></span><span class="d">${minsTxt(d)}<small>${distTxt(d)}</small></span>`;
}
function fillList(el, rows) {
  el.innerHTML = ''; if (!rows.length) { el.innerHTML = '<p class="fine">Nothing nearby matches your filters. Try removing one.</p>'; return }
  for (const o of rows) {
    const row = document.createElement('div'); row.className = 'itemrow';
    const b = document.createElement('button'); b.className = 'item'; b.innerHTML = itemHTML(o.t, o.d, o.pin ? '★ Used by drivers · ' : o.note || ''); b.onclick = () => openStop(o.t, true);
    const g = document.createElement('a'); g.className = 'go'; g.href = navUrl(o.t); g.target = '_blank'; g.rel = 'noopener'; g.innerHTML = 'Go<br>↗'; g.setAttribute('aria-label', 'Directions to ' + o.t.n);
    g.addEventListener('click', () => { count('nav'); rememberVisit(o.t) });
    row.append(b, g); el.appendChild(row);
  }
}

// always the closest first. A place that is closed, or not likely to have a toilet, never pushes in front: it comes back as "maybe"
const byDist = (a, b) => a.d - b.d;
function nearest(c, radius) {
  const all = S.T.filter(matches).map(t => ({ t, d: km(c, [t.lo, t.la]) })).filter(o => o.d < radius).sort(byDist);
  const good = o => !isClosed(o.t) && !tuOf(o.t);
  return { sure: all.filter(good), maybe: all.filter(o => !good(o)) };
}
function openNow(refresh) {
  if (!refresh) unlockAudio(); setPanel('now');
  const c = here(); S.nowAt = c; S.nowT = Date.now(); let near = nearest(c, S.walk ? 1.5 : 5); if (near.sure.length < 3) near = nearest(c, S.walk ? 5 : 25);
  const rows = near.sure.slice(0, 6), last = rows.length ? rows[rows.length - 1].d : Infinity;
  const maybe = near.maybe.filter(o => o.d < last).slice(0, 3).map(o => ({ ...o, note: isClosed(o.t) ? '' : 'Toilet not certain · ' }));
  const shown = new Set([...rows, ...maybe].map(o => o.t));
  const fv = S.T.filter(t => favs[t.sid] && !shown.has(t)).map(t => ({ t, d: km(c, [t.lo, t.la]) })).filter(o => o.d < 8).sort(byDist).slice(0, 3);
  body.innerHTML = head((S.walk ? 'Nearest toilets on foot' : 'Nearest stops') + (S.pos ? '' : ' to the map centre')) + '<div class="list" id="nowList"></div>' + (maybe.length ? '<p class="fine"><b>Also close, but closed or may have no toilet</b></p><div class="list" id="maybeList"></div>' : '') + (fv.length ? '<p class="fine"><b>★ Your other saved stops</b></p><div class="list" id="favList"></div>' : '') + (S.pos ? '' : '<p class="fine">Turn on location to use where you are.</p>');
  fillList($('nowList'), rows);
  if (maybe.length) fillList($('maybeList'), maybe);
  if (fv.length) fillList($('favList'), fv);
  wireClose();
}
$('aNow').onclick = () => { count('now'); openNow() };

function openStop(t, center) {
  if (!t) return; S.sel = t; setSel(t); setPanel('stop');
  const c = CAT[t.c], d = km(here(), [t.lo, t.la]), r = fb[t.sid] || {};
  body.innerHTML = head('Stop') + `<div class="card">
    <div class="badges"><span class="badge" style="background:${GCOL[c.group]}">${esc(c.label)}</span>${t.tc ? '<span class="badge trust">✓ Trusted chain</span>' : ''}${t.rep && t.rep.toilet ? `<span class="badge conf">✓ Verified${t.rep.yes > 1 ? ' by ' + t.rep.yes + ' drivers' : ' by a driver'}</span>` : ''}</div>
    <h3>${esc(t.n)}</h3>
    <dl>
      <dt>${S.pos ? 'From you' : 'Distance'}</dt><dd class="stat">${distTxt(d)} · about ${minsTxt(d)}</dd>
      ${t.ev ? `<dt>Charging</dt><dd>${t.ev.bays ? t.ev.bays + ' bays · ' : ''}${t.ev.rapid} rapid connectors${t.ev.ultra ? ` (${t.ev.ultra} at 150 kW+)` : ''} · up to <span class="stat">${t.ev.kw} kW</span>${t.ev.op ? '<br>' + esc(t.ev.op) : ''}</dd>
      ${teslaOf(t) ? `<dt>Which cars</dt><dd><b>${TESLA[teslaOf(t)]}</b>${teslaOf(t) === 'app' ? '. Set up the app before you go, and check there that this site takes your car.' : ''}${teslaOf(t) === 'only' ? '' : '<br><button class="btn" id="onlyTes">It’s Teslas only here</button>'}</dd>` : ''}
      <dt>Toilet</dt><dd>${evToilet(t) === 'yes' ? '✓ Confirmed by drivers' : evToilet(t) === 'likely' ? 'Likely' + (t.ev.at ? ': hub is at ' + esc(t.ev.at) : ' (services or forecourt site)') : 'Unknown. Been here? Tell us below'}${evToilet(t) === 'unknown' ? nearToilet(t) : ''}</dd>
      ${t.ev.cost ? `<dt>Price</dt><dd>${esc(t.ev.cost)}</dd>` : ''}
      <dt>Access</dt><dd>${esc(t.ev.acc)}</dd>` : `${S.walk ? '' : `<dt>Parking</dt><dd>${esc(c.park)}</dd>`}
      <dt>Cost</dt><dd>${esc(costText(t))}</dd>`}
      ${t.ev ? '' : `<dt>Hours</dt><dd>${openState(t) ? `<b>${openTxt(openState(t), true)}</b><br>` : ''}${is24(t) && !t.h ? (openState(t) ? '' : 'Open 24 hours') : t.h ? `<span class="fine">${esc(t.h)}</span>` : 'Not listed'}</dd>`}
      ${S.walk && t.w ? '<dt>Access</dt><dd>♿ Wheelchair accessible</dd>' : ''}
      ${t.a ? `<dt>Address</dt><dd>${esc(t.a)}</dd>` : ''}
      ${t.rep ? `<dt>Drivers say</dt><dd>${esc(t.rep.note)} <span class="fine">(${t.rep.yes > 1 ? t.rep.yes + ' drivers' : esc(t.rep.by)}, ${esc(t.rep.date)})</span></dd>` : ''}
      <dt>Source</dt><dd class="fine">${esc(t.s)}</dd>
    </dl>
    <div class="row">${[navPref()].concat(navApps().filter(a => a !== navPref())).map((a, i) => `<a class="btn${i ? '' : ' primary'}" data-nav href="${navUrlFor(a, t)}" target="_blank" rel="noopener">${NAVS[a]} ↗</a>`).join('')}</div>
    <div class="row"><button class="btn" id="favBtn" aria-pressed="${!!favs[t.sid]}">${favs[t.sid] ? '★ Saved' : '☆ Save'}</button><button class="btn" id="shareBtn">📤 Share</button></div>
    <div class="checkbox"><b>Been here? Is there a toilet you can use?</b>${checkButtons(t)}</div>

  </div>`;
  wireCheck(body, t, () => openStop(t, false));
  body.querySelectorAll('[data-nav]').forEach(a => a.addEventListener('click', () => { count('nav'); rememberVisit(t) }));
  $('favBtn').onclick = () => { if (favs[t.sid]) delete favs[t.sid]; else { favs[t.sid] = 1; count('fav') } store.set('ps-favs', favs); toast(favs[t.sid] ? 'Saved. It will show first in Need a loo when you are nearby' : 'Removed from saved stops'); openStop(t, false) };
  $('shareBtn').onclick = () => shareStop(t);
  if ($('onlyTes')) $('onlyTes').onclick = () => {
    fb[t.sid] = { ...(fb[t.sid] || {}), to: 1 }; store.set('ps-feedback', fb); refreshStops();
    sendReport({ type: 'feedback', text: `TESLA ONLY: ${t.n} (${t.sid})` }); toast('Thanks. Marked Teslas only, and it won’t be suggested to you again'); openStop(t, false);
  };
  body.querySelectorAll('[data-near]').forEach(a => a.onclick = e => { e.preventDefault(); openStop(S.byId.get(+a.dataset.near), true) });
  wireClose(); count('stop');
  if (center) { S.follow = false; map.easeTo({ center: [t.lo, t.la], zoom: Math.max(map.getZoom(), 15) }) }
}

// for a hub without a known toilet: the nearest place within a short walk that probably has one
function nearToilet(h) {
  let best = null;
  for (const t of S.T) { if (t.ev || Math.abs(t.la - h.la) > 0.006 || tuOf(t) || isClosed(t) || !CAT[t.c] || CAT[t.c].ps < 1) continue;
    const d = km([h.lo, h.la], [t.lo, t.la]); if (d < 0.45 && (!best || d < best.d)) best = { t, d } }
  return best ? `<br><span class="fine">Nearest likely toilet: <a href="#" data-near="${best.t.id}">${esc(best.t.n)}</a>, ${distTxt(best.d)} walk</span>` : '';
}
// ---------- ⚡ Charge: the charging hubs, closest first
function openCharge() {
  setPanel('charge'); const c = here();
  const nets = [...new Set(S.T.filter(t => t.ev && t.ev.op).map(t => t.ev.op))];
  const byCount = {}; S.T.forEach(t => { if (t.ev && t.ev.op) byCount[t.ev.op] = (byCount[t.ev.op] || 0) + 1 });
  nets.sort((a, b) => byCount[b] - byCount[a]);
  const hubs = r => S.T.filter(t => t.ev && matches(t)).map(t => ({ t, d: km(c, [t.lo, t.la]) })).filter(o => o.d < r)
    .sort(byDist);
  let all = hubs(30); if (!all.length) all = hubs(120).slice(0, 3);
  const rows = all.slice(0, 8);
  // the one big suggestion is never a site that a car like yours may not be able to use
  if (S.car !== 'tesla') { const i = rows.findIndex(o => !needsApp(o.t)); if (i > 0) rows.unshift(...rows.splice(i, 1)) }
  // McDonald's with a charger: food, a toilet and a charge in one stop. The close ones are in the list; the next ones have their own place under it
  const mcd = all.filter(o => o.t.ev.mcd && o.d < 15 && !rows.includes(o)).slice(0, 3);
  body.innerHTML = head(S.pos ? '⚡ Charging hubs near you' : '⚡ Charging hubs near the map centre') + `
    <div class="chips" id="evCar"><button class="chip" data-car="other" aria-pressed="${S.car !== 'tesla'}">My car: not a Tesla</button><button class="chip" data-car="tesla" aria-pressed="${S.car === 'tesla'}">Tesla</button>${S.car === 'tesla' ? '' : `<button class="chip" id="noTes" aria-pressed="${S.noTesla}">Hide all Tesla sites</button><button class="chip" id="tApp" aria-pressed="${S.tapp}">I have the Tesla app</button>`}</div>
    <div class="chips" id="evKw">${[[50, 'All rapid (50 kW+)'], [100, '100 kW+'], [150, 'Ultra 150 kW+']].map(([k, l]) => `<button class="chip" data-kw="${k}" aria-pressed="${S.evMin === k}">${l}</button>`).join('')}</div>
    <details class="nets"${S.evNets.length ? ' open' : ''}><summary>Networks: ${S.evNets.length ? esc(S.evNets.join(', ')) : 'all'}</summary><div class="chips">${nets.slice(0, 14).map(n => `<button class="chip" data-net="${esc(n)}" aria-pressed="${S.evNets.includes(n)}">${esc(n)}</button>`).join('')}</div></details>
    <div id="chBest"></div>
    <p class="fine"><b>⚡ Next closest</b></p><div class="list" id="chList"></div>
    ${mcd.length ? '<p class="fine"><b>🍔 More McDonald\'s with a charger</b></p><div class="list" id="chMcd"></div>' : ''}
    <p class="fine">Hubs with 3 or more chargers at 50 kW or faster, plus McDonald's with one or two, from Open Charge Map (Apr 2026). Live charger availability isn't shown yet: check the network's app before a long detour.</p>`;
  if (rows.length) {
    const top = rows[0], e = top.t.ev;
    $('chBest').innerHTML = `<div class="best"><div><span class="fine">${rows.some(o => o.d < top.d) ? '⚡ Closest you can use without the Tesla app' : '⚡ Closest to you'}</span><br><b>${esc(top.t.n)}</b><br><span class="fine">${distTxt(top.d)} · ${minsTxt(top.d)} · ${chargers(top.t)} · up to ${e.kw} kW${teslaOf(top.t) ? ' · ' + TESLA[teslaOf(top.t)] : ''} · toilet ${({ yes: 'confirmed', likely: 'likely', unknown: 'unknown' })[evToilet(top.t)]}</span></div><a class="btn primary navbig" id="chGo" href="${navUrl(top.t)}" target="_blank" rel="noopener">Navigate ↗</a></div>`;
    $('chGo').addEventListener('click', () => { count('nav'); rememberVisit(top.t) });
    S.sel = top.t; setSel(top.t); S.follow = false; map.easeTo({ center: [top.t.lo, top.t.la], zoom: 13 });
  }
  if (mcd.length) fillList($('chMcd'), mcd);
  fillList($('chList'), rows.slice(1));
  if (!rows.length) $('chList').innerHTML = '<p class="fine">No hubs match. Try a lower speed or all networks.</p>';
  body.querySelectorAll('[data-car]').forEach(b => b.onclick = () => { S.car = b.dataset.car; store.set('ps-car', S.car); refreshStops(); openCharge() });
  if ($('tApp')) $('tApp').onclick = () => { S.tapp = !S.tapp; store.set('ps-teslaapp', S.tapp); openCharge() };
  if ($('noTes')) $('noTes').onclick = () => { S.noTesla = !S.noTesla; store.set('ps-notesla', S.noTesla); refreshStops(); openCharge() };
  body.querySelectorAll('[data-kw]').forEach(b => b.onclick = () => { S.evMin = +b.dataset.kw; store.set('ps-evkw', S.evMin); refreshStops(); openCharge() });
  body.querySelectorAll('[data-net]').forEach(b => b.onclick = () => { const n = b.dataset.net; S.evNets = S.evNets.includes(n) ? S.evNets.filter(x => x !== n) : S.evNets.concat(n); store.set('ps-evnets', S.evNets); refreshStops(); openCharge() });
  wireClose();
}
$('aCharge').onclick = () => { if (S.panel === 'charge') { body.innerHTML = ''; setPanel(null) } else { count('charge'); openCharge() } };
function setEV(on) {
  S.ev = on; store.set('ps-ev', on); document.body.classList.toggle('ev', on); $('aCharge').hidden = !on;
  if (on) S.cats.add('ev'); else S.cats.delete('ev');
  store.set('ps-filters', { c: [...S.cats], n: [...S.needs] }); refreshStops(); layoutFab();
}

function aptStops(a) {
  const c = [a.lon, a.lat];
  const all = S.T.filter(t => CAT[t.c].ps >= 3 && (!S.needs.has('h24') || is24(t))).map(t => ({ t, d: km(c, [t.lo, t.la]) })).filter(o => o.d < 15 && o.d > 0.25).sort(byDist);
  let sure = all.filter(o => !tuOf(o.t));
  if (a.pin) { const i = sure.findIndex(o => o.t.n.includes(a.pin)); if (i >= 0) sure[i] = { ...sure[i], pin: 1 } }
  sure = sure.slice(0, 4);
  return sure.concat(all.filter(o => tuOf(o.t)).slice(0, 6 - sure.length));
}
function openAirports() {
  setPanel('apt');
  body.innerHTML = head('Airport pit stops') + '<div class="apts" id="apts"></div><div id="aptBody"><p class="fine">Pick an airport to see where to stop without paying the terminal charge.</p></div>';
  for (const a of AIRPORTS) { const b = document.createElement('button'); b.className = 'apt'; b.dataset.k = a.k; b.setAttribute('aria-pressed', S.apt === a.k); b.innerHTML = `<b>${a.k}</b><span>${a.n}</span>`; b.onclick = () => openAirport(a); $('apts').appendChild(b) }
  wireClose();
  if (S.apt) openAirport(AIRPORTS.find(x => x.k === S.apt), true);
}
function openAirport(a, keep) {
  if (S.panel !== 'apt') { S.apt = a.k; openAirports(); return }
  S.apt = a.k; document.querySelectorAll('.apt').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === a.k));
  if (!keep) { S.follow = false; map.easeTo({ center: [a.lon, a.lat], zoom: 12 }) }
  const badges = `${a.conf ? '<span class="badge conf">✓ Toilets confirmed by a driver</span>' : ''}${a.none ? '<span class="badge none">✗ No toilets at waiting area</span>' : ''}<span class="badge unconf">${a.conf || a.none ? 'From a driver' : 'Driver-reported'}</span>`;
  $('aptBody').innerHTML = `<div class="card">
    <h3>✈ ${esc(a.n)} <span class="fine">(${a.k})</span></h3>
    <div class="fact"><span>Drop-off</span><span>${esc(a.charge)}</span></div>
    <div class="fact"><span>Driver wait</span><span>${esc(a.wait)}<div class="badges" style="margin-top:6px">${badges}</div></span></div>
    ${a.inside ? `<div class="fact"><span>Terminals</span><span>${esc(a.inside)}</span></div>` : ''}
    <p class="fine">Stops off the airport with free parking, closest to the airport first (times are from the airport). Places that almost always have toilets, then forecourts.</p>
    <div class="list" id="aptList"></div>
    ${a.src.length ? `<p class="fine">Sources (2026): ${a.src.map(s => `<a href="${esc(s[1])}" target="_blank" rel="noopener">${esc(s[0])}</a>`).join(' · ')}</p>` : ''}
  </div>`;
  fillList($('aptList'), aptStops(a));
}
$('aApt').onclick = () => { if (S.panel === 'apt') { body.innerHTML = ''; setPanel(null) } else { count('apt'); openAirports() } };

function openFilters() {
  setPanel('filt');
  body.innerHTML = head('Filters & settings') + `<div class="row"><button class="btn${S.ev ? ' primary' : ''}" id="evBtn" aria-pressed="${S.ev}">⚡ ${S.ev ? 'EV driver: on' : 'I drive an electric car'}</button></div><div class="chips" id="cats"></div><h2 class="fine" style="text-transform:uppercase;letter-spacing:.08em">Must have</h2><div class="chips" id="needs"></div>
    <p class="fine"><span class="stat" id="count"></span> stops match</p>
    <div class="row"><button class="btn" id="voiceBtn" aria-pressed="${S.voice}">${S.voice ? '🔊 Voice on' : '🔇 Voice off'}</button><button class="btn" id="testVoice">Test voice</button><button class="btn" id="unitsBtn">${S.imp ? '📏 Miles &amp; feet' : '📏 Kilometres &amp; metres'}</button><button class="btn" id="awakeBtn" aria-pressed="${S.awake}">${S.awake ? '💡 Screen stays on' : '🌙 Screen can sleep'}</button></div>
    <h2 class="fine" style="text-transform:uppercase;letter-spacing:.08em">Directions open in</h2><div class="chips" id="navs"></div>
    <h2 class="fine" style="text-transform:uppercase;letter-spacing:.08em">Test drive (no GPS needed)</h2>
    <div class="row"><select id="route" aria-label="Test route"></select><button class="btn primary" id="demoBtn">${S.demo ? 'Stop' : 'Start'}</button></div>
    <div class="row"><button class="btn" id="aboutBtn">ℹ️ About &amp; privacy</button></div>`;
  const cats = $('cats'); for (const g of GROUPS) { const b = document.createElement('button'); b.className = 'chip'; b.setAttribute('aria-pressed', S.cats.has(g.k)); b.innerHTML = `<span class="dot" style="background:${g.color}"></span>${esc(g.label)}`; b.onclick = () => { S.cats.has(g.k) ? S.cats.delete(g.k) : S.cats.add(g.k); filtersChanged() }; cats.appendChild(b) }
  const nd = $('needs'); for (const g of NEEDS) { const b = document.createElement('button'); b.className = 'chip'; b.setAttribute('aria-pressed', S.needs.has(g.k)); b.textContent = g.label; b.onclick = () => { S.needs.has(g.k) ? S.needs.delete(g.k) : S.needs.add(g.k); filtersChanged() }; nd.appendChild(b) }
  $('count').textContent = S.T.filter(matches).length.toLocaleString('en-GB');
  const nv = $('navs'); for (const a of ['google', 'waze', 'apple'].filter(a => a !== 'apple' || APPLE)) { const b = document.createElement('button'); b.className = 'chip'; b.setAttribute('aria-pressed', S.nav === a); b.textContent = NAVS[a] + (a === 'waze' ? ' (driving)' : ''); b.onclick = () => { S.nav = a; store.set('ps-nav', a); openFilters() }; nv.appendChild(b) }
  $('aboutBtn').onclick = openAbout;
  $('evBtn').onclick = () => { setEV(!S.ev); toast(S.ev ? 'EV mode on: charging hubs on the map, ⚡ Charge button, hub alerts in Drive mode' : 'EV mode off'); openFilters() };
  $('voiceBtn').onclick = () => { S.voice = !S.voice; store.set('ps-voice', S.voice); unlockAudio(); if (S.voice) say('Voice alerts on.'); openFilters() };
  $('unitsBtn').onclick = () => { S.imp = !S.imp; store.set('ps-units', S.imp ? 'imp' : 'metric'); S.stripT = 0; toast(S.imp ? 'Distances in miles and feet' : 'Distances in kilometres and metres'); openFilters() };
  $('awakeBtn').onclick = () => { S.awake = !S.awake; store.set('ps-awake', S.awake); if (S.awake) keepAwake(); else letSleep(); openFilters() };
  $('testVoice').onclick = () => { unlockAudio(); chime(); say('This is Pit Stop. Free toilet with a car park, three hundred metres ahead on your left.', true) };
  S.routes.forEach((r, i) => { const o = document.createElement('option'); o.value = i; o.textContent = r.n; $('route').appendChild(o) });
  $('demoBtn').onclick = () => S.demo ? stopDemo() : startDemo(+$('route').value);
  wireClose();
}
function filtersChanged() { store.set('ps-filters', { c: [...S.cats], n: [...S.needs] }); refreshStops(); openFilters() }
$('aFilt').onclick = () => S.panel === 'filt' ? (body.innerHTML = '', setPanel(null)) : openFilters();

// ---------- driver reports: queued on the phone, sent to the Pit Stop Google Form (see config.js)
const checked = store.get('ps-checked', {});
let dev = store.get('ps-dev', null); if (!dev) { dev = Math.random().toString(36).slice(2, 10); store.set('ps-dev', dev) }
const APP_VERSION = '1.7';
function formCfg() { const f = window.PITSTOP_CONFIG && window.PITSTOP_CONFIG.reportForm; return f && f.action && f.field ? f : null }
function sendReport(o) { const box = store.get('ps-outbox', []); box.push({ ...o, dev, v: APP_VERSION, ts: new Date().toISOString() }); store.set('ps-outbox', box); flushOutbox() }
let flushing = false;
async function flushOutbox() {
  const F = formCfg(); if (!F || flushing || !navigator.onLine) return; flushing = true;
  const box = store.get('ps-outbox', []), left = [];
  for (const r of box) { try { await fetch(F.action, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ [F.field]: JSON.stringify(r) }) }) } catch (e) { left.push(r) } }
  store.set('ps-outbox', left.concat(store.get('ps-outbox', []).slice(box.length))); flushing = false;
}
window.addEventListener('online', flushOutbox);
const ANS = { yes: 'toilet works', no: 'no toilet', unsure: 'not sure' };
function checkButtons(t) {
  const mine = checked[t.sid];
  if (mine) return `<p class="fine">✓ You said: <b>${ANS[mine.toilet]}</b>. Thank you!</p>`;
  return `<div class="cb"><button class="btn yes" data-ck="yes">✓ Toilet works</button><button class="btn no" data-ck="no">✗ No toilet</button><button class="btn" data-ck="unsure">? Not sure</button></div>`;
}
function sendCheck(t, toilet, extras, via) {
  sendReport({ type: 'check', sid: t.sid, name: t.n, cat: t.c, la: t.la, lo: t.lo, toilet, extras: extras || [], via: via || '' }); count('check');
  checked[t.sid] = { toilet, at: Date.now() }; store.set('ps-checked', checked);
  if (toilet === 'no') { fb[t.sid] = { ...(fb[t.sid] || {}), nt: 1 }; store.set('ps-feedback', fb) }
  if (toilet === 'yes') { fb[t.sid] = { ...(fb[t.sid] || {}), up: ((fb[t.sid] || {}).up || 0) + 1 }; store.set('ps-feedback', fb) }
  refreshStops(); toast(toilet === 'no' ? 'Thanks. Removed from your map and sent for checking' : 'Thanks, report sent');
}
function wireCheck(el, t, after) {
  const send = (toilet, extras) => { sendCheck(t, toilet, extras); after() };
  el.querySelectorAll('[data-ck]').forEach(b => b.onclick = () => {
    const v = b.dataset.ck; if (v !== 'yes') return send(v, []);
    const box = b.closest('.cb'); const ex = new Set();
    box.outerHTML = `<div class="cb2"><span class="fine">Anything else? (optional)</span><div class="chips">${['Free', 'Easy parking', 'Open late', 'Clean'].map(x => `<button class="chip" data-ex="${x}" aria-pressed="false">${x}</button>`).join('')}</div><button class="btn primary" data-send>Send</button></div>`;
    const c2 = el.querySelector('.cb2');
    c2.querySelectorAll('[data-ex]').forEach(x => x.onclick = () => { const k = x.dataset.ex; ex.has(k) ? ex.delete(k) : ex.add(k); x.setAttribute('aria-pressed', ex.has(k)) });
    c2.querySelector('[data-send]').onclick = () => send('yes', [...ex]);
  });
}
function outboxNote() { const n = store.get('ps-outbox', []).length; return n && !formCfg() ? `<p class="fine">${n} report${n > 1 ? 's' : ''} saved on this phone. They'll be sent automatically once reporting is switched on.</p>` : '' }
function openCheck(welcome) {
  S.welcomeOpen = !!welcome; setPanel('check'); const c = here();
  const cand = S.T.filter(t => !(t.rep && t.rep.toilet != null) && !checked[t.sid] && S.cats.has(CAT[t.c].group))
    .map(t => ({ t, d: km(c, [t.lo, t.la]) })).filter(o => o.d < 5).sort((a, b) => a.d - b.d).slice(0, 5);
  const n = Object.keys(checked).length;
  body.innerHTML = head('Check stops near you') + (welcome ? `<div class="welcome"><b>Welcome to Pit Stop 👋</b><p>A free app to find toilets you can actually use, whether you're driving or on foot. Tap 🚗 Drive or 🚶 Walk at the top. It's an early version, so some places are wrong. You can help fix it: for each place below that you know, tap whether there's a toilet people can use.</p></div>` : '') +
    `<p class="fine">${S.pos ? 'Places near you that no driver has checked yet.' : 'Turn on location to see places near you. Showing places near the map centre.'} Only answer for places you know.</p>
    <div class="list" id="ckList"></div>
    ${n ? `<p class="fine"><b>You've checked ${n} stop${n > 1 ? 's' : ''}. Thank you!</b></p>` : ''}
    <div class="row"><button class="btn" id="addPlace">+ Add a place I know</button><button class="btn" id="sendIdea">💬 Send feedback</button></div>` + outboxNote();
  const L = $('ckList');
  if (!cand.length) L.innerHTML = '<p class="fine">Every place within 5 km has been checked. Brilliant! Try somewhere else on the map.</p>';
  for (const o of cand) {
    const t = o.t, cc = CAT[t.c], card = document.createElement('div'); card.className = 'ckcard';
    card.innerHTML = `<button class="cktitle"><span class="dot" style="background:${GCOL[cc.group]}"></span><span style="min-width:0"><span class="t">${esc(t.n)}</span><span class="m">${esc(cc.label)} · ${distTxt(o.d)}</span></span></button>${checkButtons(t)}`;
    card.querySelector('.cktitle').onclick = () => openStop(t, true);
    wireCheck(card, t, () => openCheck(false)); L.appendChild(card);
  }
  $('addPlace').onclick = openAdd; $('sendIdea').onclick = openIdea; wireClose();
}
function openWelcome() {
  setPanel('welcome');
  body.innerHTML = head('Welcome') + `<div class="welcome"><b>Welcome to Pit Stop 👋</b><p>Toilets you can actually use near you, whether you're driving or on foot. The coloured dots on the map are places with toilets: tap one for details.</p></div>
    <div class="row wbtns"><button class="btn primary" id="wMap">🗺️ Show me the map</button><button class="btn" id="wCheck">✅ Help check places near me</button></div>
    <button class="btn" id="wEV">⚡ I drive an electric car: show charging hubs</button>
    <p class="fine">Early version: some places are wrong. Checking the ones you know takes 30 seconds and helps everyone.</p>`;
  $('wMap').onclick = () => { body.innerHTML = ''; setPanel(null); S.follow = true; if (S.pos) map.easeTo({ center: S.pos, zoom: S.walk ? 16 : 14 }) };
  $('wCheck').onclick = () => openCheck(false);
  $('wEV').onclick = () => { setEV(true); count('charge'); openCharge() };
  wireClose();
}
function openAdd() {
  setPanel('check');
  body.innerHTML = head('Add a place') + `<p class="fine">${S.pos ? 'Uses your current location. Add it while you are at the place.' : 'No GPS: move the map so its centre is on the place.'}</p>
    <label class="lbl" for="apName">Name</label><input id="apName" class="inp" maxlength="80" placeholder="e.g. Costa, Bath Road">
    <label class="lbl" for="apKind">Type</label><select id="apKind" class="inp"><option>Café / restaurant</option><option>Supermarket</option><option>Fuel station</option><option>EV charging hub</option><option>Public toilet</option><option>Driver waiting area</option><option>Other</option></select>
    <label class="lbl" for="apNote">Anything drivers should know?</label><textarea id="apNote" class="inp" rows="3" maxlength="400" placeholder="e.g. Free, ask at the counter. Parking round the back."></textarea>
    <div class="row"><button class="btn primary" id="apSend">Send</button><button class="btn" id="apBack">Back</button></div>`;
  $('apBack').onclick = () => openCheck(false);
  $('apSend').onclick = () => { const name = $('apName').value.trim(); if (!name) { $('apName').focus(); toast('Please add a name'); return }
    const c = here(); sendReport({ type: 'add', name, kind: $('apKind').value, note: $('apNote').value.trim(), la: +c[1].toFixed(5), lo: +c[0].toFixed(5), gps: !!S.pos }); toast('Thanks! We will add it after a check'); openCheck(false) };
  wireClose();
}
function openIdea() {
  setPanel('check');
  body.innerHTML = head('Send feedback') + `<label class="lbl" for="idText">What's wrong, or what would make Pit Stop better?</label><textarea id="idText" class="inp" rows="5" maxlength="1000"></textarea>
    <div class="row"><button class="btn primary" id="idSend">Send</button><button class="btn" id="idBack">Back</button></div><p class="fine">Anonymous. Don't include your phone number or name unless you want a reply.</p>`;
  $('idBack').onclick = () => openCheck(false);
  $('idSend').onclick = () => { const text = $('idText').value.trim(); if (!text) return; sendReport({ type: 'feedback', text }); toast('Thanks for the feedback'); openCheck(false) };
  wireClose();
}
$('aCheck').onclick = () => S.panel === 'check' ? (body.innerHTML = '', setPanel(null)) : openCheck(false);

// ---------- after a visit: one tap to say whether the toilet worked (asked when stopped or walking, never mid-drive)
function rememberVisit(t) { if (!checked[t.sid]) store.set('ps-visit', { sid: t.sid, at: Date.now() }) }
function visitStop(v) { return v && S.T.find(x => x.sid === v.sid) }
function visitWatch(c) {
  const v = store.get('ps-visit', null); if (!v || S.demo) return;
  const t = visitStop(v);
  if (!t || checked[t.sid] || Date.now() - v.at > 4 * 3600e3) { store.set('ps-visit', null); return }
  const d = km(c, [t.lo, t.la]);
  if (!v.arr) { if (d < 0.12) { v.arr = Date.now(); store.set('ps-visit', v) } return }
  if (d > 0.2 && Date.now() - v.arr > 60000 && S.speed < 2.5 && !S.alert && $('visit').hidden) askVisit(t);
}
function askVisit(t) {
  $('vName').textContent = t.n; $('visit').hidden = false;
  const done = () => { $('visit').hidden = true; store.set('ps-visit', null) };
  $('vYes').onclick = () => { sendCheck(t, 'yes', [], 'visit'); done() };
  $('vNo').onclick = () => { sendCheck(t, 'no', [], 'visit'); done() };
  $('vSkip').onclick = done;
}

// ---------- share a stop (opens straight on that stop for whoever taps the link)
async function shareStop(t) {
  const url = location.origin + location.pathname + '?stop=' + encodeURIComponent(t.sid);
  const c = CAT[t.c], text = `🚻 ${t.n}: ${c.label}${t.ev ? '' : ', ' + c.park.toLowerCase()}. Found with Pit Stop, toilets you can actually use:`;
  count('share');
  try { if (navigator.share) { await navigator.share({ title: 'Pit Stop: ' + t.n, text, url }); return } } catch (e) { if (e && e.name === 'AbortError') return }
  try { await navigator.clipboard.writeText(text + ' ' + url); toast('Link copied. Paste it into WhatsApp') } catch (e) { prompt('Copy this link:', url) }
}
// ---------- About & privacy
function openAbout() {
  setPanel('about');
  body.innerHTML = head('About &amp; privacy') + `<div class="card about">
    <p><b>Pit Stop</b> finds toilets you can actually use: supermarkets, motorway services, airports, EV charging hubs, public toilets and more. It's free, with no sign-up. <i>A Felixbookzone Innovations project.</i></p>
    <p class="fine"><b>Please check before you rely on it.</b> Places, opening hours and facilities change, and some listings are out of date. Look for signs, park legally and follow the Highway Code. Never use your phone while driving: use voice alerts and a phone mount.</p>
    <h4>What stays on your phone</h4><p class="fine">Your location, filters, saved stops and settings. Your location is never sent anywhere.</p>
    <h4>What is sent</h4><p class="fine">If you turn on 🎤 voice control, your browser's speech service may send what it hears to the browser's maker. Otherwise: Only what you choose to send (toilet checks, new places, feedback), and, if switched on below, one anonymous check-in a day: a random code for this phone, the date, Drive or Walk mode, whether the app is installed, how many times features were used, and a rough area (about 7 miles across). No names, numbers, emails or exact locations.</p>
    <div class="row"><button class="btn" id="usageBtn" aria-pressed="${S.share}">${S.share ? '✓ Anonymous usage counts on' : 'Anonymous usage counts off'}</button></div>
    <h4>Data sources</h4><p class="fine">Map © OpenFreeMap and OpenStreetMap contributors. Places from OpenStreetMap (ODbL), retailers' station lists, Open Charge Map (EV hubs), Ordnance Survey (Crown copyright), the Toilets4London project and drivers' reports.</p>
    <p class="fine">Version ${APP_VERSION}</p></div>`;
  $('usageBtn').onclick = () => { S.share = !S.share; store.set('ps-usage', S.share); openAbout() };
  wireClose();
}
// ---------- one anonymous check-in a day (counts features used since the last one)
function dailyCheckin() {
  if (!S.share) return; const day = new Date().toISOString().slice(0, 10);
  if (store.get('ps-ping', '') === day) return;
  const go = () => {
    if (store.get('ps-ping', '') === day) return;
    const area = S.pos ? [+S.pos[1].toFixed(1), +S.pos[0].toFixed(1)] : null;
    const plat = /android/i.test(navigator.userAgent) ? 'android' : /iphone|ipad|ipod/i.test(navigator.userAgent) ? 'ios' : 'desktop';
    const m = location.search.match(/[?&]from=([\w-]+)/);
    sendReport({ type: 'usage', day, area, plat, inst: standalone ? 1 : 0, mode: S.walk ? 'walk' : 'drive', units: S.imp ? 'mi' : 'km', ev: S.cats.has('ev') ? 1 : 0, ref: m ? m[1] : '', first: store.get('ps-first', day), cnt: store.get('ps-cnt', {}) });
    store.set('ps-cnt', {}); store.set('ps-ping', day);
  };
  if (!store.get('ps-first', '')) store.set('ps-first', day);
  if (S.pos) go(); else setTimeout(go, 20000);
}
// ---------- home-screen shortcuts and shared links: ?go=now | drive | airports, ?stop=<id>
function handleLaunch() {
  const q = new URLSearchParams(location.search), stop = q.get('stop'), go = q.get('go');
  if (stop) { const t = S.T.find(x => x.sid === stop); if (t) { count('opened-share'); setTimeout(() => openStop(t, true), 600); return true } }
  if (go === 'now') { setTimeout(() => { count('now'); openNow() }, 600); return true }
  if (go === 'charge') { setTimeout(() => { if (!S.ev) setEV(true); count('charge'); openCharge() }, 600); return true }
  if (go === 'airports') { setTimeout(() => { count('apt'); openAirports() }, 600); return true }
  if (go === 'drive') { setTimeout(() => { if (S.walk) setMode(false); if (!S.drive) $('aDrive').click(); toast('Drive mode on. Tap the screen once to turn the voice on') }, 600); return true }
  return false;
}
document.addEventListener('pointerdown', () => unlockAudio(), { once: true, passive: true });

// ---------- voice control: "Pit Stop, nearest toilet" (or charger, McDonald's, fuel, supermarket), then "take me there"
// While it is listening all the time it answers only after "pit stop"; "take me there", "next one" and "stop" follow an answer.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let ear = null, hearing = false, found = [], foundAt = 0;
const WANTS = [
  [/mc ?donald|drive ?thr/, "McDonald's", t => CAT[t.c].group === 'mcd' || (t.ev && t.ev.mcd)],
  [/charg|electric/, 'charging hub', t => t.ev && evOk(t)],
  [/petrol|fuel|diesel|garage/, 'fuel station', t => t.c === 'fuel'],
  [/supermarket|shop|tesco|asda|sainsbury|morrison/, 'supermarket', t => t.c === 'supermarket'],
  [/services/, 'services', t => t.c === 'services'],
  [/toilet|loo|bathroom|washroom|restroom|\bstop\b|\bwc\b/, 'toilet', t => !t.ev && !tuOf(t) && (S.walk || CAT[t.c].ps >= 3 || t.c === 'public')]
];
function tellFound() {
  const o = found[0]; if (!o) { say("That's all I can find nearby.", true); return }
  const t = o.t; openStop(t, true);
  const r = S.heading != null && S.speed > 2 ? rel(t) : null;
  const where = !r ? '' : r.a < -0.05 ? ', behind you' : Math.abs(r.s) < 0.1 ? ', ahead' : r.s > 0 ? ', to your right' : ', to your left';
  const st = openState(t);
  say(`${t.n}, ${distSpoken(o.d)} away${where}. ${t.ev ? chargers(t) + `, up to ${t.ev.kw} kilowatts. ` + (needsApp(t) ? 'It is a Tesla site, so you need the Tesla app. ' : '') : ''}${st && st.open ? 'Open now. ' : st ? '' : t.ev ? '' : 'I don\'t know its hours. '}Say take me there, or next one.`, true);
}
function heard(raw) {
  let q = ' ' + raw.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const woke = / (pit ?stop|pitstop|pit stops) /.test(q); q = q.replace(/ (pit ?stop|pit stops) /, ' ');
  const following = found.length && Date.now() - foundAt < 60000;
  if (following && /take me|navigate|let'?s go|directions/.test(q)) { const t = found[0].t; count('nav'); rememberVisit(t); say('Opening directions.', true); setTimeout(() => { location.href = navUrl(t) }, 900); return true }
  if (following && /next|another|different/.test(q)) { found.shift(); foundAt = Date.now(); tellFound(); return true }
  if (!woke) return false;
  if (/ (quiet|mute|cancel|never mind) /.test(q)) { found = []; try { speechSynthesis.cancel() } catch (e) {} return true }
  const w = WANTS.find(x => x[0].test(q)); if (!w) { say('Try: Pit Stop, nearest toilet. Or charger, McDonald\'s, or fuel.', true); return true }
  if (!S.pos) { say('Still finding where you are.', true); return true }
  const list = r => S.T.filter(t => w[2](t) && !isClosed(t) && !(t.rep && t.rep.toilet === false) && !(fb[t.sid] && fb[t.sid].nt)).map(t => ({ t, d: km(S.pos, [t.lo, t.la]) })).filter(o => o.d < r)
    .sort((a, b) => needsApp(a.t) - needsApp(b.t) || a.d - b.d).slice(0, 5);
  found = list(8); if (!found.length) found = list(60); foundAt = Date.now(); count('voice');
  if (!found.length) { say(`I can't find a ${w[1]} near you.`, true); return true }
  tellFound(); foundAt = Date.now(); return true;
}
function listen() {
  if (!hearing || ear || document.visibilityState !== 'visible') return;
  if ('speechSynthesis' in window && (speechSynthesis.speaking || speechSynthesis.pending) && Date.now() - (audio.saidAt || 0) < 20000) { setTimeout(listen, 400); return } // it must not hear itself
  const r = ear = new SR(); r.lang = 'en-GB'; r.continuous = false; r.interimResults = false; r.maxAlternatives = 3;
  r.onresult = e => { for (const x of e.results[e.results.length - 1]) if (heard(x.transcript)) break };
  r.onerror = e => { if (/not-allowed|audio-capture/.test(e.error)) { setHear(false); toast('Voice control needs the microphone: allow it for this page, then try again') } };
  r.onend = () => { ear = null; setTimeout(listen, 500) };
  try { r.start() } catch (e) { ear = null }
}
function setHear(on) { hearing = on; const b = $('hear'); b.setAttribute('aria-pressed', on); b.style.background = on ? '#00703c' : ''; b.title = on ? 'Voice control on' : 'Voice control off'; if (on) listen(); else if (ear) { try { ear.abort() } catch (e) {} } }
if (SR) { $('hear').hidden = false; $('hear').onclick = () => { unlockAudio(); setHear(!hearing); toast(hearing ? 'Listening. Say "Pit Stop, nearest toilet", or charger, McDonald\'s, fuel' : 'Voice control off') }; document.addEventListener('visibilitychange', listen) }

// ---------- driving / walking switch
function applyMode(announce) {
  document.body.classList.toggle('walking', S.walk);
  if (!$('mDrive')) return; $('mDrive').setAttribute('aria-pressed', !S.walk); $('mWalk').setAttribute('aria-pressed', S.walk);
  if (S.walk && S.drive) $('aDrive').click();
  if (announce) { toast(S.walk ? 'Walking mode: nearest toilets on foot, walking times and directions' : 'Driving mode: stops with easy parking, drive times and alerts'); if (S.panel === 'now') openNow(); else if (S.panel === 'stop' && S.sel) openStop(S.sel, false); else if (S.panel === 'apt') { body.innerHTML = ''; setPanel(null) } }
  layoutFab();
}
function setMode(walk) { if (S.walk === walk) return; S.walk = walk; if (walk) count('walk'); store.set('ps-mode', walk ? 'walk' : 'drive'); applyMode(true) }
if ($('mDrive')) { $('mDrive').onclick = () => setMode(false); $('mWalk').onclick = () => setMode(true) }
applyMode(false);

// ---------- drive mode toggle
$('aDrive').onclick = () => {
  S.drive = !S.drive; $('aDrive').setAttribute('aria-pressed', S.drive);
  if (S.drive) {
    unlockAudio(); keepAwake(); S.follow = true; S.lastAlert = 0; if (!S.demo) count('drive'); hideSuggest();
    say("Drive mode on. I'll tell you when a good stop is coming up.");
    toast(S.pos ? 'Drive mode on: alerts for good stops ahead' : 'Drive mode on. Waiting for GPS…');
    if (S.pos) map.easeTo({ center: S.pos, zoom: 15 });
  } else { dismissAlert(); $('strip').hidden = true; map.easeTo({ bearing: 0 }); toast('Drive mode off') }
};

// ---------- test drive along a real London route (simulated GPS)
function startDemo(i) {
  const R = S.routes[i]; if (!R) return; unlockAudio(); stopDemo(true);
  const L = [0]; for (let k = 1; k < R.p.length; k++) L.push(L[k - 1] + km(R.p[k - 1], R.p[k]));
  let d = 0; const v = 48 / 3.6, speedUp = 6; // 30 mph, shown 6x faster
  S.demo = { R, L, timer: null }; S.follow = true; S.alerted.clear();
  count('demo'); if (!S.drive) $('aDrive').click();
  S.demo.timer = setInterval(() => {
    d += v * speedUp * 0.25 / 1000; const end = L[L.length - 1];
    if (d >= end) { stopDemo(); toast('Test drive finished'); return }
    let k = 1; while (k < L.length - 1 && L[k] < d) k++;
    const f = (d - L[k - 1]) / (L[k] - L[k - 1]), a = R.p[k - 1], b = R.p[k];
    onPosition([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], bearing(a, b), v, 10);
  }, 250);
  body.innerHTML = ''; setPanel(null); toast('Test drive: ' + R.n);
}
function stopDemo(silent) { if (S.demo) { clearInterval(S.demo.timer); S.demo = null; if (!silent) gpsStatus(S.pos ? 'GPS on' : 'Finding you…', S.pos ? 'ok' : '') } }

// ---------- misc UI
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.tm); toast.tm = setTimeout(() => el.hidden = true, 3200) }
function layoutFab() { requestAnimationFrame(() => { const h = window.innerWidth >= 820 ? 0 : $('sheet').offsetHeight; document.documentElement.style.setProperty('--sheet-h', h + 'px') }) }
window.addEventListener('resize', layoutFab); new ResizeObserver(layoutFab).observe($('sheet'));

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; $('installBtn').hidden = false });
$('installBtn').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {}); deferredInstall = null; $('installBtn').hidden = true };
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (isIOS && !standalone && !store.get('ps-ios-hint', false)) { setTimeout(() => { toast('Tip: tap Share, then "Add to Home Screen" to install Pit Stop'); store.set('ps-ios-hint', true) }, 4000) }

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- boot
startGPS();
if (S.ev) { document.body.classList.add('ev'); $('aCharge').hidden = false }
S.voice = store.get('ps-voice', true);
Promise.all([fetch('data/stops.json').then(r => r.json()), fetch('data/demo-routes.json').then(r => r.json()).catch(() => []), fetch('data/reports.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => []), fetch('data/ev.json').then(r => r.json()).catch(() => [])]).then(([t, routes, reports, ev]) => {
  for (const h of ev) t.push({ c: 'ev', n: h.op && !h.n.toLowerCase().includes(h.op.toLowerCase().split(' ')[0]) ? h.op + ', ' + h.n : h.n, a: h.a, la: h.la, lo: h.lo, ev: h, s: 'Open Charge Map, updated ' + h.upd });
  const unent = s => String(s || '').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  S.T = t.map((x, i) => (x.n = unent(x.n), x.a = unent(x.a), x.hs = x.h && window.PSHours ? PSHours.parse(x.h) : null, x.id = i, x.sid = x.c + ':' + x.la.toFixed(4) + ',' + x.lo.toFixed(4), x)); S.byId = new Map(S.T.map(x => [x.id, x])); S.routes = routes;
  for (const r of reports) { const hit = S.T.filter(x => x.n === r.name && (!r.near || km([x.lo, x.la], [r.near[1], r.near[0]]) < 0.3)); hit.forEach(x => x.rep = r) }
  refreshStops(); layoutFab(); flushOutbox(); count('open'); dailyCheckin();
  const launched = handleLaunch();
  const pv = store.get('ps-visit', null), pt = visitStop(pv); if (pt && pv.arr && !checked[pt.sid] && Date.now() - pv.arr > 120000) setTimeout(() => askVisit(pt), 2500);
  if (!launched && /[?&]from=/.test(location.search) && !store.get('ps-welcomed', false)) { store.set('ps-welcomed', true); setTimeout(openWelcome, 900) }
}).catch(() => toast('Could not load the stops. Check your connection and reopen the app.'));
window.PitStop = S; // handy for debugging
})();
