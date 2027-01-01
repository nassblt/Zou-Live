// Le réseau ne garde que les lignes de bus : les lignes ferroviaires (type GTFS 2) et leurs arrêts sont exclus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processSource, isBusType } from '../scripts/lib/gtfs.mjs';

const cal = { service_id: 'S', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1', start_date: '20260101', end_date: '20271231' };
const stop = (id, lat, lon) => ({ stop_id: id, stop_name: id, stop_lat: String(lat), stop_lon: String(lon) });
const st = (trip, stop_id, seq, t) => ({ trip_id: trip, stop_id, stop_sequence: String(seq), arrival_time: t, departure_time: t });

test('types GTFS : bus acceptés, ferroviaires et métros refusés', () => {
  for (const t of [3, 200, 204, 700, 712]) assert.ok(isBusType(t), `type ${t} doit être un bus`);
  for (const t of [0, 1, 2, 100, 109, 400, 900]) assert.ok(!isBusType(t), `type ${t} ne doit pas être un bus`);
});

test('source mixte : seules les lignes de bus, leurs courses et leurs arrêts sont gardés', () => {
  const T = {
    routes: [
      { route_id: 'B', route_short_name: '100', route_long_name: 'Bus', route_color: '00AA00', route_type: '3' },
      { route_id: 'T', route_short_name: 'C1', route_long_name: 'Ferroviaire', route_color: 'FF0000', route_type: '2' }
    ],
    stops: [stop('a', 43.1, 6.1), stop('b', 43.2, 6.2), stop('rail', 43.3, 6.3)],
    shapes: [
      { shape_id: 'sb', shape_pt_sequence: '1', shape_pt_lat: '43.1', shape_pt_lon: '6.1' },
      { shape_id: 'sb', shape_pt_sequence: '2', shape_pt_lat: '43.2', shape_pt_lon: '6.2' },
      { shape_id: 'st', shape_pt_sequence: '1', shape_pt_lat: '43.3', shape_pt_lon: '6.3' },
      { shape_id: 'st', shape_pt_sequence: '2', shape_pt_lat: '43.4', shape_pt_lon: '6.4' }
    ], calendar: [cal], calendarDates: [],
    trips: [{ trip_id: 'tb', route_id: 'B', service_id: 'S', shape_id: 'sb' }, { trip_id: 'tt', route_id: 'T', service_id: 'S', shape_id: 'st' }],
    stopTimes: [st('tb', 'a', 1, '08:00:00'), st('tb', 'b', 2, '08:10:00'), st('tt', 'rail', 1, '09:00:00'), st('tt', 'a', 2, '09:20:00')]
  };
  const P = processSource(0, 'test', T);
  assert.deepEqual(P.routes.map(r => r.short), ['100']);
  assert.deepEqual(P.trips.map(t => t.id), ['tb']);
  assert.deepEqual([...P.stops.keys()].sort(), ['a', 'b']);
  assert.deepEqual([...P.shapes.keys()], ['sb'], 'seul le tracé du bus est gardé');
});
