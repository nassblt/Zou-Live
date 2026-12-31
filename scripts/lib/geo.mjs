// Contours des communes (geo.api.gouv.fr) : téléchargement, simplification, rattachement des arrêts.

export async function fetchCommunes(depts, fetchFn = fetch) {
  const features = [];
  for (const d of depts) {
    const url = `https://geo.api.gouv.fr/departements/${d}/communes?fields=nom,code&geometry=contour&format=geojson`;
    const r = await fetchFn(url);
    if (!r.ok) throw new Error(`geo.api.gouv.fr (${d}) : HTTP ${r.status}`);
    const fc = await r.json();
    features.push(...fc.features);
  }
  return features;
}

// Douglas-Peucker itératif sur une suite de points [x, y]
export function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = perpDist(pts[i], pts[a], pts[b]);
      if (d > max) { max = d; idx = i; }
    }
    if (max > eps) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function perpDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  if (!len) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
}

export function simplifyGeometry(geom, eps) {
  const simp = ring => { const s = rdp(ring, eps); return s.length >= 4 ? s : ring; };
  if (geom.type === 'Polygon') return { type: 'Polygon', coordinates: geom.coordinates.map(simp) };
  if (geom.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: geom.coordinates.map(p => p.map(simp)) };
  return geom;
}

export function roundGeom(geom, digits = 5) {
  const f = v => Math.round(v * 10 ** digits) / 10 ** digits;
  const walk = c => (typeof c[0] === 'number' ? [f(c[0]), f(c[1])] : c.map(walk));
  return { type: geom.type, coordinates: walk(geom.coordinates) };
}

export function polygonsOf(geom) {
  return geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
}

export function bboxOf(geom) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of polygonsOf(geom)) for (const ring of poly) for (const [x, y] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

export function pointInRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInGeom(geom, x, y) {
  for (const poly of polygonsOf(geom)) {
    if (pointInRing(poly[0], x, y) && !poly.slice(1).some(h => pointInRing(h, x, y))) return true;
  }
  return false;
}

// Pour chaque point {lon, lat}, indice de la commune qui le contient ; sinon la plus proche (≤ 1,5 km) ; sinon -1.
export function assignCommunes(points, features) {
  const boxes = features.map(f => bboxOf(f.geometry));
  const centers = boxes.map(b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
  return points.map(p => {
    for (let i = 0; i < features.length; i++) {
      const b = boxes[i];
      if (p.lon < b[0] || p.lon > b[2] || p.lat < b[1] || p.lat > b[3]) continue;
      if (pointInGeom(features[i].geometry, p.lon, p.lat)) return i;
    }
    let best = -1, bestD = 1500;
    const kx = 111320 * Math.cos(p.lat * Math.PI / 180), ky = 110574;
    for (let i = 0; i < features.length; i++) {
      const d = Math.hypot((centers[i][0] - p.lon) * kx, (centers[i][1] - p.lat) * ky);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  });
}
