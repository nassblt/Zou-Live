// Décodeur protobuf minimal pour GTFS-RT (numéros de champs vérifiés sur gtfs-realtime.proto).
export class PB {
  constructor(b) { this.b = b; this.p = 0; this.end = b.length; }
  need(n) { if (this.p + n > this.end) throw new Error('flux protobuf tronqué'); }
  varint() { let r = 0, m = 1, c; do { this.need(1); c = this.b[this.p++]; r += (c & 0x7f) * m; m *= 128; } while (c & 0x80); return r; }
  int32() { let v = 0, s = 0, c; do { this.need(1); c = this.b[this.p++]; if (s < 32) v |= (c & 0x7f) << s; s += 7; } while (c & 0x80); return v | 0; }
  bytes() { const n = this.varint(); this.need(n); const o = this.b.subarray(this.p, this.p + n); this.p += n; return o; }
  f32() { this.need(4); const v = new DataView(this.b.buffer, this.b.byteOffset + this.p, 4).getFloat32(0, true); this.p += 4; return v; }
  skip(wt) {
    if (wt === 0) this.varint();
    else if (wt === 1) { this.need(8); this.p += 8; }
    else if (wt === 2) this.p += this.varint();
    else if (wt === 5) { this.need(4); this.p += 4; }
    else throw new Error('type de champ protobuf inconnu : ' + wt);
  }
}
const UTF8 = new TextDecoder('utf-8');
export function decodeMsg(b, schema) {
  const r = new PB(b), out = {};
  while (r.p < r.end) {
    const key = r.varint(), fn = Math.floor(key / 8), wt = key & 7;
    const f = schema[fn];
    if (!f) { r.skip(wt); continue; }
    let v;
    switch (f.t) {
      case 'msg': v = decodeMsg(r.bytes(), f.s); break;
      case 'str': v = UTF8.decode(r.bytes()); break;
      case 'i32': v = r.int32(); break;
      case 'u64': v = r.varint(); break;
      case 'f32': v = r.f32(); break;
      default: r.skip(wt); continue;
    }
    if (f.rep) (out[f.n] ||= []).push(v); else out[f.n] = v;
  }
  return out;
}
const S = {};
S.TD = { 1: { n: 'tripId', t: 'str' }, 2: { n: 'startTime', t: 'str' }, 3: { n: 'startDate', t: 'str' }, 4: { n: 'scheduleRel', t: 'i32' }, 5: { n: 'routeId', t: 'str' }, 6: { n: 'directionId', t: 'u64' } };
S.VD = { 1: { n: 'id', t: 'str' }, 2: { n: 'label', t: 'str' } };
S.STE = { 1: { n: 'delay', t: 'i32' }, 2: { n: 'time', t: 'u64' } };
S.STU = { 1: { n: 'stopSequence', t: 'u64' }, 2: { n: 'arrival', t: 'msg', s: S.STE }, 3: { n: 'departure', t: 'msg', s: S.STE }, 4: { n: 'stopId', t: 'str' }, 5: { n: 'scheduleRel', t: 'i32' } };
S.TU = { 1: { n: 'trip', t: 'msg', s: S.TD }, 2: { n: 'stopTimeUpdate', t: 'msg', rep: true, s: S.STU }, 3: { n: 'vehicle', t: 'msg', s: S.VD }, 4: { n: 'timestamp', t: 'u64' }, 5: { n: 'delay', t: 'i32' } };
S.POS = { 1: { n: 'latitude', t: 'f32' }, 2: { n: 'longitude', t: 'f32' }, 3: { n: 'bearing', t: 'f32' } };
S.VP = { 1: { n: 'trip', t: 'msg', s: S.TD }, 2: { n: 'position', t: 'msg', s: S.POS }, 5: { n: 'timestamp', t: 'u64' }, 7: { n: 'stopId', t: 'str' }, 8: { n: 'vehicle', t: 'msg', s: S.VD } };
S.TRANS = { 1: { n: 'text', t: 'str' }, 2: { n: 'language', t: 'str' } };
S.TS = { 1: { n: 'translation', t: 'msg', rep: true, s: S.TRANS } };
S.TR = { 1: { n: 'start', t: 'u64' }, 2: { n: 'end', t: 'u64' } };
S.ES = { 1: { n: 'agency', t: 'str' }, 2: { n: 'routeId', t: 'str' }, 3: { n: 'routeType', t: 'i32' }, 4: { n: 'trip', t: 'msg', s: S.TD }, 5: { n: 'stopId', t: 'str' } };
S.AL = { 1: { n: 'activePeriod', t: 'msg', rep: true, s: S.TR }, 5: { n: 'informedEntity', t: 'msg', rep: true, s: S.ES }, 6: { n: 'cause', t: 'i32' }, 7: { n: 'effect', t: 'i32' }, 8: { n: 'url', t: 'msg', s: S.TS }, 10: { n: 'headerText', t: 'msg', s: S.TS }, 11: { n: 'descriptionText', t: 'msg', s: S.TS } };
S.ENT = { 1: { n: 'id', t: 'str' }, 3: { n: 'tripUpdate', t: 'msg', s: S.TU }, 4: { n: 'vehicle', t: 'msg', s: S.VP }, 5: { n: 'alert', t: 'msg', s: S.AL } };
S.FEED = { 1: { n: 'header', t: 'msg', s: { 3: { n: 'timestamp', t: 'u64' } } }, 2: { n: 'entity', t: 'msg', rep: true, s: S.ENT } };
export const FEED = S.FEED;
