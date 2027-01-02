// Logique partagée (navigateur et tests) : calendrier, positions estimées, passages, communes.
// Aucune dépendance au DOM. Les données viennent de data/network.json, data/communes.geojson et data/rt.json.

export const TZ = 'Europe/Paris';
export const RT_MAX_AGE = 12 * 60 * 1000;  // une position GPS vieille de plus de 12 min n'est plus utilisée (deux cycles de mise à jour)
const pad = n => String(n).padStart(2, '0');

// ---------- Temps (Europe/Paris, heure d'été comprise) ----------
export function partsParis(ms) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
}
function parisOffsetMs(ms) {
  const p = partsParis(ms);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}
const midCache = new Map();
export function midnightEpoch(ymd) {
  if (midCache.has(ymd)) return midCache.get(ymd);
  const y = +ymd.slice(0, 4), m = +ymd.slice(4, 6) - 1, d = +ymd.slice(6, 8);
  const guess = Date.UTC(y, m, d);
  let t = guess - parisOffsetMs(guess);
  t = guess - parisOffsetMs(t);
  midCache.set(ymd, t);
  return t;
}
export function ymdOf(ms) { const p = partsParis(ms); return `${p.y}${pad(p.mo)}${pad(p.d)}`; }
export function ymdAdd(ymd, k) {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + k));
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}
export function dow(ymd) { const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))); return (d.getUTCDay() + 6) % 7; }
export function hhmm(ms) { const p = partsParis(ms); return `${pad(p.h)}:${pad(p.mi)}`; }

// ---------- Modèle ----------
export function createModel(network, communesGeo) {
  const m = {
    sources: network.sources, routes: [], stops: [], shapes: network.shapes, services: [], trips: [],
    routeTrips: [], stopTrips: [], communeStops: [], communeGeo: [], communes: [],
    routeIdx: new Map(), stopIdx: new Map(), tripIdx: new Map(),
    rt: { trips: new Map(), vehicles: new Map(), alerts: [], updated: 0 },
    activeCache: new Map(), tripsCache: new Map()
  };
  network.routes.forEach(([src, id, short, long, color, text, type], i) => {
    const key = `${src}|${id}`;
    m.routes.push({ i, src, id, key, short, long, color, text, type, net: network.sources[src]?.name || '' });
    m.routeIdx.set(key, i);
    m.routeTrips.push([]);
  });
  network.stops.forEach(([src, id, name, lat, lon, c], i) => {
    m.stops.push({ i, key: `${src}|${id}`, name, lat, lon, c });
    m.stopTrips.push([]);
  });
  network.services.forEach(([src, id, days, start, end, add, remove], i) => {
    m.services.push({ i, key: `${src}|${id}`, days, start, end, add: new Set(add), remove: new Set(remove) });
  });
  network.trips.forEach(([src, id, r, sv, headsign, dir, sh, st, seq, arr, dep], i) => {
    const t = {
      i, src, id, key: `${src}|${id}`, r, sv, headsign, dir, shapeIdx: sh, st,
      seq: Int32Array.from(seq), arr: Int32Array.from(arr), dep: Int32Array.from(dep), geom: undefined
    };
    m.trips.push(t);
    m.tripIdx.set(t.key, i);
    m.routeTrips[r].push(t);
    st.forEach((si, k) => m.stopTrips[si].push({ trip: t, i: k }));
  });
  for (const f of communesGeo.features) {
    const geom = f.geometry;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const poly of polys) for (const [x, y] of poly[0]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    m.communeGeo.push({ polys, bbox: [minX, minY, maxX, maxY] });
    m.communes.push({ i: f.properties.i, code: f.properties.code, nom: f.properties.nom });
    m.communeStops.push([]);
  }
  m.stops.forEach(s => { if (s.c >= 0 && m.communeStops[s.c]) m.communeStops[s.c].push(s.i); });
  return m;
}

