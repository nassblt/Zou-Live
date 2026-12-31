// Test de bout en bout : zips GTFS + flux GTFS-RT factices -> build -> noyau -> bus et passages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeZip, zouZip, COMMUNES, fMsg, fStr, fInt, fF32, fVar, feed } from './fixtures.mjs';
import * as core from '../core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zou-'));
const local = path.join(dir, 'in'), out = path.join(dir, 'out');
await fs.mkdir(local); await fs.mkdir(out);

// ---- Fichiers d'entrée ----
await fs.writeFile(path.join(local, 'proximite.zip'), await makeZip(zouZip('R1', '12', 'Aix - Pertuis', 'FF0000')));
await fs.writeFile(path.join(local, 'express.zip'), await makeZip(zouZip('R9', 'X1', 'Express test', '00AA00')));
await fs.writeFile(path.join(local, 'communes.geojson'), JSON.stringify(COMMUNES));

// Flux trip updates : retard de 180 s à l'arrêt 2 pour la course T1, 7 janvier 2026 (mercredi)
const tripUpdate = fMsg(2, [...fStr(1, 'e1'), ...fMsg(3, [
  ...fMsg(1, [...fStr(1, 'T1'), ...fStr(3, '20260107')]),
  ...fMsg(2, [...fInt(1, 2), ...fMsg(3, [...fInt(1, 180)])])
])]);
await fs.writeFile(path.join(local, 'proximite-trips.pb'), feed([tripUpdate]));
// Flux positions : un bus GPS sans horaire associé, sur la ligne R1 (horodaté maintenant)
const nowS = Math.floor(Date.now() / 1000);
const veh = fMsg(2, [...fStr(1, 'v1'), ...fMsg(4, [
  ...fMsg(1, [...fStr(5, 'R1')]),
  ...fMsg(2, [...fF32(1, 43.6), ...fF32(2, 5.46)]),
  ...fVar(5, nowS),
  ...fMsg(8, [...fStr(1, 'BUS-42')])
])]);
await fs.writeFile(path.join(local, 'proximite-vehicles.pb'), feed([veh]));
// express-trips.pb absent volontairement : le build doit le signaler sans échouer

const env = { ...process.env, ZOU_LOCAL_DIR: local, ZOU_OUT_DIR: out };
const run = script => spawnSync(process.execPath, [path.join(ROOT, 'scripts', script)], { env, encoding: 'utf8' });

test('build statique : horaires, arrêts, communes', async () => {
  const r = run('build-static.mjs');
  assert.equal(r.status, 0, r.stderr);
  const net = JSON.parse(await fs.readFile(path.join(out, 'network.json'), 'utf8'));
  assert.equal(net.routes.length, 2, 'deux lignes (Proximité + Express)');
  assert.equal(net.trips.length, 2, 'une course par source');
  const geo = JSON.parse(await fs.readFile(path.join(out, 'communes.geojson'), 'utf8'));
  assert.equal(geo.features.length, 2, 'deux communes utilisées');
  const s = net.stops.find(x => x[1] === 'S3');
  assert.equal(geo.features[s[5]].properties.nom, 'Commune B', 'S3 rattaché à la commune B');
  const meta = JSON.parse(await fs.readFile(path.join(out, 'meta.json'), 'utf8'));
  assert.ok(meta.report.some(l => l.includes('ZOU! Proximité')));
});

test('build temps réel : retards, positions, erreurs signalées', async () => {
  const r = run('build-realtime.mjs');
  assert.equal(r.status, 0, r.stderr);
  const rt = JSON.parse(await fs.readFile(path.join(out, 'rt.json'), 'utf8'));
  assert.equal(rt.trips.length, 1);
  assert.equal(rt.vehicles.length, 1);
  assert.equal(rt.vehicles[0][3], 'BUS-42');
  assert.ok(rt.status.some(l => l.includes('express trips : ERREUR')), 'flux manquant signalé');
});

test('noyau : bus estimé et retard appliqué, passages et communes', async () => {
  const net = JSON.parse(await fs.readFile(path.join(out, 'network.json'), 'utf8'));
  const geo = JSON.parse(await fs.readFile(path.join(out, 'communes.geojson'), 'utf8'));
  const rt = JSON.parse(await fs.readFile(path.join(out, 'rt.json'), 'utf8'));
  const m = core.createModel(net, geo);
  core.applyRT(m, rt);
  const S = '20260107';
  const nowMs = core.midnightEpoch(S) + (25 * 60) * 1000;   // mercredi 00:25
  const bus = core.computeVehicles(m, nowMs).find(v => v.trip && v.trip.id === 'T1');
  assert.ok(bus, 'bus de la course T1 calculé');
  assert.equal(bus.real, false);
  assert.equal(bus.delay, 180);
  assert.equal(m.routes[bus.routeIdx].short, '12');
  // Passages à S2 entre 00:10 et 00:40 : départ théorique 00:20:30 + 180 s = 00:23:30
  const si = m.stops.findIndex(s => s.key === 'proximite|S2' || s.key === '0|S2');
  const deps = core.departuresAt(m, si, core.midnightEpoch(S) + 10 * 60000, 60 * 60000).filter(d => d.trip.id === 'T1');
  assert.equal(deps.length >= 1, true);
  assert.equal(core.hhmm(deps[0].t), '00:23');
  assert.equal(deps[0].live, true);
  // Commune A (S1, S2) : la course T1 doit apparaître dans les passages de l'heure
  const cA = m.communes.findIndex(c => c.nom === 'Commune A');
  const inA = core.communeDepartures(m, cA, core.midnightEpoch(S) + 10 * 60000, 60 * 60000);
  assert.ok(inA.some(d => d.trip.id === 'T1'), 'T1 passe par la commune A');
  // Point dans la commune A
  assert.equal(core.pointInCommune(m, cA, 5.41, 43.5), true);
  assert.equal(core.pointInCommune(m, cA, 5.47, 43.5), false);
  // Lignes desservant la commune A
  assert.deepEqual(core.communeRoutes(m, cA).map(r => m.routes[r].short), ['12', 'X1']);
});

test('noyau : position GPS sans horaire affichée sur sa ligne', async () => {
  const net = JSON.parse(await fs.readFile(path.join(out, 'network.json'), 'utf8'));
  const geo = JSON.parse(await fs.readFile(path.join(out, 'communes.geojson'), 'utf8'));
  const rt = JSON.parse(await fs.readFile(path.join(out, 'rt.json'), 'utf8'));
  const m = core.createModel(net, geo);
  core.applyRT(m, { ...rt, updated: Date.now() });
  // Le flux est horodaté maintenant : on regarde à l'instant présent
  const v = core.computeVehicles(m, Date.now()).find(x => x.real && !x.trip);
  assert.ok(v, 'bus GPS trouvé sans horaire');
  assert.equal(m.routes[v.routeIdx].short, '12');
  assert.ok(Math.abs(v.lat - 43.6) < 1e-4 && Math.abs(v.lon - 5.46) < 1e-4);
});
