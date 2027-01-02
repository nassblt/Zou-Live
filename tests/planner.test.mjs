// Itinéraires : correspondance, attente, étapes intermédiaires, temps réel, absence de solution.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModel, midnightEpoch, hhmm, routeTimetable, vehicleLatLon, gpsOffset, segmentFraction } from '../core.mjs';
import { planJourney, planOptions, planTimeline } from '../planner.mjs';

const DAY = '20270105';                       // un mardi
const at = (h, mi) => midnightEpoch(DAY) + (h * 60 + mi) * 60e3;
const cal = [0, 'S', [1, 1, 1, 1, 1, 1, 1], '20260101', '20271231', [], []];
const stop = (id, name, lat, lon) => [0, id, name, lat, lon, -1];
// Trajet T1 : A 08:00 → B 08:10 → C 08:20 ; T2 : B 08:15 → D 08:30 ; T3 : A 08:05 → D 09:30 (direct, lent)
function network() {
  return {
    sources: [{ name: 'test' }],
    routes: [[0, 'R1', '1', 'Ligne 1', '00AA00', 'FFFFFF', 3], [0, 'R2', '2', 'Ligne 2', 'AA0000', 'FFFFFF', 3], [0, 'R3', '3', 'Ligne 3', '0000AA', 'FFFFFF', 3]],
    stops: [stop('A', 'A', 43.0, 6.0), stop('B', 'B', 43.05, 6.05), stop('C', 'C', 43.1, 6.1), stop('D', 'D', 43.15, 6.15)],
    services: [cal],
    shapes: [],
    trips: [
      [0, 'T1', 0, 0, 'C', 0, -1, [0, 1, 2], [1, 2, 3], [28800, 29400, 30000], [28800, 29400, 30000]],
      [0, 'T2', 1, 0, 'D', 0, -1, [1, 3], [1, 2], [29700, 30600], [29700, 30600]],
      [0, 'T3', 2, 0, 'D', 0, -1, [0, 3], [1, 2], [28700, 34200], [28700, 34200]],
      [0, 'T4', 1, 0, 'D', 0, -1, [2, 3], [1, 2], [30300, 31200], [30300, 31200]]
    ],
    communesGeo: { features: [] }
  };
}
const model = () => { const net = network(); return createModel(net, { features: [] }); };
const place = (m, si) => ({ name: m.stops[si].name, stops: [si] });

test('correspondance B : le trajet rapide est choisi, attente mesurée', () => {
  const m = model();
  const r = planJourney(m, at(7, 50), [place(m, 0), place(m, 3)]);
  assert.ok(r, 'un itinéraire doit exister');
  assert.equal(r.buses, 2, 'deux bus : T1 puis T2');
  assert.equal(hhmm(r.arriveMs), '08:30');
  assert.equal(r.legs[0].kind, 'bus');
  assert.equal(m.routes[r.legs[0].route.i ?? 0].short, '1');
  assert.equal(r.legs[1].kind, 'bus');
  assert.equal(hhmm(r.legs[1].dep), '08:15');
  assert.equal(Math.round(r.legs[1].wait), 300, 'attente de 5 min avant la correspondance');
});

test('étape obligatoire en C : le trajet passe par C', () => {
  const m = model();
  const r = planJourney(m, at(7, 50), [place(m, 0), place(m, 2), place(m, 3)]);
  assert.ok(r);
  const stops = r.legs.filter(l => l.kind === 'bus').map(l => l.to);
  assert.ok(stops.includes(2), 'C doit être une étape du trajet');
  assert.equal(hhmm(r.arriveMs), '08:40', 'A→C à 08:20, puis C→D (T4) à 08:25 arrive à 08:40');
});

test('après le dernier bus du soir, le trajet part le lendemain matin', () => {
  const m = model();
  const r = planJourney(m, at(23, 0), [place(m, 0), place(m, 3)]);
  assert.ok(r);
  assert.equal(hhmm(r.departMs), '08:00');
  assert.ok(r.departMs > at(23, 0), 'départ le jour suivant');
});

test('courses annulées par le temps réel : elles sont ignorées', () => {
  const m = model();
  m.rt.trips.set('0|T1', { date: null, cancel: true, delay: 0, bySeq: new Map(), byStop: new Map() });
  const opts = planOptions(m, at(7, 50), [place(m, 0), place(m, 3)], 3);
  assert.ok(opts.length >= 1);
  assert.ok(opts.every(o => !o.trips.has(0)), 'T1 annulée ne doit pas apparaître');
});