// Données temps réel : retards par course, positions GPS, alertes
export function applyRT(m, rt) {
  const trips = new Map();
  for (const [src, tripId, date, cancel, tripDelay, updates] of rt.trips || []) {
    const rec = { date: date || null, cancel: !!cancel, delay: tripDelay || 0, bySeq: new Map(), byStop: new Map() };
    for (const [seq, stopId, delay, time, dep, skip] of updates) {
      const u = { delay, time, dep: !!dep, skip: !!skip };
      if (seq != null) rec.bySeq.set(seq, u);
      if (stopId != null) rec.byStop.set(`${src}|${stopId}`, u);
    }
    trips.set(`${src}|${tripId}`, rec);
  }
  const vehicles = new Map();
  for (const [src, tripId, routeId, vid, lat, lon, bearing, ts] of rt.vehicles || []) {
    const key = tripId ? `${src}|${tripId}` : `${src}|veh:${vid}`;
    vehicles.set(key, { key, src, tripKey: tripId ? `${src}|${tripId}` : null, routeKey: routeId ? `${src}|${routeId}` : null, lat, lon, bearing, ts: ts * 1000 });
  }
  const alerts = (rt.alerts || []).map(([src, effect, header, desc, routes, stops, tripsA]) => ({
    src, effect, header, desc,
    routeKeys: new Set(routes.map(r => `${src}|${r}`)),
    stopKeys: new Set(stops.map(s => `${src}|${s}`)),
    tripKeys: new Set(tripsA.map(t => `${src}|${t}`))
  }));
  m.rt = { trips, vehicles, alerts, updated: rt.updated || 0 };
}

// ---------- Calendrier ----------
// Fusionne les suites d'arrêts de plusieurs courses en une seule liste ordonnée (tous les arrêts du sens)
function unionStops(trips) {
  const sorted = [...trips].sort((a, b) => b.st.length - a.st.length);
  const list = sorted.length ? [...sorted[0].st] : [];
  for (const t of sorted.slice(1)) {
    let last = -1;
    for (const si of t.st) {
      const idx = list.indexOf(si);
      if (idx >= 0) { last = idx; continue; }
      list.splice(last + 1, 0, si);
      last = last + 1;
    }
  }
  return list;
}
// Tableau d'horaires d'une ligne le jour S : un bloc par sens de circulation.
// Chaque bloc : liste d'arrêts ordonnée et courses qui roulent ce jour-là (heure à chaque arrêt, null si l'arrêt n'est pas desservi).
export function routeTimetable(m, ri, S) {
  const act = activeServices(m, S), byDir = new Map();
  for (const t of m.routeTrips[ri] || []) {
    const d = t.dir ?? 0;
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(t);
  }
  return [...byDir.entries()].sort((x, y) => x[0] - y[0]).map(([dir, trips]) => {
    const stops = unionStops(trips);
    const courses = trips.filter(t => act.has(t.sv)).sort((x, y) => x.dep[0] - y.dep[0]).map(t => {
      const at = new Map();
      t.st.forEach((si, j) => { if (!at.has(si)) at.set(si, t.dep[j]); });
      return { trip: t, times: stops.map(si => (at.has(si) ? at.get(si) : null)) };
    });
    const heads = new Map();
    trips.forEach(t => { if (t.headsign) heads.set(t.headsign, (heads.get(t.headsign) || 0) + 1); });
    const label = [...heads.entries()].sort((x, y) => y[1] - x[1])[0];
    // Ville de départ et d'arrivée du sens (première et dernière arrêts rattachés à une commune)
    const cityOf = si => (m.stops[si].c >= 0 && m.communes[m.stops[si].c] ? m.communes[m.stops[si].c].nom : '');
    const fromCity = stops.map(cityOf).find(Boolean) || '';
    const toCity = stops.map(cityOf).reverse().find(Boolean) || '';
    return { dir, label: label ? label[0] : '', fromCity, toCity, stops, courses };
  });
}
export function activeServices(m, S) {
  if (m.activeCache.has(S)) return m.activeCache.get(S);
  const set = new Set(), d = dow(S);
  for (const sv of m.services) {
    const base = sv.days[d] === 1 && S >= sv.start && S <= sv.end;
    if ((base || sv.add.has(S)) && !sv.remove.has(S)) set.add(sv.i);
  }
  m.activeCache.set(S, set);
  return set;
}
export function tripsOn(m, S) {
  if (m.tripsCache.has(S)) return m.tripsCache.get(S);
  const act = activeServices(m, S);
  const list = m.trips.filter(t => act.has(t.sv));
  m.tripsCache.set(S, list);
  return list;
}

