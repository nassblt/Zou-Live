// Jeu de données de test : deux zips GTFS, un flux GTFS-RT et deux communes.
import JSZip from 'jszip';

export const CALENDAR = 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nSV1,1,1,1,1,1,1,1,20250101,20271231\n';
export const STOPS = 'stop_id,stop_name,stop_lat,stop_lon\nS1,Aix Centre,43.5,5.4\nS2,Mid,43.52,5.42\nS3,Pertuis Centre,43.55,5.45\n';
export const SHAPES = 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh1,43.5,5.4,1\nsh1,43.51,5.41,2\nsh1,43.52,5.42,3\nsh1,43.55,5.45,4\n';

export async function makeZip(files) {
  const z = new JSZip();
  for (const [n, c] of Object.entries(files)) z.file(n, c);
  return z.generateAsync({ type: 'nodebuffer' });
}
export function zouZip(routeId, short, long, color) {
  return {
    'routes.txt': `route_id,route_short_name,route_long_name,route_color,route_type\n${routeId},${short},${long},${color},3\n`,
    'stops.txt': STOPS,
    'trips.txt': `route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n${routeId},SV1,T1,Pertuis,0,sh1\n`,
    'stop_times.txt': 'trip_id,stop_sequence,stop_id,arrival_time,departure_time\nT1,1,S1,00:00:00,00:00:00\nT1,2,S2,00:20:00,00:20:30\nT1,3,S3,00:40:00,00:40:00\n',
    'calendar.txt': CALENDAR,
    'shapes.txt': SHAPES
  };
}
// Communes : A couvre S1 et S2, B couvre S3
export const COMMUNES = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { code: '13001', nom: 'Commune A' }, geometry: { type: 'Polygon', coordinates: [[[5.35, 43.45], [5.43, 43.45], [5.43, 43.53], [5.35, 43.53], [5.35, 43.45]]] } },
    { type: 'Feature', properties: { code: '13002', nom: 'Commune B' }, geometry: { type: 'Polygon', coordinates: [[[5.43, 43.5], [5.5, 43.5], [5.5, 43.6], [5.43, 43.6], [5.43, 43.5]]] } }
  ]
};

// Encodeur protobuf de test
function vb(n) { const o = []; n = Math.floor(n); do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; o.push(b); } while (n); return o; }
export const key = (f, w) => vb(f * 8 + w);
export const fStr = (f, s) => { const b = Buffer.from(s, 'utf8'); return [...key(f, 2), ...vb(b.length), ...b]; };
export const fVar = (f, n) => [...key(f, 0), ...vb(n)];
export const fInt = (f, n) => n < 0 ? [...key(f, 0), ...vbNeg(n)] : fVar(f, n);
export const fMsg = (f, a) => [...key(f, 2), ...vb(a.length), ...a];
export const fF32 = (f, x) => { const b = Buffer.alloc(4); b.writeFloatLE(x, 0); return [...key(f, 5), ...b]; };
function vbNeg(n) { let big = BigInt.asUintN(64, BigInt(n)); const o = []; do { let b = Number(big & 0x7fn); big >>= 7n; if (big > 0n) b |= 0x80; o.push(b); } while (big > 0n); return o; }
// En-tête GTFS-RT obligatoire (version 2.0, timestamp) suivi des entités.
const HEADER = fMsg(1, [...fMsg(1, [...Buffer.from('2.0')]), ...fVar(2, 0), ...fVar(3, 1767225600)]);
export const feed = entities => Buffer.from([...HEADER, ...entities.flat()]);
