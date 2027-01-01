// Calcul d'itinéraires sur le réseau bus : algorithme Connection Scan (arrivée au plus tôt),
// horaires théoriques corrigés du temps réel, correspondances à pied entre arrêts proches,
// étapes intermédiaires (chaînage des trajets).
import { activeServices, rtFor, midnightEpoch, ymdOf, ymdAdd } from './core.mjs';

export const WALK_M_PER_S = 1.2;    // environ 4,3 km/h
export const MAX_WALK_M = 350;      // marche maximale entre deux arrêts d'une correspondance
export const MIN_TRANSFER_S = 120;  // temps minimal pour changer de bus
export const HORIZON_MS = 12 * 3600e3;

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

// Recherche au plus tôt depuis plusieurs arrêts de départ (avec heure) jusqu'à un ensemble d'arrêts d'arrivée
function search(m, conns, foot, sources, targets, banned) {
  const n = m.stops.length, arr = new Float64Array(n).fill(Infinity), pred = new Array(n).fill(null);
  const boarded = new Set();
  const relaxWalk = (s) => {
    for (const [j, w] of foot[s]) {
      const t2 = arr[s] + w * 1000;
      if (t2 < arr[j]) { arr[j] = t2; pred[j] = { kind: 'walk', from: s, dep: arr[s], arr: t2 }; }
    }
  };
  for (const src of sources) {
    if (src.t < arr[src.si]) { arr[src.si] = src.t; pred[src.si] = { kind: 'start' }; }
  }
  for (const src of sources) relaxWalk(src.si);
  for (const c of conns) {
    if (banned.has(c.trip)) continue;
    if (!boarded.has(c.trip)) {
      const a = arr[c.from];
      if (a === Infinity) continue;
      const buffer = pred[c.from] && pred[c.from].kind === 'start' ? 0 : MIN_TRANSFER_S * 1000;
      if (a + buffer > c.dep) continue;
      boarded.add(c.trip);
    }
    if (c.arr < arr[c.to]) {
      arr[c.to] = c.arr;
      pred[c.to] = { kind: 'ride', trip: c.trip, from: c.from, dep: c.dep, arr: c.arr };
      relaxWalk(c.to);
    }
  }
  let best = -1, bestT = Infinity;
  for (const s of targets) if (arr[s] < bestT) { bestT = arr[s]; best = s; }
  if (best < 0) return null;
  // Reconstruction du chemin depuis l'arrivée
  const segs = [];
  let s = best, guard = 0;
  while (pred[s] && pred[s].kind !== 'start' && guard++ < 1000) {
    const p = pred[s];
    segs.push({ ...p, to: s });
    s = p.from;
  }
  if (!pred[s] || pred[s].kind !== 'start') return null;
  segs.reverse();
  return { segs, start: s, arrive: bestT };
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

// Itinéraire complet : départ → étapes → arrivée. places : [{ name, stops: [indices] }, …]
export function planJourney(m, startMs, places, opts = {}) {
  if (!places || places.length < 2) return null;
  const foot = footpaths(m);
  const conns = opts.conns || buildConnections(m, startMs);
  const banned = opts.banned || new Set();
  let sources = places[0].stops.map(si => ({ si, t: startMs }));
  const allSegs = [];
  for (let k = 1; k < places.length; k++) {
    const r = search(m, conns, foot, sources, new Set(places[k].stops), banned);
    if (!r) return null;
    allSegs.push(...r.segs);
    const last = r.segs.length ? r.segs[r.segs.length - 1].to : r.start;
    sources = [{ si: last, t: r.arrive }];
  }
  const legs = toLegs(m, allSegs);
  if (!legs.length) return null;
  const departMs = legs[0].dep;
  // Attente avant chaque bus (depuis la fin du trajet précédent)
  let prevEnd = startMs;
  for (const l of legs) {
    l.wait = Math.max(0, (l.dep - prevEnd) / 1000);
    prevEnd = l.arr;
  }
  const buses = legs.filter(l => l.kind === 'bus');
  return { departMs, arriveMs: legs[legs.length - 1].arr, legs, buses: buses.length, trips: new Set(buses.map(b => b.trip)) };
}

// Meilleur itinéraire, puis jusqu'à deux autres en interdisant les bus déjà utilisés
export function planOptions(m, startMs, places, count = 3) {
  const conns = buildConnections(m, startMs);
  const out = [];
  const banned = new Set();
  for (let i = 0; i < count; i++) {
    const r = planJourney(m, startMs, places, { conns, banned: new Set(banned) });
    if (!r) break;
    if (out.some(o => o.arriveMs === r.arriveMs && o.departMs === r.departMs)) break;
    out.push(r);
    for (const t of r.trips) banned.add(t);
  }
  return out;
}