// Retards par arrêt pour une course un jour donné (propagés vers l'aval).
export function rtFor(m, trip, S) {
  const n = trip.st.length, rec = m.rt.trips.get(trip.key);
  const d = new Float64Array(n);
  if (!rec || (rec.date && rec.date !== S)) return { cancel: false, d };
  if (rec.cancel) return { cancel: true, d };
  let cur = rec.delay || 0;
  for (let i = 0; i < n; i++) {
    const u = rec.bySeq.get(trip.seq[i]) || rec.byStop.get(m.stops[trip.st[i]].key);
    if (u && !u.skip) {
      let del = u.delay;
      if ((del === null || del === undefined) && u.time !== null && u.time !== undefined) {
        const sched = u.dep ? trip.dep[i] : trip.arr[i];
        del = u.time - (midnightEpoch(S) / 1000 + sched);
      }
      if (del !== null && del !== undefined) cur = del;
    }
    d[i] = cur;
  }
  return { cancel: false, d };
}

// ---------- Géométrie et positions estimées ----------
function dist(a, b) {
  const dy = (a[0] - b[0]) * 111320, dx = (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180);
  return Math.hypot(dx, dy);
}
export function geomOf(m, trip) {
  if (trip.geom !== undefined) return trip.geom;
  const pts = trip.shapeIdx >= 0 ? m.shapes[trip.shapeIdx] : null;
  if (!pts || pts.length < 2) { trip.geom = null; return null; }
  const mm = pts.length, cum = new Float64Array(mm);
  for (let j = 1; j < mm; j++) cum[j] = cum[j - 1] + dist(pts[j - 1], pts[j]);
  const idx = new Int32Array(trip.st.length);
  let prev = 0;
  for (let i = 0; i < trip.st.length; i++) {
    const s = m.stops[trip.st[i]];
    let best = Infinity, bj = prev;
    for (let j = prev; j < mm; j++) {
      const d = dist(pts[j], [s.lat, s.lon]);
      if (d < best) { best = d; bj = j; }
    }
    idx[i] = bj; prev = bj;
  }
  trip.geom = { pts, cum, idx };
  return trip.geom;
}
function pointAlong(g, i, f) {
  const a = g.cum[g.idx[i]], b = g.cum[g.idx[i + 1]];
  const d = a + (b - a) * f;
  let lo = 0, hi = g.cum.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (g.cum[mid] <= d) lo = mid; else hi = mid - 1; }
  const j = Math.min(lo, g.pts.length - 2);
  const seg = (g.cum[j + 1] - g.cum[j]) || 1;
  const t = Math.min(1, Math.max(0, (d - g.cum[j]) / seg));
  const p = g.pts[j], q = g.pts[j + 1];
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}
// Où en est la course à l'instant nowMs ? base = minuit du jour de service.
export function tripPosition(m, trip, base, nowMs, d) {
  const n = trip.st.length;
  const dep = i => base + (trip.dep[i] + d[i]) * 1000;
  const arr = i => base + (trip.arr[i] + d[i]) * 1000;
  if (nowMs < arr(0) || nowMs > arr(n - 1) + 60000) return null;
  let i = -1;
  for (let k = 0; k < n; k++) { if (dep(k) <= nowMs) i = k; else break; }
  if (i < 0) return { at: true, stopIdx: 0 };
  if (i >= n - 1) return { at: true, stopIdx: n - 1 };
  if (nowMs >= arr(i + 1)) return { at: true, stopIdx: i + 1 };
  // Progression entre deux arrêts : profil de vitesse (virages, ronds-points, accélération), à l'horaire exact
  const durS = (arr(i + 1) - dep(i)) / 1000, elS = (nowMs - dep(i)) / 1000;
  return { at: false, i, f: segmentFraction(m, trip, i, elS, durS) };
}

