// Lecture et normalisation des fichiers GTFS (Node.js).
import JSZip from 'jszip';

export function parseCSV(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  if (!text.includes('"')) {
    const lines = text.split(/\r?\n/);
    const head = lines[0].split(',').map(h => h.trim());
    const out = [];
    for (let r = 1; r < lines.length; r++) {
      const line = lines[r];
      if (!line) continue;
      const parts = line.split(',');
      const o = {};
      for (let k = 0; k < head.length; k++) o[head[k]] = parts[k] ?? '';
      out.push(o);
    }
    return out;
  }
  const rows = []; let row = [], field = '', i = 0, q = false; const n = text.length;
  while (i < n) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; rows.push(row); row = [];
    } else field += c;
    i++;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const rr = rows[r];
    if (rr.length === 1 && rr[0] === '') continue;
    const o = {};
    for (let k = 0; k < head.length; k++) o[head[k]] = rr[k] ?? '';
    out.push(o);
  }
  return out;
}

export function hms(s) {
  if (!s) return null;
  const p = String(s).trim().split(':');
  if (p.length < 2) return null;
  return (+p[0]) * 3600 + (+p[1]) * 60 + (+(p[2] || 0));
}

export function normColor(c, def) {
  const h = String(c || '').replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(h) ? h.toUpperCase() : def;
}

// Ouvre un zip GTFS (Buffer) et renvoie les tables utiles sous forme de tableaux d'objets.
export async function readZip(buf) {
  const zip = await JSZip.loadAsync(buf);
  const files = {};
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue;
    const base = f.name.split('/').pop().toLowerCase();
    if (!files[base]) files[base] = f;
  }
  if (!files['stops.txt'] || !files['trips.txt'] || !files['stop_times.txt']) throw new Error('zip GTFS incomplet (stops, trips ou stop_times manquant)');
  const read = async n => files[n] ? parseCSV(await files[n].async('string')) : [];
  const names = ['routes.txt', 'stops.txt', 'trips.txt', 'stop_times.txt', 'calendar.txt', 'calendar_dates.txt', 'shapes.txt'];
  const [routes, stops, trips, stopTimes, calendar, calendarDates, shapes] = await Promise.all(names.map(n => read(n)));
  return { routes, stops, trips, stopTimes, calendar, calendarDates, shapes };
}

// Types GTFS de bus : 3 (bus), 200-299 (autocars), 700-799 (bus régionaux). Les trains (2, 100-199), trams et métros sont exclus.
export function isBusType(t) { return t === 3 || (t >= 200 && t <= 299) || (t >= 700 && t <= 799); }

// Normalise une source : routes, arrêts, formes, services et courses, sans index global.
export function processSource(si, sourceName, T) {
  const busRouteIds = new Set(T.routes.filter(r => isBusType(+r.route_type || 3)).map(r => r.route_id));
  const routes = T.routes.filter(r => busRouteIds.has(r.route_id)).map(r => ({
    id: r.route_id, short: r.route_short_name || r.route_long_name || '?', long: r.route_long_name || r.route_short_name || '',
    color: normColor(r.route_color, '1F6FEB'), text: normColor(r.route_text_color, 'FFFFFF'), type: +r.route_type || 3
  }));
  const stops = new Map();
  for (const s of T.stops) {
    if (!s.stop_lat || !s.stop_lon) continue;
    stops.set(s.stop_id, { id: s.stop_id, name: s.stop_name || s.stop_id, lat: +s.stop_lat, lon: +s.stop_lon });
  }
  // Tracés utilisés par une course de bus uniquement (les tracés ferroviaires sont ignorés)
  const busShapeIds = new Set(T.trips.filter(t => busRouteIds.has(t.route_id)).map(t => t.shape_id).filter(Boolean));
  const shapeGroups = new Map();
  for (const s of T.shapes) {
    if (!busShapeIds.has(s.shape_id)) continue;
    let a = shapeGroups.get(s.shape_id); if (!a) { a = []; shapeGroups.set(s.shape_id, a); }
    a.push([+s.shape_pt_sequence, +s.shape_pt_lat, +s.shape_pt_lon]);
  }
  const shapes = new Map();
  for (const [id, a] of shapeGroups) {
    a.sort((x, y) => x[0] - y[0]);
    shapes.set(id, a.map(x => [x[1], x[2]]));
  }
  const services = new Map();
  let maxEnd = '00000000';
  for (const c of T.calendar) {
    const days = [c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday, c.sunday].map(v => (v === '1' ? 1 : 0));
    services.set(c.service_id, { id: c.service_id, days, start: c.start_date, end: c.end_date, add: [], remove: [] });
    if (c.end_date > maxEnd) maxEnd = c.end_date;
  }
  for (const c of T.calendarDates) {
    let sv = services.get(c.service_id);
    if (!sv) { sv = { id: c.service_id, days: [0, 0, 0, 0, 0, 0, 0], start: '00000000', end: '00000000', add: [], remove: [] }; services.set(c.service_id, sv); }
    if (+c.exception_type === 1) sv.add.push(c.date); else sv.remove.push(c.date);
    if (c.date > maxEnd) maxEnd = c.date;
  }
  const byTrip = new Map();
  for (const st of T.stopTimes) {
    let a = byTrip.get(st.trip_id); if (!a) { a = []; byTrip.set(st.trip_id, a); }
    a.push(st);
  }
  const trips = [];
  for (const t of T.trips) {
    if (!busRouteIds.has(t.route_id)) continue;
    const rows = byTrip.get(t.trip_id);
    if (!rows || rows.length < 2) continue;
    rows.sort((a, b) => (+a.stop_sequence) - (+b.stop_sequence));
    const stopIds = [], seq = [], arr = [], dep = [];
    let prevDep = null, ok = true;
    for (const r of rows) {
      let a = hms(r.arrival_time), d = hms(r.departure_time);
      if (a == null) a = d ?? prevDep;
      if (d == null) d = a;
      if (a == null) { ok = false; break; }
      stopIds.push(r.stop_id); seq.push(+r.stop_sequence); arr.push(a); dep.push(d); prevDep = d;
    }
    if (!ok) continue;
    trips.push({
      id: t.trip_id, routeId: t.route_id, serviceId: t.service_id, headsign: t.trip_headsign || '',
      dir: +t.direction_id || 0, shapeId: t.shape_id || null, stopIds, seq, arr, dep
    });
  }
  // Arrêts desservis uniquement par des trains : retirés (ils feraient apparaître des communes sans bus)
  const served = new Set(trips.flatMap(t => t.stopIds));
  for (const id of [...stops.keys()]) if (!served.has(id)) stops.delete(id);
  return { si, name: sourceName, routes, stops, shapes, services, trips, maxEnd };
}