test('retard réel : la correspondance manquée est remplacée', () => {
  const m = model();
  // T1 arrive à B avec 10 min de retard : T2 (08:15) est manquée, T3 direct devient la meilleure option
  m.rt.trips.set('0|T1', { date: null, cancel: false, delay: 600, bySeq: new Map(), byStop: new Map() });
  const r = planJourney(m, at(7, 50), [place(m, 0), place(m, 3)]);
  assert.ok(r);
  assert.equal(hhmm(r.arriveMs), '09:30', 'sans T2 possible, le direct T3 arrive à 09:30');
});

// Même réseau, mais le trajet direct T3 arrive à l'heure donnée (en secondes depuis minuit)
function modelWithDirect(arrSec) {
  const net = network();
  net.trips[2] = [0, 'T3', 2, 0, 'D', 0, -1, [0, 3], [1, 2], [28700, arrSec], [28700, arrSec]];
  return createModel(net, { features: [] });
}

test('direct 10 min plus lent que la correspondance : le direct est préféré (moins de bus)', () => {
  // Correspondance T1+T2 arrive à 08:30 (08:45 avec la pénalité), direct à 08:40
  const m = modelWithDirect(8 * 3600 + 40 * 60);
  const r = planJourney(m, at(7, 50), [place(m, 0), place(m, 3)]);
  assert.equal(r.buses, 1);
  assert.equal(hhmm(r.arriveMs), '08:40');
});

test('direct 20 min plus lent que la correspondance : la correspondance est gardée', () => {
  const m = modelWithDirect(8 * 3600 + 50 * 60);
  const r = planJourney(m, at(7, 50), [place(m, 0), place(m, 3)]);
  assert.equal(r.buses, 2);
  assert.equal(hhmm(r.arriveMs), '08:30');
});

test('les options ne dépassent jamais 3 bus et restent dans les 90 min du meilleur trajet', () => {
  const m = model();
  const opts = planOptions(m, at(7, 50), [place(m, 0), place(m, 3)], 3);
  assert.ok(opts.length >= 1);
  for (const o of opts) assert.ok(o.buses <= 3);
  for (const o of opts) assert.ok(o.arriveMs <= opts[0].arriveMs + 90 * 60e3 || o === opts[0]);
});

test('liste d\'horaires : départs en ordre croissant, à partir de l\'heure choisie', () => {
  const m = model();
  const opts = planTimeline(m, at(7, 50), [place(m, 0), place(m, 3)]);
  assert.ok(opts.length >= 1);
  assert.equal(hhmm(opts[0].departMs), '08:00', 'le plus rapide part à 08:00 (correspondance en B)');
  for (let i = 1; i < opts.length; i++) assert.ok(opts[i].departMs > opts[i - 1].departMs, 'ordre croissant');
});

test('limite de correspondances : avec 1 bus maximum, seul le direct est proposé', () => {
  const m = model();
  const opts = planTimeline(m, at(7, 50), [place(m, 0), place(m, 3)], { maxRides: 1 });
  assert.ok(opts.length >= 1);
  for (const o of opts) assert.equal(o.buses, 1);
  assert.equal(hhmm(opts[0].departMs), '07:58', 'le direct T3 part à 07:58 (son premier arrêt)');
});

test('filtre de lignes : seules les lignes autorisées sont utilisées', () => {
  const m = model();
  const r2 = m.routes.findIndex(r => r.short === '2');   // T2 uniquement
  const opts = planTimeline(m, at(7, 50), [place(m, 0), place(m, 3)], { allowed: new Set([r2]) });
  assert.equal(opts.length, 0, 'aucun trajet A→D sans les lignes 1 et 3');
});

test('tableau d\'une ligne : un bloc par sens, arrêts fusionnés, heure à chaque arrêt', () => {
  const m = model();
  const r2 = m.routes.findIndex(r => r.short === '2');   // T2 (B→D) et T4 (C→D), même sens
  const dirs = routeTimetable(m, r2, DAY);
  assert.equal(dirs.length, 1, 'un seul sens');
  assert.deepEqual(dirs[0].stops.slice().sort(), [1, 2, 3], 'arrêts B, C, D');
  assert.equal(dirs[0].courses.length, 2, 'deux courses ce jour-là');
  const t2 = dirs[0].courses.find(c => c.trip.key.endsWith('T2'));
  const iB = dirs[0].stops.indexOf(1), iD = dirs[0].stops.indexOf(3), iC = dirs[0].stops.indexOf(2);
  assert.equal(hhmm(midnightEpoch(DAY) + t2.times[iB] * 1000), '08:15', 'T2 passe à B à 08:15');
  assert.equal(hhmm(midnightEpoch(DAY) + t2.times[iD] * 1000), '08:30', 'T2 arrive à D à 08:30');
  assert.equal(t2.times[iC], null, 'T2 ne passe pas par C');
});