// ---------- Profil de vitesse entre deux arrêts ----------
// Le temps du tronçon est fixé par l'horaire : on cherche la vitesse de croisière qui le respecte.
// Les virages serrés et les ronds-points (courbure du tracé) imposent une vitesse maximale, et le bus
// accélère et freine avec des limites confortables. Le tracé GTFS ne donne pas le type de route : il
// se reflète dans l'horaire (une autoroute a un temps de trajet court au kilomètre).
const A_ACC = 1.0, A_DEC = 1.2, A_LAT = 1.6, V_CAP = 33, V_MIN = 0.5;   // m/s², m/s² (frein), m/s² (latérale), 33 m/s ≈ 120 km/h
function bearingDeg(p, q) {   // p, q = [lat, lon]
  const x = (q[1] - p[1]) * 111320 * Math.cos(p[0] * Math.PI / 180), y = (q[0] - p[0]) * 111320;
  return Math.atan2(x, y) * 180 / Math.PI;
}
// Tracé d'un tronçon rééchantillonné tous les `step` mètres (les tracés GTFS peuvent être espacés de loin)
function resampleSeg(pts, cum, a, b, step = 4) {
  const L = cum[b] - cum[a], n = Math.max(2, Math.ceil(L / step) + 1);
  const P = [], S = new Float64Array(n);
  let j = a;
  for (let k = 0; k < n; k++) {
    const sk = L * k / (n - 1), target = cum[a] + sk;
    while (j < b - 1 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1, t = Math.min(1, Math.max(0, (target - cum[j]) / seg));
    const p = pts[j], q = pts[j + 1];
    P.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    S[k] = sk;
  }
  return { P, S };
}
// Vitesse maximale imposée par la courbure, point par point (fenêtre de lissage de 20 m)
function curveLimits(P, S) {
  const n = P.length, lim = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let lo = k, hi = k;
    while (lo > 0 && S[k] - S[lo] < 20) lo--;
    while (hi < n - 1 && S[hi] - S[k] < 20) hi++;
    const span = S[hi] - S[lo];
    if (span < 1) { lim[k] = V_CAP; continue; }
    const dh = Math.abs(((bearingDeg(P[k], P[hi]) - bearingDeg(P[lo], P[k]) + 540) % 360) - 180) * Math.PI / 180;
    const kappa = dh / Math.max(1, span / 2);
    lim[k] = Math.min(V_CAP, Math.sqrt(A_LAT / Math.max(kappa, 1e-4)));
  }
  return lim;
}
// Vitesses et temps cumulés pour une vitesse de croisière V
function simulateSegment(s, lim, V) {
  const n = s.length, vf = new Float64Array(n), vb = new Float64Array(n), v = new Float64Array(n);
  vf[0] = 0;
  for (let k = 1; k < n; k++) vf[k] = Math.min(V, lim[k], Math.sqrt(vf[k - 1] ** 2 + 2 * A_ACC * (s[k] - s[k - 1])));
  vb[n - 1] = 0;
  for (let k = n - 2; k >= 0; k--) vb[k] = Math.min(V, lim[k], Math.sqrt(vb[k + 1] ** 2 + 2 * A_DEC * (s[k + 1] - s[k])));
  for (let k = 0; k < n; k++) v[k] = Math.min(vf[k], vb[k]);
  const tc = new Float64Array(n);
  for (let k = 1; k < n; k++) tc[k] = tc[k - 1] + (s[k] - s[k - 1]) / Math.max(0.3, (v[k - 1] + v[k]) / 2);
  return tc;
}
// Fraction du tronçon parcourue après elapsedS secondes, pour une durée durS imposée par l'horaire
export function segmentFraction(m, trip, i, elapsedS, durS) {
  const g = geomOf(m, trip), a = g ? g.idx[i] : 0, b = g ? g.idx[i + 1] : 0;
  const L = g && b > a ? g.cum[b] - g.cum[a] : 0;
  const smooth = () => { const t = Math.min(1, Math.max(0, elapsedS / Math.max(1, durS))); return t * t * (3 - 2 * t); };
  if (!g || b <= a || L < 5 || !(durS > 0)) return smooth();
  if (!trip.prof) trip.prof = new Map();
  let c = trip.prof.get(i);
  if (!c || Math.abs(c.T - durS) > 0.05) {
    const { P, S: s } = resampleSeg(g.pts, g.cum, a, b);
    const lim = curveLimits(P, s);
    // Vitesse de croisière telle que le tronçon dure exactement durS (bissection ; V plus haut = plus rapide)
    let lo = V_MIN, hi = V_CAP;
    const T = tc => tc[tc.length - 1];
    let tc;
    if (T(simulateSegment(s, lim, hi)) >= durS) { tc = simulateSegment(s, lim, hi); }
    else if (T(simulateSegment(s, lim, lo)) <= durS) { tc = simulateSegment(s, lim, lo); }
    else {
      for (let it = 0; it < 30; it++) {
        const mid = (lo + hi) / 2;
        if (T(simulateSegment(s, lim, mid)) > durS) lo = mid; else hi = mid;
      }
      tc = simulateSegment(s, lim, (lo + hi) / 2);
    }
    c = { T: durS, s, tc, L: s[s.length - 1] };
    trip.prof.set(i, c);
  }
  // Position : interpolation dans le profil (temps → distance parcourue)
  const { s, tc } = c, n = tc.length;
  if (elapsedS <= 0) return 0;
  if (elapsedS >= tc[n - 1]) return 1;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tc[mid] <= elapsedS) lo = mid; else hi = mid; }
  const dt = tc[hi] - tc[lo] || 1;
  const dist = s[lo] + (s[hi] - s[lo]) * ((elapsedS - tc[lo]) / dt);
  return Math.min(1, Math.max(0, dist / c.L));
}
function vehiclePoint(m, trip, pos) {
  if (pos.at) { const s = m.stops[trip.st[pos.stopIdx]]; return [s.lat, s.lon]; }
  const g = geomOf(m, trip);
  if (g) return pointAlong(g, pos.i, pos.f);
  const a = m.stops[trip.st[pos.i]], b = m.stops[trip.st[pos.i + 1]];
  return [a.lat + (b.lat - a.lat) * pos.f, a.lon + (b.lon - a.lon) * pos.f];
}

