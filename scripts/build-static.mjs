// Construit les données statiques (horaires, arrêts, tracés, communes) dans data/.
// Exécuté chaque nuit par GitHub Actions (voir .github/workflows/static.yml).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, COMMUNE_DEPARTEMENTS } from './sources.mjs';
import { readZip, processSource } from './lib/gtfs.mjs';
import { fetchCommunes, simplifyGeometry, roundGeom, assignCommunes } from './lib/geo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.ZOU_OUT_DIR || path.join(ROOT, 'data');
const LOCAL = process.env.ZOU_LOCAL_DIR || null;   // pour les tests : fichiers locaux au lieu du réseau

async function download(url, localName) {
  if (LOCAL) return fs.readFile(path.join(LOCAL, localName));
  const r = await fetch(url, { headers: { 'User-Agent': 'zou-live (+https://github.com)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status} pour ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

const active = SOURCES.filter(s => s.enabled);
const sources = [];
const routes = [], stops = [], shapes = [], services = [], trips = [];
const routeIdx = new Map(), stopIdx = new Map(), shapeIdx = new Map(), serviceIdx = new Map();
const report = [];

for (const [si, s] of active.entries()) {
  sources.push({ id: s.id, name: s.name, validTo: '00000000' });
  try {
    const T = await readZip(await download(s.staticUrl, `${s.id}.zip`));
    const P = processSource(si, s.name, T);
    sources[si].validTo = P.maxEnd;
    for (const r of P.routes) {
      routeIdx.set(`${si}|${r.id}`, routes.length);
      routes.push([si, r.id, r.short, r.long, r.color, r.text, r.type]);
    }
    for (const st of P.stops.values()) {
      stopIdx.set(`${si}|${st.id}`, stops.length);
      stops.push([si, st.id, st.name, st.lat, st.lon, -1]);
    }
    for (const [id, pts] of P.shapes) {
      shapeIdx.set(`${si}|${id}`, shapes.length);
      shapes.push(pts.map(([la, lo]) => [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5]));
    }
    for (const sv of P.services.values()) {
      serviceIdx.set(`${si}|${sv.id}`, services.length);
      services.push([si, sv.id, sv.days, sv.start, sv.end, sv.add, sv.remove]);
    }
    let kept = 0, skipped = 0;
    for (const t of P.trips) {
      const r = routeIdx.get(`${si}|${t.routeId}`), sv = serviceIdx.get(`${si}|${t.serviceId}`);
      const st = t.stopIds.map(id => stopIdx.get(`${si}|${id}`));
      if (r === undefined || sv === undefined || st.some(x => x === undefined)) { skipped++; continue; }
      const sh = t.shapeId ? shapeIdx.get(`${si}|${t.shapeId}`) : undefined;
      trips.push([si, t.id, r, sv, t.headsign, t.dir, sh === undefined ? -1 : sh, st, t.seq, t.arr, t.dep]);
      kept++;
    }
    report.push(`${s.name} : ${P.routes.length} lignes, ${P.stops.size} arrêts, ${kept} courses (${skipped} ignorées)`);
  } catch (e) {
    report.push(`${s.name} : ERREUR ${e.message}`);
    console.error(`[${s.id}] ${e.message}`);
  }
}

// Communes : contours simplifiés, rattachement des arrêts
let features;
if (LOCAL) features = JSON.parse(await fs.readFile(path.join(LOCAL, 'communes.geojson'), 'utf8')).features;
else features = await fetchCommunes(COMMUNE_DEPARTEMENTS);
const pointsForCommunes = stops.map(s => ({ lon: s[4], lat: s[3] }));
const assigned = assignCommunes(pointsForCommunes, features);

// On ne garde que les communes qui ont au moins un arrêt desservi
const used = new Map();
assigned.forEach(c => { if (c >= 0) used.set(c, (used.get(c) || 0) + 1); });
const newIndex = new Map();
const communes = [];
for (const [oldIdx, count] of used) {
  if (!count) continue;
  newIndex.set(oldIdx, communes.length);
  const f = features[oldIdx];
  communes.push({
    type: 'Feature',
    properties: { i: communes.length, code: f.properties.code, nom: f.properties.nom },
    geometry: roundGeom(simplifyGeometry(f.geometry, 0.00015), 5)
  });
}
stops.forEach((s, i) => { const c = assigned[i]; s[5] = c >= 0 && newIndex.has(c) ? newIndex.get(c) : -1; });

const built = new Date().toISOString();
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, 'network.json'), JSON.stringify({ built, tz: 'Europe/Paris', sources, routes, stops, shapes, services, trips }));
await fs.writeFile(path.join(OUT, 'communes.geojson'), JSON.stringify({ type: 'FeatureCollection', features: communes }));
await fs.writeFile(path.join(OUT, 'meta.json'), JSON.stringify({ built, report, counts: { routes: routes.length, stops: stops.length, trips: trips.length, communes: communes.length } }, null, 2));

console.log(report.join('\n'));
console.log(`Communes avec arrêts : ${communes.length} · arrêts rattachés : ${stops.filter(s => s[5] >= 0).length}/${stops.length}`);