test('gpsOffset : écart nul quand le GPS est sur le tracé, null quand il en est loin', () => {
  const m = model();
  const trip = m.trips.find(t => t.key.endsWith('T1'));
  const base = midnightEpoch(DAY), d = trip.st.map(() => 0), ts = at(8, 5);
  const sp = vehicleLatLon(m, { trip, base, d }, ts);
  const on = { trip, base, d, ts, lat: sp[0], lon: sp[1] };
  const off = gpsOffset(m, on);
  assert.ok(off && Math.abs(off[0]) < 1e-9 && Math.abs(off[1]) < 1e-9, 'écart nul sur le tracé');
  // GPS à environ 1,1 km du tracé : pas de décalage, le bus reste sur sa route
  assert.deepEqual(gpsOffset(m, { ...on, lat: sp[0] + 0.01 }), [0, 0], 'GPS éloigné : bus gardé sur le tracé');
  // GPS à environ 11 m : décalage conservé
  const near = gpsOffset(m, { ...on, lat: sp[0] + 0.0001 });
  assert.ok(Math.abs(near[0] - 0.0001) < 1e-9, 'petit écart GPS conservé');
});

test('profil de vitesse : respecte l’horaire et ralentit dans un virage serré', () => {
  // Tronçon A → B : 400 m vers l'est, virage à 90° à 800 m… puis 1,1 km vers le nord ; 200 s imposées
  const m = { stops: [{ lat: 43.0, lon: 6.0 }, { lat: 43.01, lon: 6.01 }], shapes: [[[43.0, 6.0], [43.0, 6.005], [43.0, 6.01], [43.005, 6.01], [43.01, 6.01]]] };
  const trip = { st: [0, 1], shapeIdx: 0, dep: [0, 200], arr: [0, 200] };
  const T = 200, fr = t => segmentFraction(m, trip, 0, t, T);
  assert.equal(fr(0), 0, 'départ à l’arrêt');
  assert.ok(Math.abs(fr(T) - 1) < 1e-6, 'arrivée à l’heure prévue');
  let prev = -1, mono = true;
  for (let t = 0; t <= T; t += 0.5) { const f = fr(t); if (f < prev - 1e-9) mono = false; prev = f; }
  assert.ok(mono, 'progression jamais à reculons');
  // Longueur du tracé et position du virage (points du tracé, en mètres)
  const mLat = 111320, mLon = 111320 * Math.cos(43 * Math.PI / 180);
  const legs = [[0, 0.005 * mLon], [0.005 * mLon, 0.005 * mLon + 0.01 * mLat]].map(x => x);
  const L = legs[1][1] + 0.005 * mLon * 0 + 0.005 * mLat;   // 0,005° est + 0,01° nord (+ 0,005° est ajouté sur la 1ʳᵉ branche)
  void L;
  const total = 0.01 * mLon + 0.01 * mLat;                  // 0,01° est + 0,01° nord
  const corner = 0.01 * mLon;                                // virage au bout du 1er 0,01° est
  const fCorner = corner / total;
  // vitesse moyenne locale (m/s) autour d'une fraction donnée du tronçon
  const speedAt = f => { let lo = 0, hi = T; for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (fr(mid) < f) lo = mid; else hi = mid; } const t = lo; return (fr(t + 1) - fr(Math.max(0, t - 1))) / 2 * total; };
  const vCorner = speedAt(fCorner), vAfter = speedAt(Math.min(0.9, fCorner + 0.25));
  console.log('  [profil] vitesse au virage', vCorner.toFixed(1), 'm/s ; après le virage', vAfter.toFixed(1), 'm/s ; longueur', total.toFixed(0), 'm');
  assert.ok(vCorner < 8, `vitesse au virage trop élevée : ${vCorner.toFixed(1)} m/s`);
  assert.ok(vAfter > vCorner * 1.5, `le bus doit reprendre de la vitesse après le virage (${vCorner.toFixed(1)} → ${vAfter.toFixed(1)} m/s)`);
});