// Position estimée d'un véhicule à nowMs, sur le tracé de la route (null hors service)
// Écart entre une position GPS et la position sur le tracé de sa course à l'instant de la mesure.
// Le bus reste sur la route : l'écart est limité à 20 m (erreur GPS). Au-delà, le GPS est sans doute sur une
// route voisine ou une autre course : on garde la position sur le tracé, sans décalage.
export const MAX_GPS_OFFSET_M = 20;
export function gpsOffset(m, v) {
  if (!v.trip || !v.d || v.base == null || v.ts == null || v.lat == null) return null;
  const sp = vehicleLatLon(m, v, v.ts);
  if (!sp) return null;
  const mLat = 111320, mLon = 111320 * Math.cos(sp[0] * Math.PI / 180);
  const off = [(v.lat - sp[0]) * mLat, (v.lon - sp[1]) * mLon];          // en mètres (nord, est)
  const dist = Math.hypot(off[0], off[1]);
  const k = dist > MAX_GPS_OFFSET_M ? 0 : 1;
  return [k * off[0] / mLat, k * off[1] / mLon];                         // en degrés (lat, lon)
}
export function vehicleLatLon(m, v, nowMs) {
  if (!v.trip) return null;
  const pos = tripPosition(m, v.trip, v.base, nowMs, v.d);
  return pos ? vehiclePoint(m, v.trip, pos) : null;
}

