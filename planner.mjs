// Calcul d'itinéraires sur le réseau bus : algorithme Connection Scan (arrivée au plus tôt),
// horaires théoriques corrigés du temps réel, correspondances à pied entre arrêts proches,
// étapes intermédiaires (chaînage des trajets).
import { activeServices, rtFor, midnightEpoch, ymdOf, ymdAdd } from './core.mjs';

export const WALK_M_PER_S = 1.2;    // environ 4,3 km/h
export const MAX_WALK_M = 350;      // marche maximale entre deux arrêts d'une correspondance
export const MIN_TRANSFER_S = 120;  // temps minimal pour changer de bus
export const HORIZON_MS = 12 * 3600e3;
export const MAX_RIDES = 3;                 // nombre maximal de bus dans un trajet
export const RIDE_PENALTY_MS = 15 * 60e3;   // chaque bus de plus compte comme 15 min de trajet au classement
export const ALT_MAX_DELAY_MS = 90 * 60e3;  // une option de remplacement ne doit pas être plus de 90 min plus lente

function metres(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Voisins à pied de chaque arrêt (grille spatiale, calculée une fois par réseau)
export function footpaths(m) {
  if (m.footCache) return m.footCache;
  const CELL = 0.005, grid = new Map(), key = (x, y) => x + ':' + y;
  m.stops.forEach(s => {
    const k = key(Math.floor(s.lon / CELL), Math.floor(s.lat / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(s.i);
  });
  const foot = m.stops.map(s => {
    const out = [], cx = Math.floor(s.lon / CELL), cy = Math.floor(s.lat / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(key(cx + dx, cy + dy)) || []) {
        if (j === s.i) continue;
        const d = metres(s, m.stops[j]);
        if (d <= MAX_WALK_M) out.push([j, Math.max(30, Math.round(d / WALK_M_PER_S))]);
      }
    }
    return out;
  });
  m.footCache = foot;
  return foot;
}

// Toutes les liaisons « arrêt A → arrêt B » des courses actives sur trois jours, entre le départ et l'horizon
export function buildConnections(m, startMs, horizonMs = HORIZON_MS) {
  const conns = [], endMs = startMs + horizonMs, today = ymdOf(startMs);
  for (const S of [ymdAdd(today, -1), today, ymdAdd(today, 1)]) {
    const base = midnightEpoch(S), act = activeServices(m, S);
    for (const trip of m.trips) {
      if (!act.has(trip.sv)) continue;
      const rt = rtFor(m, trip, S);
      if (rt.cancel) continue;
      const n = trip.st.length;
      for (let k = 0; k + 1 < n; k++) {
        const dep = base + (trip.dep[k] + rt.d[k]) * 1000;
        if (dep < startMs || dep > endMs) continue;
        const arr = base + (trip.arr[k + 1] + rt.d[k + 1]) * 1000;
        conns.push({ from: trip.st[k], to: trip.st[k + 1], dep, arr, trip: trip.i });
      }
    }
  }
  conns.sort((a, b) => a.dep - b.dep);
  return conns;
}

// Recherche par tours : le tour k correspond à k bus au maximum. Pour chaque tour on garde l'arrivée
// la plus tôt, ce qui donne les compromis « arrivée / nombre de bus » (un trajet n'est retenu que
// s'il arrive plus tôt qu'un trajet avec moins de bus).
function searchRounds(m, conns, foot, sources, targets, banned, K = MAX_RIDES) {
  const n = m.stops.length;
  const tau = Array.from({ length: K + 1 }, () => new Float64Array(n).fill(Infinity));
  const P = Array.from({ length: K + 1 }, () => new Array(n).fill(null));
  // Enregistre une arrivée au niveau k (et aux niveaux supérieurs, qui peuvent faire au plus autant)
  const setAt = (k, s, t, obj) => {
    for (let L = k; L <= K; L++) {
      if (t < tau[L][s]) { tau[L][s] = t; P[L][s] = obj; } else break;
    }
  };
  const relax = (k, s) => {
    const base = tau[k][s], prev = P[k][s];
    for (const [j, w] of foot[s]) {
      const t2 = base + w * 1000;
      setAt(k, j, t2, { kind: 'walk', from: s, to: j, dep: base, arr: t2, prev });
    }
  };
  for (const src of sources) setAt(0, src.si, src.t, { kind: 'start', to: src.si, arr: src.t, prev: null, transfer: !!src.transfer });
  for (const src of sources) relax(0, src.si);

  const onTrip = Array.from({ length: K + 1 }, () => new Map());
  for (const c of conns) {
    if (banned.has(c.trip)) continue;
    for (let k = 1; k <= K; k++) {
      let hop;
      const cur = onTrip[k].get(c.trip);
      if (cur) {
        // Déjà à bord de ce bus à ce niveau : on continue
        hop = { kind: 'ride', trip: c.trip, from: c.from, to: c.to, dep: c.dep, arr: c.arr, prev: cur };
      } else {
        const a = tau[k - 1][c.from];
        if (a === Infinity) continue;
        const pv = P[k - 1][c.from];
        const buffer = pv && pv.kind === 'start' && !pv.transfer ? 0 : MIN_TRANSFER_S * 1000;
        if (a + buffer > c.dep) continue;
        hop = { kind: 'ride', trip: c.trip, from: c.from, to: c.to, dep: c.dep, arr: c.arr, prev: pv };
      }
      onTrip[k].set(c.trip, hop);
      if (c.arr < tau[k][c.to]) {
        setAt(k, c.to, c.arr, hop);
        relax(k, c.to);
      }
    }
  }

  // Un candidat par tour qui améliore l'arrivée (moins de bus = arrivée plus tard, sinon inutile)
  const cands = [];
  let bestSoFar = Infinity;
  for (let L = 1; L <= K; L++) {
    let best = -1, bestT = Infinity;
    for (const s of targets) if (tau[L][s] < bestT) { bestT = tau[L][s]; best = s; }
    if (best < 0 || bestT >= bestSoFar) continue;
    bestSoFar = bestT;
    const chain = chainTo(P[L][best]);
    if (chain) cands.push({ segs: chain.segs, start: chain.start, arrive: bestT });
  }
  return cands;
}

// Remonte la chaîne des segments (chaque segment pointe vers le précédent) jusqu'au départ
function chainTo(o) {
  const segs = [];
  let guard = 0;
  while (o && o.kind !== 'start' && guard++ < 1000) { segs.push(o); o = o.prev; }
  if (!o || o.kind !== 'start') return null;
  return { segs: segs.reverse(), start: o.to };
}

// Regroupe les segments en trajets : bus (un même véhicule) et marche
function toLegs(m, segs) {
  const legs = [];
  for (const sg of segs) {
    const last = legs[legs.length - 1];
    if (sg.kind === 'ride' && last && last.kind === 'bus' && last.trip === sg.trip && last.to === sg.from) {
      last.to = sg.to; last.arr = sg.arr;
      last.stopCount++;
    } else if (sg.kind === 'ride') {
      legs.push({ kind: 'bus', trip: sg.trip, from: sg.from, to: sg.to, dep: sg.dep, arr: sg.arr, stopCount: 1 });
    } else {
      legs.push({ kind: 'walk', from: sg.from, to: sg.to, dep: sg.dep, arr: sg.arr });
    }
  }
  return legs.map(l => {
    if (l.kind === 'bus') return { ...l, route: m.routes[m.trips[l.trip].r] };
    return l;
  });
}

// Classement : arrivée, plus une pénalité par bus supplémentaire
export function score(r) {
  return r.arriveMs + Math.max(0, r.buses - 1) * RIDE_PENALTY_MS;
}

// Meilleur candidat d'un tronçon (départ → arrêts d'arrivée), selon le classement
function bestLeg(m, conns, foot, sources, targets, banned, K = MAX_RIDES) {
  let best = null, bestScore = Infinity;
  for (const c of searchRounds(m, conns, foot, sources, targets, banned, K)) {
    const legs = toLegs(m, c.segs);
    const buses = legs.filter(l => l.kind === 'bus').length;
    const sc = c.arrive + Math.max(0, buses - 1) * RIDE_PENALTY_MS;
    if (sc < bestScore) { bestScore = sc; best = { ...c, buses }; }
  }
  return best;
}

// Itinéraire complet : départ → étapes → arrivée. places : [{ name, stops: [indices] }, …]
export function planJourney(m, startMs, places, opts = {}) {
  if (!places || places.length < 2) return null;
  const foot = footpaths(m);
  const conns = opts.conns || buildConnections(m, startMs);
  const banned = opts.banned || new Set();
  const K = opts.maxRides || MAX_RIDES;
  let sources = places[0].stops.map(si => ({ si, t: startMs, transfer: false }));
  const allSegs = [];
  for (let k = 1; k < places.length; k++) {
    const r = bestLeg(m, conns, foot, sources, new Set(places[k].stops), banned, K);
    if (!r) return null;
    allSegs.push(...r.segs);
    const last = r.segs.length ? r.segs[r.segs.length - 1].to : r.start;
    // À une étape, on descend du bus : il faut le temps de changer avant le bus suivant
    sources = [{ si: last, t: r.arrive, transfer: true }];
  }
  const legs = toLegs(m, allSegs);
  if (!legs.length) return null;
  const departMs = legs[0].dep;
  // Attente avant chaque trajet (depuis la fin du précédent)
  let prevEnd = startMs;
  for (const l of legs) {
    l.wait = Math.max(0, (l.dep - prevEnd) / 1000);
    prevEnd = l.arr;
  }
  const buses = legs.filter(l => l.kind === 'bus');
  const walkMs = legs.filter(l => l.kind === 'walk').reduce((a, l) => a + (l.arr - l.dep), 0);
  return { departMs, arriveMs: legs[legs.length - 1].arr, legs, buses: buses.length, walkMs, trips: new Set(buses.map(b => b.trip)) };
}

// Jusqu'à `count` options : la meilleure selon le classement, puis des alternatives qui n'utilisent
// pas les mêmes bus et ne sont pas plus de 90 min plus lentes.
export function planOptions(m, startMs, places, count = 3) {
  const conns = buildConnections(m, startMs);
  const out = [];
  const banned = new Set();
  for (let i = 0; i < count * 2 && out.length < count; i++) {
    const r = planJourney(m, startMs, places, { conns, banned: new Set(banned) });
    if (!r) break;
    for (const t of r.trips) banned.add(t);
    if (out.length && r.arriveMs > out[0].arriveMs + ALT_MAX_DELAY_MS) break;
    // Option dominée : arrive aussi tard avec au moins autant de bus qu'une option déjà retenue
    if (out.some(o => r.arriveMs >= o.arriveMs && r.buses >= o.buses)) continue;
    out.push(r);
  }
  return out.sort((a, b) => score(a) - score(b));
}

// Liste d'horaires, comme Maps : le premier trajet part au plus tôt à partir de l'heure choisie,
// puis chaque trajet suivant part après le précédent. La liste est donc en ordre croissant de départ.
// allowed : ensemble facultatif d'index de lignes (seules ces lignes sont utilisées).
export function planTimeline(m, startMs, places, { maxRides = MAX_RIDES, allowed = null, count = 8 } = {}) {
  let conns = buildConnections(m, startMs);
  if (allowed) conns = conns.filter(c => allowed.has(m.trips[c.trip].r));
  const out = [], seen = new Set();
  let t = startMs;
  for (let guard = 0; guard < count * 4 && out.length < count; guard++) {
    const r = planJourney(m, t, places, { conns, maxRides });
    if (!r) break;
    t = r.departMs + 1000;
    const key = r.legs.filter(l => l.kind === 'bus').map(l => l.trip).join('|') || 'marche';
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}
