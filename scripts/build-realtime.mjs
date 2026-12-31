// Télécharge les flux GTFS-RT (retards, positions, alertes) et écrit data/rt.json.
// Exécuté toutes les 5 minutes par GitHub Actions (voir .github/workflows/realtime.yml).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES } from './sources.mjs';
import GtfsRealtime from 'gtfs-realtime-bindings';
const { FeedMessage } = GtfsRealtime.transit_realtime;
const decodeFeed = buf => FeedMessage.toObject(FeedMessage.decode(buf), { longs: Number, enums: Number, defaults: false });

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.ZOU_OUT_DIR || path.join(ROOT, 'data');
const LOCAL = process.env.ZOU_LOCAL_DIR || null;

let lastInfo = '';
async function download(url, localName) {
  if (LOCAL) return fs.readFile(path.join(LOCAL, localName));
  const r = await fetch(url, { headers: { 'User-Agent': 'zou-live (+https://github.com)' }, cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  lastInfo = `HTTP ${r.status}, ${r.headers.get('content-type')}, ${r.headers.get('content-encoding')}, ${buf.length} o, début ${buf.subarray(0, 16).toString('hex')} / ${JSON.stringify(buf.subarray(0, 40).toString('latin1'))}`;
  return buf;
}

const active = SOURCES.filter(s => s.enabled);
const out = { updated: Date.now(), status: [], trips: [], vehicles: [], alerts: [] };

for (const [si, s] of active.entries()) {
  const feeds = [
    ['trips', s.tripUrl, 'trips'], ['alerts', s.alertUrl, 'alerts'], ['vehicles', s.vehicleUrl, 'vehicles']
  ];
  for (const [kind, url, suffix] of feeds) {
    if (!url) continue;
    try {
      const msg = decodeFeed(await download(url, `${s.id}-${suffix}.pb`));
      const ents = msg.entity || [];
      if (kind === 'trips') {
        for (const e of ents) {
          const t = e.tripUpdate;
          if (!t || !t.trip || !t.trip.tripId) continue;
          const updates = (t.stopTimeUpdate || []).map(u => {
            const ev = u.departure || u.arrival;
            return [
              u.stopSequence ?? null, u.stopId ?? null,
              ev && ev.delay !== undefined ? ev.delay : null,
              ev && ev.time !== undefined ? ev.time : null,
              u.departure ? 1 : 0, u.scheduleRel === 1 ? 1 : 0
            ];
          });
          out.trips.push([si, t.trip.tripId, t.trip.startDate || null, t.trip.scheduleRel === 3 ? 1 : 0, t.delay ?? 0, updates]);
        }
      } else if (kind === 'vehicles') {
        for (const e of ents) {
          const v = e.vehicle;
          if (!v || !v.position || !v.position.latitude || !v.position.longitude) continue;
          const vid = (v.vehicle && (v.vehicle.id || v.vehicle.label)) || e.id;
          out.vehicles.push([si, v.trip?.tripId ?? null, v.trip?.routeId ?? null, String(vid),
            Math.round(v.position.latitude * 1e5) / 1e5, Math.round(v.position.longitude * 1e5) / 1e5,
            Math.round(v.position.bearing ?? 0), v.timestamp ?? Math.floor(Date.now() / 1000)]);
        }
      } else {
        for (const e of ents) {
          const a = e.alert;
          if (!a) continue;
          const text = ts => (ts && ts.translation && ts.translation[0] ? ts.translation[0].text : '');
          const sel = a.informedEntity || [];
          out.alerts.push([si, a.effect ?? 0, text(a.headerText), text(a.descriptionText),
            [...new Set(sel.map(x => x.routeId).filter(Boolean))],
            [...new Set(sel.map(x => x.stopId).filter(Boolean))],
            [...new Set(sel.map(x => x.trip?.tripId).filter(Boolean))]]);
        }
      }
      out.status.push(`${s.id} ${kind} : ok (${ents.length} entités)`);
    } catch (e) {
      out.status.push(`${s.id} ${kind} : ERREUR ${e.message} [${lastInfo}]`);
      console.error(`[${s.id} ${kind}] ${e.message}`);
    }
  }
}

await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, 'rt.json'), JSON.stringify(out));
console.log(out.status.join('\n'));
console.log(`courses : ${out.trips.length} · véhicules GPS : ${out.vehicles.length} · alertes : ${out.alerts.length}`);