// Tous les bus en service à nowMs : position GPS si fraîche, sinon position estimée.
export function computeVehicles(m, nowMs) {
  const out = [], today = ymdOf(nowMs), used = new Set();
  for (const S of [ymdAdd(today, -1), today]) {
    const base = midnightEpoch(S), nowS = (nowMs - base) / 1000;
    for (const trip of tripsOn(m, S)) {
      if (used.has(trip.key)) continue;
      const n = trip.st.length;
      if (nowS < trip.arr[0] - 1800 || nowS > trip.arr[n - 1] + 7200) continue;
      const rt = rtFor(m, trip, S);
      if (rt.cancel) continue;
      const pos = tripPosition(m, trip, base, nowMs, rt.d);
      const idx = pos ? (pos.at ? pos.stopIdx : pos.i) : 0;
      const nextIdx = pos ? (pos.at ? pos.stopIdx + 1 : pos.i + 1) : 0;
      const rv = m.rt.vehicles.get(trip.key);
      if (rv && nowMs - rv.ts < RT_MAX_AGE) {
        used.add(trip.key);
        out.push({ key: 'rt:' + trip.key, routeIdx: trip.r, lat: rv.lat, lon: rv.lon, ts: rv.ts, real: true, delay: rt.d[idx], trip, S, base, d: rt.d, nextIdx });
        continue;
      }
      if (!pos) continue;
      const pt = vehiclePoint(m, trip, pos);
      used.add(trip.key);
      out.push({ key: 'est:' + trip.key + '|' + S, routeIdx: trip.r, lat: pt[0], lon: pt[1], real: false, delay: rt.d[idx], trip, S, base, d: rt.d, nextIdx });
    }
  }
  // Positions GPS sans horaire associé (course hors fenêtre ou inconnue)
  for (const rv of m.rt.vehicles.values()) {
    if (nowMs - rv.ts >= RT_MAX_AGE) continue;
    if (rv.tripKey && used.has(rv.tripKey)) continue;
    const ti = rv.tripKey ? m.tripIdx.get(rv.tripKey) : undefined;
    const trip = ti !== undefined ? m.trips[ti] : null;
    const rIdx = trip ? trip.r : (rv.routeKey !== null ? m.routeIdx.get(rv.routeKey) : undefined);
    if (rIdx === undefined) continue;
    if (trip) used.add(trip.key);
    out.push({ key: 'rt:' + rv.key, routeIdx: rIdx, lat: rv.lat, lon: rv.lon, real: true, delay: 0, trip, S: null, base: null, d: null, nextIdx: 0 });
  }
  return out;
}

// Passages à un arrêt (3 jours glissants). horizonMs : durée de la fenêtre à partir de maintenant.
export function departuresAt(m, si, nowMs, horizonMs = 3 * 3600e3) {
  const out = [], today = ymdOf(nowMs);
  for (const S of [ymdAdd(today, -1), today, ymdAdd(today, 1)]) {
    const act = activeServices(m, S), base = midnightEpoch(S);
    for (const { trip, i } of m.stopTrips[si]) {
      if (!act.has(trip.sv)) continue;
      const rt = rtFor(m, trip, S);
      if (rt.cancel) continue;
      const delay = rt.d[i];
      const t = base + (trip.dep[i] + delay) * 1000;
      if (t < nowMs - 60000 || t > nowMs + horizonMs) continue;
      out.push({ t, trip, si, i, delay, live: m.rt.trips.has(trip.key) });
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

// Ce qui passe dans une commune : passages des arrêts de la commune, dédupliqués.
export function communeDepartures(m, c, nowMs, horizonMs = 60 * 60e3) {
  const seen = new Set(), out = [];
  for (const si of m.communeStops[c] || []) {
    for (const d of departuresAt(m, si, nowMs, horizonMs)) {
      const k = d.trip.key + '|' + Math.round(d.t / 1000);
      if (seen.has(k)) continue;
      seen.add(k); out.push(d);
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

// Lignes (index) qui desservent une commune
export function communeRoutes(m, c) {
  const set = new Set();
  for (const si of m.communeStops[c] || []) for (const { trip } of m.stopTrips[si]) set.add(trip.r);
  return [...set].sort((a, b) => {
    const ra = m.routes[a], rb = m.routes[b];
    return ra.short.localeCompare(rb.short, 'fr', { numeric: true });
  });
}

export function pointInCommune(m, c, lon, lat) {
  const g = m.communeGeo[c];
  if (!g) return false;
  const [minX, minY, maxX, maxY] = g.bbox;
  if (lon < minX || lon > maxX || lat < minY || lat > maxY) return false;
  for (const poly of g.polys) {
    if (inRing(poly[0], lon, lat) && !poly.slice(1).some(h => inRing(h, lon, lat))) return true;
  }
  return false;
}
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Alertes concernant une ligne ou un arrêt de la commune
export function communeAlerts(m, c) {
  const stopKeys = new Set((m.communeStops[c] || []).map(si => m.stops[si].key));
  const routeKeys = new Set(communeRoutes(m, c).map(r => m.routes[r].key));
  return m.rt.alerts.filter(a => [...a.routeKeys].some(k => routeKeys.has(k)) || [...a.stopKeys].some(k => stopKeys.has(k)));
}
