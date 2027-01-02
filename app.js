// Interface : carte 3D (MapLibre), bus posés sur la route et orientés selon leur cap,
// communes cliquables, mode « suivre ce bus » depuis l'arrière, panneau d'information.
import { fleetOf } from './fleet.mjs';
import { drawTopSprite, drawLabelSprite, topSpriteSize, busSideSvg } from './busart.mjs';
import * as THREE from './vendor/three/three.module.js';
import { busBodyGeometry, lineSignTexture, lineSignGeometry } from './bus3d.mjs';
import { createModel, applyRT, computeVehicles, vehicleLatLon, gpsOffset, communeDepartures, communeRoutes, communeAlerts, pointInCommune, departuresAt, hhmm, midnightEpoch, ymdOf, geomOf, routeTimetable } from './core.mjs';
import { planTimeline } from './planner.mjs';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COMPUTE_MS = 2000, FRAME_MS = 100, AHEAD_MS = 1500;
const RT_STALE_MS = 25 * 60 * 1000;   // temps réel considéré ancien au-delà de 25 min (passages toutes les 10 min)
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const EMPTY = { type: 'FeatureCollection', features: [] };
// Texte d'alerte : entités HTML décodées (&nbsp;, &eacute;…), balises retirées, espaces normalisés
function plain(s) {
  if (!s) return '';
  const t = document.createElement('textarea');
  t.innerHTML = String(s).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ');
  return t.value.replace(/\s+/g, ' ').trim();
}

const state = {
  m: null, geo: null, map: null, ready: false,
  vehicles: [], vehById: new Map(), anim: new Map(), ids: new Map(), nextId: 1,
  panel: null, rtUpdated: 0, rtErr: null, follow: null
};

async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.json();
}
// Temps réel : fichier brut de la branche « data » (mis à jour à chaque passage, sans déploiement),
// avec repli sur le fichier du site. Le paramètre t= évite le cache.
const RT_URLS = ['https://raw.githubusercontent.com/nassblt/Zou-Live/data/rt.json', 'data/rt.json'];
async function loadRT() {
  let lastErr = null;
  for (const base of RT_URLS) {
    try {
      const rt = await getJSON(`${base}?t=${Date.now()}`);
      applyRT(state.m, rt);
      state.rtUpdated = rt.updated; state.rtErr = null;
      return;
    } catch (e) { lastErr = e; }
  }
  state.rtErr = lastErr ? lastErr.message : 'temps réel indisponible';
}

// ---------- Géométrie ----------
const ll = p => [p[1], p[0]];                      // [lat, lon] -> [lon, lat] (GeoJSON)
function lineFeature(pts, props) {
  return { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: pts.map(ll) } };
}
function bboxOf(geo) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const eat = c => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(eat); };
  for (const f of geo.features) eat(f.geometry.coordinates);
  return [[w, s], [e, n]];
}
function bearingDeg(a, b) { // a, b = [lat, lon]
  const p1 = a[0] * Math.PI / 180, p2 = b[0] * Math.PI / 180, dl = (b[1] - a[1]) * Math.PI / 180;
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function turnTo(h, target, k) { const d = ((target - h + 540) % 360) - 180; return (h + d * k + 360) % 360; }
function moved(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > 1e-7; }
const clamp01 = x => Math.min(1, Math.max(0, x));

// ---------- Données de carte ----------
function overviewData() {
  const m = state.m, feats = [], seen = new Set();
  m.routes.forEach((route, ri) => {
    for (const t of (m.routeTrips[ri] || [])) {
      if (t.shapeIdx < 0 || seen.has(ri + ':' + t.shapeIdx)) continue;
      seen.add(ri + ':' + t.shapeIdx);
      feats.push(lineFeature(m.shapes[t.shapeIdx], { ri, c: '#' + route.color }));
    }
  });
  return { type: 'FeatureCollection', features: feats };
}
function stopsData() {
  const m = state.m, feats = [];
  m.stops.forEach(s => {
    if (!m.stopTrips[s.i].length) return;
    feats.push({ type: 'Feature', properties: { si: s.i, name: s.name }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } });
  });
  return { type: 'FeatureCollection', features: feats };
}

// Sprites générés à la demande : un par type de bus (et électrique / GPS), un par ligne pour l'étiquette
function ensureBusImage(body, electric, real) {
  const id = `bus-${body}-${electric ? 'e' : 'c'}-${real ? 'g' : 'x'}`;
  if (!state.map.hasImage(id)) {
    const { w, h } = topSpriteSize(body);
    const cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h * 2;
    const ctx = cv.getContext('2d');
    drawTopSprite(ctx, body, electric, real);
    state.map.addImage(id, ctx.getImageData(0, 0, cv.width, cv.height), { pixelRatio: 2 });
  }
  return id;
}
// Motifs de façade (fenêtres) : maison / immeuble, répétés sur les murs des bâtiments
function addFacadeImages() {
  const paint = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d'); draw(c); return c.getImageData(0, 0, w, h); };
  state.map.addImage('facade-house', paint(32, 32, c => {
    c.fillStyle = '#e6dfd2'; c.fillRect(0, 0, 32, 32);
    c.fillStyle = '#4a5866'; for (const [x, y] of [[4, 4], [18, 4], [4, 18], [18, 18]]) c.fillRect(x, y, 10, 9);
    c.fillStyle = '#cfc6b6'; c.fillRect(0, 15, 32, 1); c.fillRect(0, 31, 32, 1);
  }));
  state.map.addImage('facade-glass', paint(24, 24, c => {
    c.fillStyle = '#7f95aa'; c.fillRect(0, 0, 24, 24);
    c.fillStyle = '#5d7389'; c.fillRect(1, 1, 10, 10); c.fillRect(13, 13, 10, 10);
    c.fillStyle = '#dbe6ef'; c.fillRect(0, 0, 24, 1); c.fillRect(0, 12, 24, 1); c.fillRect(0, 0, 1, 24); c.fillRect(12, 0, 1, 24);
  }));
}
// Panneau d'arrêt : pylône gris et pastille bleue au logo de bus (dessin à l'échelle 2)
function drawStopSign() {
  const cv = document.createElement('canvas'); cv.width = 80; cv.height = 104;
  const ctx = cv.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = '#6b7280'; ctx.fillRect(19, 27, 2, 24);                       // pylône
  ctx.beginPath(); ctx.roundRect(5, 2, 30, 26, 6);
  ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#1d5fb8'; ctx.stroke();   // panneau
  ctx.beginPath(); ctx.roundRect(11, 7, 18, 12, 3); ctx.fillStyle = '#1d5fb8'; ctx.fill();               // caisse du bus
  ctx.fillStyle = '#ffffff'; ctx.fillRect(13, 9, 6, 5); ctx.fillRect(21, 9, 6, 5);                         // vitres
  ctx.fillStyle = '#1d5fb8'; ctx.fillRect(11, 17, 3, 2.5); ctx.fillRect(26, 17, 3, 2.5);                  // roues
  return ctx.getImageData(0, 0, cv.width, cv.height);
}
function ensureLabelImage(ri) {
  const id = `lbl-${ri}`;
  if (!state.map.hasImage(id)) {
    const r = state.m.routes[ri];
    const cv = document.createElement('canvas'); cv.width = 88; cv.height = 36;
    const ctx = cv.getContext('2d');
    drawLabelSprite(ctx, r.short, '#' + r.color, '#' + r.text);
    state.map.addImage(id, ctx.getImageData(0, 0, cv.width, cv.height), { pixelRatio: 2 });
  }
  return id;
}

// ---------- Carte ----------
// Fond de carte : plan vectoriel (rues, noms, parcs), sans clé. Repli sur un fond uni si indisponible.
const BASEMAP_URL = 'https://tiles.openfreemap.org/styles/liberty';
const FALLBACK_STYLE = { version: 8, sources: {}, layers: [{ id: 'fond', type: 'background', paint: { 'background-color': '#e9eef3' } }] };
function initMap() {
  const q = new URLSearchParams(location.search);
  fetch(BASEMAP_URL)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .catch(err => { console.error('fond de carte indisponible :', err); return null; })
    .then(base => createMap(base || FALLBACK_STYLE, !!base, q));
}
function createMap(style, hasBase, q) {
  // Vue initiale : lien direct (?lat&lng&zoom) ou étendue du réseau
  const start = q.get('lat') && q.get('lng')
    ? { center: [+q.get('lng'), +q.get('lat')], zoom: +(q.get('zoom') || 17) }
    : { bounds: bboxOf(state.geo), fitBoundsOptions: { padding: 24 } };
  const map = new maplibregl.Map({
    container: 'map', style, ...start,
    pitch: +(q.get('pitch') || 0), bearing: +(q.get('bearing') || 0), maxPitch: 75,
    attributionControl: { compact: true }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  state.map = map;
  state.hasBase = hasBase;
  map.on('error', e => console.error('carte :', e && e.error ? e.error.message : e));
  map.on('styleimagemissing', e => console.error('image absente :', e.id));
  map.on('load', () => {
    state.baseIds = map.getStyle().layers.map(l => l.id);
    setupLayers();
    setMapMode(hasBase ? 'plan' : 'sat');
    bindMapEvents();
    state.ready = true;
  });
}
// Plan (fond vectoriel) ou satellite : le satellite remplace le fond, nos couches restent visibles
function setMapMode(mode) {
  const map = state.map;
  state.mode = mode;
  const sat = mode === 'sat';
  (state.baseIds || []).forEach(id => map.setLayoutProperty(id, 'visibility', sat ? 'none' : 'visible'));
  ['satellite', 'places'].forEach(id => map.setLayoutProperty(id, 'visibility', sat ? 'visible' : 'none'));
  $('mapMode').textContent = sat ? 'Plan' : 'Satellite';
  $('mapMode').hidden = !state.hasBase;
}
function setupLayers() {
  const map = state.map;
  const firstBase = state.baseIds && state.baseIds.length ? state.baseIds[0] : undefined;
  map.addSource('satellite', { type: 'raster', tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19, attribution: 'Imagerie © Esri, Maxar, Earthstar' });
  map.addSource('places', { type: 'raster', tiles: [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19 });
  map.addLayer({ id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' } }, firstBase);
  map.addLayer({ id: 'places', type: 'raster', source: 'places', layout: { visibility: 'none' } }, firstBase);
  // Bâtiments en 3D avec façades : fenêtres dessinées (motifs intégrés à la carte), hauteurs des tuiles OpenMapTiles
  const vecSrc = Object.keys(map.getStyle().sources).find(k => map.getStyle().sources[k].type === 'vector');
  if (vecSrc) {
    addFacadeImages();
    const tall = ['>=', ['get', 'render_height'], 18];
    const bldg = (id, filter, pattern) => map.addLayer({
      id, type: 'fill-extrusion', source: vecSrc, 'source-layer': 'building', minzoom: 14, filter,
      paint: {
        'fill-extrusion-pattern': pattern,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 7],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 1
      }
    });
    bldg('buildings-low', ['any', ['!', ['has', 'render_height']], ['<', ['get', 'render_height'], 18]], 'facade-house');
    bldg('buildings-tall', ['all', ['has', 'render_height'], tall], 'facade-glass');
  }
  map.addSource('communes', { type: 'geojson', data: state.geo });
  map.addSource('commune-hi', { type: 'geojson', data: EMPTY });
  map.addSource('overview', { type: 'geojson', data: overviewData() });
  map.addSource('stops', { type: 'geojson', data: stopsData(), attribution: 'Horaires : Région Sud (ZOU!) · Positions GPS : My Bus Finder' });
  map.addSource('route-hi', { type: 'geojson', data: EMPTY });
  map.addSource('route-stops', { type: 'geojson', data: EMPTY });
  map.addSource('stop-hi', { type: 'geojson', data: EMPTY });
  map.addSource('buses', { type: 'geojson', data: EMPTY });
  map.addSource('plan', { type: 'geojson', data: EMPTY });
  map.addSource('plan-pts', { type: 'geojson', data: EMPTY });
  const round = { 'line-join': 'round', 'line-cap': 'round' };

  map.addLayer({ id: 'communes', type: 'fill', source: 'communes', paint: { 'fill-color': '#000000', 'fill-opacity': 0.01 } });
  map.addLayer({ id: 'commune-hi', type: 'fill', source: 'commune-hi', paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.14 } });
  map.addLayer({ id: 'overview-casing', type: 'line', source: 'overview', layout: round, paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.6 } });
  map.addLayer({ id: 'overview', type: 'line', source: 'overview', layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': 3, 'line-opacity': 0.95 } });
  map.addLayer({ id: 'route-hi', type: 'line', source: 'route-hi', layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': 6, 'line-opacity': 0.95 } });
  ['overview-casing', 'overview', 'stops'].forEach(id => map.setLayoutProperty(id, 'visibility', 'none'));
  // Arrêt : petit panneau à partir du zoom 14 (point blanc en dessous)
  map.addImage('stop-sign', drawStopSign(), { pixelRatio: 2 });
  map.addLayer({ id: 'stops', type: 'circle', source: 'stops', minzoom: 13, maxzoom: 14, paint: { 'circle-radius': 3.5, 'circle-color': '#ffffff', 'circle-stroke-color': '#1f2937', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'route-stops', type: 'circle', source: 'route-stops', paint: { 'circle-radius': 4.8, 'circle-color': '#ffffff', 'circle-stroke-color': '#1f2937', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'stop-hi', type: 'circle', source: 'stop-hi', paint: { 'circle-radius': 10, 'circle-color': '#2563eb', 'circle-opacity': 0.35, 'circle-stroke-color': '#2563eb', 'circle-stroke-width': 2.5 } });
  // Itinéraire choisi : bus en couleur de ligne, marche en pointillés
  map.addLayer({ id: 'plan-casing', type: 'line', source: 'plan', filter: ['!=', ['get', 'w'], 1], layout: round, paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 } });
  map.addLayer({ id: 'plan-bus', type: 'line', source: 'plan', filter: ['!=', ['get', 'w'], 1], layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': 6, 'line-opacity': 0.95 } });
  map.addLayer({ id: 'plan-walk', type: 'line', source: 'plan', filter: ['==', ['get', 'w'], 1], layout: round, paint: { 'line-color': '#1f2937', 'line-width': 3, 'line-dasharray': [1, 1.4] } });
  map.addLayer({ id: 'plan-pts', type: 'circle', source: 'plan-pts', paint: { 'circle-radius': ['match', ['get', 'k'], 'C', 5, 7], 'circle-color': ['match', ['get', 'k'], 'A', '#16a34a', 'B', '#dc2626', '#ffffff'], 'circle-stroke-color': '#1f2937', 'circle-stroke-width': 2 } });
  // Bus : sprite de dessus posé sur la chaussée (pitch « map »), tourné selon le cap
  // À faible zoom, chaque bus est un point de la couleur de sa ligne (visible sur la vue d'ensemble)
  map.addLayer({
    id: 'bus-dots', type: 'circle', source: 'buses', filter: ['==', ['get', 't'], 'b'], maxzoom: 12,
    paint: {
      'circle-color': ['get', 'c'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.5, 10, 4.5, 12, 6],
      'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5
    }
  });
  map.addLayer({
    id: 'buses', type: 'symbol', source: 'buses', filter: ['==', ['get', 't'], 'b'], minzoom: 11.5,
    layout: {
      'icon-image': ['get', 'img'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.1, 13, 0.16, 15, 0.3, 17, 0.5, 19, 0.9],
      'icon-rotate': ['get', 'hd'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map',
      'icon-allow-overlap': true, 'icon-ignore-placement': true
    }
  });
  map.addLayer({
    id: 'stop-icons', type: 'symbol', source: 'stops', minzoom: 14,
    layout: {
      'icon-image': 'stop-sign', 'icon-anchor': 'bottom', 'icon-allow-overlap': false, 'icon-padding': 2,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 16, 0.6, 18, 0.8],
      'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport'
    }
  });
  // Maquette 3D des bus, quand la carte est inclinée (couche personnalisée, voir busModelLayer)
  map.addLayer(busModelLayer());
  // Étiquette de ligne, lisible et toujours droite, sous le bus
  map.addLayer({
    id: 'bus-labels', type: 'symbol', source: 'buses', filter: ['==', ['get', 't'], 'l'], minzoom: 12,
    layout: {
      'icon-image': ['get', 'img'], 'icon-size': 1, 'icon-anchor': 'top',
      'icon-offset': [0, 16],
      'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport',
      'icon-allow-overlap': true, 'icon-ignore-placement': true
    }
  });
}
function bindMapEvents() {
  const map = state.map;
  const hitLayers = ['buses', 'bus-dots', 'route-stops', 'stop-icons', 'stops', 'overview', 'communes'];
  map.on('pitch', syncBusView);
  map.on('zoom', syncBusView);
  syncBusView();
  map.on('click', e => {
    if (Date.now() - (state.eatClickAt || 0) < 700) return;   // clic pour réduire le panneau : on ignore
    const hit = layer => map.queryRenderedFeatures(e.point, { layers: [layer] })[0];
    const near = nearestBus(e.point); if (near) return openBus(near);
    const bus = hit('buses') || hit('bus-dots'); if (bus) return openBus(bus.properties.key);
    const rs = hit('route-stops') || hit('stop-icons') || hit('stops'); if (rs) return openStop(+rs.properties.si);
    const ov = hit('overview'); if (ov) return drawRoute(ov.properties.ri);
    const cm = hit('communes'); if (cm) return openCommune(cm.properties.i);
  });
  map.on('mousemove', e => {
    const any = map.queryRenderedFeatures(e.point, { layers: hitLayers.filter(l => map.getLayer(l)) });
    map.getCanvas().style.cursor = any.length ? 'pointer' : '';
  });
  // Un glisser de l'utilisateur arrête le suivi ; les déplacements automatiques ne le font pas
  map.on('dragstart', e => { if (e.originalEvent && state.follow) stopFollow(); });
  $('mapMode').addEventListener('click', () => setMapMode(state.mode === 'sat' ? 'plan' : 'sat'));
}

// Dessin de la ligne sélectionnée (tracé en couleur et arrêts)
function drawRoute(ri) {
  if (ri === null || ri === undefined) {
    state.map.getSource('route-hi').setData(EMPTY);
    state.map.getSource('route-stops').setData(EMPTY);
    state.map.getSource('stop-hi').setData(EMPTY);
    return;
  }
  state.map.getSource('stop-hi').setData(EMPTY);
  const m = state.m, route = m.routes[ri];
  const shapes = new Set(); let rep = null;
  for (const t of (m.routeTrips[ri] || [])) { if (t.shapeIdx >= 0) shapes.add(t.shapeIdx); if (!rep || t.st.length > rep.st.length) rep = t; }
  const lines = [...shapes].map(sh => lineFeature(m.shapes[sh], { c: '#' + route.color }));
  const stops = rep ? rep.st.map(si => ({ type: 'Feature', properties: { si, name: m.stops[si].name }, geometry: { type: 'Point', coordinates: [m.stops[si].lon, m.stops[si].lat] } })) : [];
  state.map.getSource('route-hi').setData({ type: 'FeatureCollection', features: lines });
  state.map.getSource('route-stops').setData({ type: 'FeatureCollection', features: stops });
  const pts = lines.flatMap(f => f.geometry.coordinates);
  if (pts.length) {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of pts) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    const narrow = matchMedia('(max-width:600px)').matches;
    state.map.fitBounds([[w, s], [e, n]], { padding: { top: 70, bottom: 70, left: narrow ? 40 : 430, right: 40 }, maxZoom: 14, duration: 600 });
  }
}
// Arrêt choisi dans le tableau d'une ligne : repère sur la carte, vue centrée dessus
function focusStop(si) {
  const s = state.m.stops[si];
  state.map.getSource('stop-hi').setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { si }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }] });
  const narrow = matchMedia('(max-width:600px)').matches;
  state.map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(state.map.getZoom(), 16), duration: 800, padding: { top: 70, bottom: 70, left: narrow ? 40 : 430, right: 40 } });
}
function setHi(c) {
  const feat = c === null || c === undefined ? null : state.geo.features.find(f => f.properties.i === c);
  state.map.getSource('commune-hi').setData(feat ? { type: 'FeatureCollection', features: [feat] } : EMPTY);
}

// ---------- Vue : bus suivi depuis l'arrière ----------
function toggleFollow(key) {
  if (state.follow === key) return stopFollow();
  state.follow = key;
  state.map.easeTo({ pitch: 62, zoom: 17, duration: 700 });
  renderPanel();
}
function stopFollow() {
  state.follow = null;
  if (state.panel && state.panel.type === 'bus') renderPanel();
}

// ---------- Animation des bus (chaque image) ----------
function updateBuses() {
  const now = Date.now(), seen = new Set();
  for (const v of state.vehicles) {
    seen.add(v.key);
    const to = [v.lat, v.lon];
    let a = state.anim.get(v.key);
    if (!a) { a = { from: to, to, t0: now, cur: to, heading: 0, fresh: true, last: null, v }; state.anim.set(v.key, a); }
    else { a.from = a.cur || a.to; a.to = to; a.t0 = now; a.v = v; }
    // Bus GPS sur son tracé : on garde l'écart avec la position théorique et on le fait glisser vers la nouvelle mesure
    const off = gpsOffset(state.m, v);
    if (off) { a.offFrom = a.offTo || off; a.offTo = off; a.along = true; }
    else { a.along = false; a.offFrom = a.offTo = null; }
  }
  for (const k of state.anim.keys()) if (!seen.has(k)) { state.anim.delete(k); state.ids.delete(k); }
}
// Identifiant numérique stable par véhicule
function idOf(key) {
  if (!state.ids.has(key)) state.ids.set(key, state.nextId++);
  return state.ids.get(key);
}
// Vue inclinée : maquette 3D des bus ; vue de dessus : sprite plat (le tracé reste le même)
function syncBusView() {
  const map = state.map;
  if (!map || !map.getLayer('buses')) return;
  state.tilt3d = map.getPitch() >= 20 && map.getZoom() >= 14;
  map.setLayoutProperty('buses', 'visibility', state.tilt3d ? 'none' : 'visible');
  map.triggerRepaint();
}
// Bus le plus proche d'un clic en vue inclinée (la maquette n'est pas une couche cliquable)
function nearestBus(point) {
  if (!state.tilt3d || !state.bus3dList) return null;
  let best = null, bd = 60;
  for (const b of state.bus3dList) {
    const q = state.map.project([b.lon, b.lat]), d = Math.hypot(q.x - point.x, q.y - point.y);
    if (d < bd) { bd = d; best = b.key; }
  }
  return best;
}
// Couche personnalisée : chaque maquette est placée en Mercator, multiplication faite en double précision
let BUS_GEO = null, BUS_SIGN = null;
const signMats = new Map();
function busModelLayer() {
  return {
    id: 'bus-models', type: 'custom', renderingMode: '3d',
    onAdd(map, gl) {
      this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      this.renderer.autoClear = false;
      this.scene = new THREE.Scene();
      this.scene.matrixWorldAutoUpdate = false;
      this.camera = new THREE.Camera();
      // Double face : la matrice Mercator retourne l'ordre des faces ; le volume reste fermé, rien ne disparaît
      this.bodyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
      this.items = new Map();
    },
    render(gl, matrix) {
      if (!state.tilt3d || !state.bus3dList) return;
      if (!BUS_GEO) { BUS_GEO = busBodyGeometry(false); BUS_SIGN = lineSignGeometry(); }
      const cam = new THREE.Matrix4().fromArray(matrix);
      const T = new THREE.Matrix4(), S = new THREE.Matrix4(), R = new THREE.Matrix4(), M = new THREE.Matrix4(), P = new THREE.Matrix4();
      const seen = new Set();
      for (const b of state.bus3dList) {
        seen.add(b.key);
        let it = this.items.get(b.key);
        if (!it) {
          if (!signMats.has(b.short)) signMats.set(b.short, new THREE.MeshBasicMaterial({ map: lineSignTexture(b.short, '#' + b.color), side: THREE.DoubleSide }));
          it = { body: new THREE.Mesh(BUS_GEO, this.bodyMat), sign: new THREE.Mesh(BUS_SIGN, signMats.get(b.short)) };
          for (const o of [it.body, it.sign]) { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; this.scene.add(o); }
          this.items.set(b.key, it);
        }
        // Position au sol, cap, échelle mètres → Mercator (y vers le sud, comme la carte)
        const mc = maplibregl.MercatorCoordinate.fromLngLat([b.lon, b.lat], 0), sc = mc.meterInMercatorCoordinateUnits();
        T.makeTranslation(mc.x, mc.y, mc.z); S.makeScale(sc, -sc, sc); R.makeRotationZ(-b.hd * Math.PI / 180);
        M.multiplyMatrices(T, S).multiply(R);
        P.multiplyMatrices(cam, M);
        it.body.matrixWorld.copy(P); it.sign.matrixWorld.copy(P);
      }
      for (const [k, it] of this.items) if (!seen.has(k)) { this.scene.remove(it.body, it.sign); this.items.delete(k); }
      this.renderer.resetState();
      this.renderer.render(this.scene, this.camera);
    },
    onRemove() { this.renderer.dispose(); }
  };
}
function frame() {
  if (!state.ready) return;
  const now = Date.now(), feats = [], list3d = [];
  for (const [key, a] of state.anim) {
    const v = a.v, route = state.m.routes[v.routeIdx];
    const fl = fleetOf(route && route.short);
    const scripted = !v.real && v.trip;
    // Position : estimée sur le tracé de la route à cet instant, ou GPS interpolé entre deux mesures
    let p = scripted ? vehicleLatLon(state.m, v, now) : null;
    if (!p && a.along) {
      // GPS sur le tracé : position théorique à cet instant + écart mesuré (qui glisse vers la dernière mesure)
      const base = vehicleLatLon(state.m, v, now);
      if (base) {
        const f = clamp01((now - a.t0) / COMPUTE_MS);
        const dLat = a.offFrom[0] + (a.offTo[0] - a.offFrom[0]) * f, dLon = a.offFrom[1] + (a.offTo[1] - a.offFrom[1]) * f;
        p = [base[0] + dLat, base[1] + dLon];
      }
    }
    if (!p) { const f = clamp01((now - a.t0) / COMPUTE_MS); p = [a.from[0] + (a.to[0] - a.from[0]) * f, a.from[1] + (a.to[1] - a.from[1]) * f]; }
    // Cap : direction du tracé un peu plus loin, ou déplacement réel pour le GPS
    let target = null;
    if (scripted || (a.along && v.trip)) { const ahead = vehicleLatLon(state.m, v, now + AHEAD_MS); if (ahead && moved(p, ahead)) target = bearingDeg(p, ahead); }
    else if (a.last && moved(a.last, p)) target = bearingDeg(a.last, p);
    if (target !== null) { a.heading = a.fresh ? target : turnTo(a.heading, target, 0.3); a.fresh = false; }
    a.last = p; a.cur = p;
    const c = [p[1], p[0]];
    const id = idOf(key);
    list3d.push({ key, lat: p[0], lon: p[1], hd: a.heading, short: route.short, color: route.color, electric: fl.electric });
    feats.push({ type: 'Feature', id: id * 2, properties: { t: 'b', key, img: ensureBusImage(fl.body, fl.electric, v.real), hd: a.heading, c: '#' + route.color }, geometry: { type: 'Point', coordinates: c } });
    feats.push({ type: 'Feature', id: id * 2 + 1, properties: { t: 'l', key, img: ensureLabelImage(v.routeIdx), hd: 0 }, geometry: { type: 'Point', coordinates: c } });
  }
  state.map.getSource('buses').setData({ type: 'FeatureCollection', features: feats });
  state.bus3dList = list3d;
  if (state.tilt3d) state.map.triggerRepaint();
  if (state.follow) {
    const a = state.anim.get(state.follow);
    if (!a) { state.follow = null; if (state.panel && state.panel.type === 'bus') renderPanel(); }
    else state.map.jumpTo({ center: [a.cur[1], a.cur[0]], bearing: a.heading, pitch: Math.max(state.map.getPitch(), 62), zoom: Math.max(state.map.getZoom(), 17) });
  }
}

// ---------- Panneau ----------
function openCommune(c) {
  setHi(c);
  drawRoute(null);
  state.panel = { type: 'commune', c };
  renderPanel(); $('panel').classList.add('show');
}
function openBus(key) {
  state.panel = { type: 'bus', key };
  renderPanel(); $('panel').classList.add('show');
}
function openStop(si) {
  state.panel = { type: 'stop', si };
  renderPanel(); $('panel').classList.add('show');
}
function closePanel() {
  state.panel = null; setHi(null); drawRoute(null); stopFollow();
  $('panel').classList.remove('show');
}
function delayTxt(delay, live = true) {
  if (!live) return '<span class="muted">théorique</span>';
  if (Math.abs(delay) < 60) return '<span class="ok">à l’heure</span>';
  const m = Math.round(delay / 60);
  return delay > 0 ? `<span class="late">+${m} min</span>` : `<span class="early">${m} min</span>`;
}
function badge(route) {
  return `<span class="badge" style="background:#${route.color};color:#${route.text}">${esc(route.short)}</span>`;
}
function renderPanel() {
  const p = state.panel; if (!p) return;
  const m = state.m, now = Date.now();
  let html = '';
  if (p.type === 'commune') {
    const com = m.communes[p.c];
    const routes = communeRoutes(m, p.c).map(r => m.routes[r]);
    const buses = state.vehicles.filter(v => pointInCommune(m, p.c, v.lon, v.lat));
    const deps = communeDepartures(m, p.c, now, 60 * 60e3);
    const alerts = communeAlerts(m, p.c);
    const busRows = buses.slice(0, 30).map(v => {
      const r = m.routes[v.routeIdx];
      const head = v.trip ? v.trip.headsign : r.long;
      return `<li data-bus="${esc(v.key)}" class="row-btn">${badge(r)}<span class="grow">${esc(head)}</span>${delayTxt(v.delay, !!v.trip)}<span class="muted small">${v.real ? 'GPS' : 'estimé'}</span></li>`;
    }).join('');
    const depRows = deps.slice(0, 40).map(d => {
      const r = m.routes[d.trip.r];
      return `<li><span class="t">${hhmm(d.t)}</span>${badge(r)}<span class="grow">${esc(m.stops[d.si].name)}</span>${delayTxt(d.delay, d.live)}</li>`;
    }).join('');
    const alertRows = alerts.map(a => { const h = plain(a.header), d = plain(a.desc); return `<li class="alert"><b>${esc(h || 'Information trafic')}</b>${d ? `<br><span class="muted small">${esc(d)}</span>` : ''}</li>`; }).join('');
    html = `
      <div class="head"><h3>${esc(com.nom)}</h3><span class="muted small">${esc(com.code)}</span></div>
      <div class="lines">${routes.map(r => `<button class="linebtn" data-route="${r.i}">${badge(r)}</button>`).join('') || '<span class="muted">Aucune ligne desservie.</span>'}</div>
      ${alertRows ? `<h4>Alertes</h4><ul class="list">${alertRows}</ul>` : ''}
      <h4>Bus dans la commune maintenant (${buses.length})</h4>
      <ul class="list">${busRows || '<li class="muted">Aucun bus en service dans la commune en ce moment.</li>'}</ul>
      <h4>Passages dans la commune, 60 prochaines minutes (${deps.length})</h4>
      <ul class="list">${depRows || '<li class="muted">Aucun passage prévu dans l’heure.</li>'}</ul>`;
  } else if (p.type === 'bus') {
    const v = state.vehById.get(p.key);
    if (!v) { html = '<p class="muted">Ce véhicule n’est plus en service.</p>'; }
    else {
      const r = m.routes[v.routeIdx];
      const fl = fleetOf(r && r.short);
      let next = '';
      if (v.trip) {
        const rows = [];
        for (let k = Math.min(v.nextIdx, v.trip.st.length - 1); k < v.trip.st.length && rows.length < 8; k++) {
          const t = v.base + (v.trip.arr[k] + v.d[k]) * 1000;
          const mins = Math.max(0, Math.round((t - now) / 60000));
          rows.push(`<li><span class="t">${hhmm(t)}</span><span class="grow">${esc(m.stops[v.trip.st[k]].name)}</span><span class="muted small">${mins <= 0 ? 'maintenant' : 'dans ' + mins + ' min'}</span></li>`);
        }
        next = `<h4>Prochains arrêts</h4><ul class="list">${rows.join('')}</ul>`;
      }
      const following = state.follow === p.key;
      html = `
        <div class="head">${badge(r)}<h3>${esc(v.trip ? v.trip.headsign : r.long)}</h3></div>
        <div class="muted">${esc(r.long)}</div>
        <div class="sides">
          <figure>${busSideSvg(fl.body, 'droit', fl.electric)}<figcaption class="muted small">Côté droit, porte avant</figcaption></figure>
          <figure>${busSideSvg(fl.body, 'gauche', fl.electric)}<figcaption class="muted small">Côté gauche</figcaption></figure>
        </div>
        <div class="small">Véhicule : <b>${esc(fl.name)}</b>${fl.electric ? ' · <span style="color:#16a34a;font-weight:700">électrique</span>' : ''}<br><span class="muted">${esc(fl.note)}</span></div>
        <div style="margin-top:6px">${delayTxt(v.delay || 0, !!v.trip)} · <span class="muted">${v.real ? 'Position GPS (flux communautaire)' : 'Position estimée à partir de l’horaire et du retard'}</span></div>
        <button class="pbtn" data-follow="${esc(p.key)}">${following ? 'Arrêter de suivre' : 'Suivre ce bus depuis l’arrière'}</button>
        ${next}`;
    }
  } else if (p.type === 'stop') {
    const s = m.stops[p.si];
    const deps = departuresAt(m, p.si, now, 3 * 3600e3).slice(0, 25);
    html = `
      <div class="head"><h3>${esc(s.name)}</h3></div>
      <div class="muted">Passages des 3 prochaines heures</div>
      <ul class="list">${deps.map(d => `<li><span class="t">${hhmm(d.t)}</span>${badge(m.routes[d.trip.r])}<span class="grow">${esc(d.trip.headsign)}</span>${delayTxt(d.delay, d.live)}</li>`).join('') || '<li class="muted">Aucun passage prévu.</li>'}</ul>`;
  }
  $('panelBody').innerHTML = html;
}
// Clics dans le panneau : suivi, lignes, bus
$('panelBody').addEventListener('click', e => {
  const f = e.target.closest('[data-follow]');
  if (f) { toggleFollow(f.dataset.follow); return; }
  const bus = e.target.closest('[data-bus]');
  if (bus) { openBus(bus.dataset.bus); return; }
  const line = e.target.closest('[data-route]');
  if (line) { drawRoute(+line.dataset.route); }
});

// ---------- Cycle ----------
function status() {
  const upd = state.rtUpdated ? new Date(state.rtUpdated).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }) : null;
  const stale = !state.rtUpdated || Date.now() - state.rtUpdated > RT_STALE_MS;
  const gps = state.vehicles.filter(v => v.real).length;
  $('liveTxt').textContent = `${state.vehicles.length} bus en service` + (gps ? ` · ${gps} GPS` : '') + (upd ? ` · temps réel ${upd}` + (stale ? ' (ancien)' : '') : ' · temps réel indisponible');
  $('dot').classList.toggle('off', stale);
  const msgs = [];
  if (state.rtErr) msgs.push('Temps réel indisponible : ' + state.rtErr);
  else if (stale) msgs.push(`Temps réel non mis à jour depuis ${upd || 'un moment'} : retards et positions GPS peuvent être faux. Les horaires théoriques restent affichés.`);
  $('banner').innerHTML = msgs.map(x => `<div>${esc(x)}</div>`).join('');
  $('banner').classList.toggle('show', msgs.length > 0);
}
function computeAndUpdate() {
  state.vehicles = computeVehicles(state.m, Date.now());
  state.vehById = new Map(state.vehicles.map(v => [v.key, v]));
  updateBuses();
  status();
  if (state.panel) renderPanel();
}

$('panelClose').addEventListener('click', closePanel);

// ---------- Itinéraires ----------
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’\-.,]/g, ' ').replace(/\s+/g, ' ').trim();
// Durée lisible : « 59 min », puis « 1 h 05 »
const fmtDur = ms => {
  const t = Math.max(1, Math.round(ms / 60000));
  if (t < 60) return t + '\u00a0min';
  return Math.floor(t / 60) + '\u00a0h\u00a0' + String(t % 60).padStart(2, '0');
};

// Index de saisie : communes (toutes leurs gares) et noms d'arrêts (tous les arrêts portant ce nom)
function placeIndex() {
  if (state.placeIdx) return state.placeIdx;
  const m = state.m, byName = new Map(), communes = new Map();
  m.stops.forEach(st => {
    const k = norm(st.name);
    if (!byName.has(k)) byName.set(k, { name: st.name, stops: [] });
    byName.get(k).stops.push(st.i);
  });
  m.communes.forEach((c, ci) => {
    const stops = m.communeStops[ci] || [];
    if (stops.length) communes.set(norm(c.nom), { name: c.nom, stops });
  });
  state.placeIdx = { byName, communes };
  return state.placeIdx;
}
// Distance d'édition (Levenshtein) ; renvoie cap + 1 dès qu'elle dépasse cap
function editDist(a, b, cap) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}
// Lieu saisi : exact, sinon le plus proche (fautes de frappe, début de nom). Renvoie null si rien de proche.
function findPlace(text) {
  const k = norm(text);
  if (!k) return null;
  const idx = placeIndex();
  if (idx.communes.has(k)) return { place: idx.communes.get(k), exact: true };
  if (idx.byName.has(k)) return { place: idx.byName.get(k), exact: true };
  const cap = k.length <= 4 ? 1 : k.length <= 9 ? 2 : 3;
  let best = null, bestD = Infinity;
  const consider = (map, bonus) => {
    for (const [key, p] of map) {
      let d = editDist(k, key, cap) + bonus;
      if (k.length >= 4 && (key.startsWith(k + ' ') || key === k + 's')) d = Math.min(d, 0.5 + bonus);
      if (d < bestD) { bestD = d; best = p; }
    }
  };
  consider(idx.communes, 0);
  consider(idx.byName, 0.5);
  return best && bestD <= cap ? { place: best, exact: false } : null;
}
// Étapes : champs ajoutés entre le départ et l'arrivée
function addVia(value = '') {
  if (document.querySelectorAll('#vias .fld').length >= 4) return;
  const row = document.createElement('div');
  row.className = 'fld';
  row.innerHTML = `<span class="pin s"></span><input list="places" placeholder="Ajouter une étape" autocomplete="off" aria-label="Étape" value="${esc(value)}"><button class="rm" type="button" aria-label="Retirer l’étape">✕</button>`;
  row.querySelector('.rm').addEventListener('click', () => row.remove());
  $('vias').appendChild(row);
  row.querySelector('input').focus();
}
function fillPlaces() {
  const dl = $('places');
  if (dl.childElementCount) return;
  const idx = placeIndex();
  const names = [...[...idx.communes.values()].map(c => c.name), ...[...idx.byName.values()].map(p => p.name)];
  dl.innerHTML = [...new Set(names)].sort((x, y) => x.localeCompare(y, 'fr')).map(n => `<option value="${esc(n)}">`).join('');
}
function fillLines() {
  const dl = $('lines');
  if (dl.childElementCount) return;
  const shorts = [...new Set(state.m.routes.map(r => r.short))].sort((x, y) => x.localeCompare(y, 'fr', { numeric: true }));
  dl.innerHTML = shorts.map(n => `<option value="${esc(n)}">`).join('');
}
// Date et heure : calendrier limité aux dates couvertes par les horaires
const ymdInput = ymd => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
function initWhen() {
  const today = ymdOf(Date.now());
  if (!state.maxYmd) state.maxYmd = state.m.services.reduce((mx, sv) => (sv.end > mx ? sv.end : mx), today);
  const d = $('whenD');
  d.min = ymdInput(today);
  d.max = ymdInput(state.maxYmd);
  if (!d.value) d.value = d.min;
  if (!$('whenT').value) $('whenT').value = hhmm(Date.now());
}
function startMsFromInput() {
  const now = Date.now();
  if ($('whenSel').value !== 'later' || !$('whenD').value) return now;
  const [h, mi] = ($('whenT').value || '00:00').split(':').map(Number);
  const t = midnightEpoch($('whenD').value.replace(/-/g, '')) + (h * 60 + mi) * 60e3;
  return Math.max(t, now);   // une heure déjà passée part de maintenant
}
function setFormOpen(open) {
  $('tripForm').hidden = !open;
  $('trip').classList.toggle('editing', open);
  $('tripRes').hidden = open;
  $('tripSum').hidden = open || !state.plans;
}
function runTrip() {
  const msg = $('tripMsg');
  const typed = [$('fromIn').value.trim(), ...[...$('vias').querySelectorAll('input')].map(i => i.value.trim()).filter(Boolean), $('toIn').value.trim()];
  if (!typed[0] || !typed[typed.length - 1]) { msg.textContent = 'Indiquez un départ et une arrivée.'; return; }
  const found = typed.map(findPlace);
  const bad = found.findIndex(f => !f);
  if (bad >= 0) { msg.textContent = `Lieu introuvable : « ${typed[bad]} ». Essayez le nom d’une commune ou d’un arrêt proposé dans la liste.`; return; }
  msg.textContent = 'Calcul…';
  const places = found.map(f => f.place);
  const fixes = found.map((f, i) => (f.exact ? null : `« ${typed[i]} » → ${f.place.name}`)).filter(Boolean);
  setTimeout(() => {
    state.search = { places, fixes, startMs: startMsFromInput(), maxRides: 3, shortest: false, lines: new Set(), universe: null };
    state.planSel = 0;
    $('trip').classList.remove('mini');
    searchNow();
  }, 20);
}
// Relance la recherche avec les filtres courants ; la liste reste en ordre croissant de départ
function searchNow() {
  const s = state.search, m = state.m;
  $('tripMsg').textContent = '';
  const allowed = s.lines.size ? new Set(m.routes.flatMap((r, i) => (s.lines.has(r.short) ? [i] : []))) : null;
  const all = planTimeline(m, s.startMs, s.places, { maxRides: s.maxRides, allowed });
  if (!allowed) s.universe = [...new Set(all.flatMap(o => o.legs.filter(l => l.kind === 'bus').map(l => l.route.short)))].sort((x, y) => x.localeCompare(y, 'fr', { numeric: true }));
  const dur = o => o.arriveMs - o.departMs;
  const minDur = all.length ? Math.min(...all.map(dur)) : 0;
  const shown = s.shortest ? all.filter(o => dur(o) <= minDur + 10 * 60e3) : all;
  state.planMeta = { from: s.places[0].name, to: s.places[s.places.length - 1].name, startMs: s.startMs, fixes: s.fixes };
  state.planSel = 0;
  setFormOpen(false);
  if (shown.length) { state.plans = shown; showPlan(0); }
  else { clearPlan(); renderPlans(); }
}
// Tracé réel d'un bus entre deux arrêts : la forme GTFS de la course (suit les routes), coupée aux arrêts
function busPath(l) {
  const m = state.m, t = m.trips[l.trip], a = m.stops[l.from], b = m.stops[l.to];
  const g = geomOf(m, t);
  const i0 = t.st.indexOf(l.from), i1 = i0 >= 0 ? t.st.indexOf(l.to, i0) : -1;
  if (!g || i0 < 0 || i1 < i0) return [[a.lat, a.lon], [b.lat, b.lon]];
  return [[a.lat, a.lon], ...g.pts.slice(g.idx[i0], g.idx[i1] + 1), [b.lat, b.lon]];
}
function planFeatures(p) {
  const m = state.m, feats = [];
  for (const l of p.legs) {
    if (l.kind === 'bus') {
      feats.push(lineFeature(busPath(l), { c: '#' + l.route.color }));
    } else {
      const a = m.stops[l.from], b = m.stops[l.to];
      feats.push(lineFeature([[a.lat, a.lon], [b.lat, b.lon]], { c: '#1f2937', w: 1 }));
    }
  }
  return feats;
}
// Points : A (départ), C (montée dans chaque bus après le premier : correspondances et étapes), B (arrivée)
function planPoints(p) {
  const m = state.m, pts = [];
  const add = (si, k) => { const st = m.stops[si]; pts.push({ type: 'Feature', properties: { k }, geometry: { type: 'Point', coordinates: [st.lon, st.lat] } }); };
  const buses = p.legs.filter(l => l.kind === 'bus');
  if (p.legs.length) add(p.legs[0].from, 'A');
  buses.slice(1).forEach(l => add(l.from, 'C'));
  if (p.legs.length) add(p.legs[p.legs.length - 1].to, 'B');
  return pts;
}
function showPlan(i) {
  state.planSel = i;
  const p = state.plans[i];
  const feats = planFeatures(p), pts = planPoints(p);
  state.map.getSource('plan').setData({ type: 'FeatureCollection', features: feats });
  state.map.getSource('plan-pts').setData({ type: 'FeatureCollection', features: pts });
  let w = 181, s = 91, e = -181, n = -91;
  for (const f of feats) for (const [x, y] of f.geometry.coordinates) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  const narrow = matchMedia('(max-width:600px)').matches;
  const pad = { top: 60, bottom: 60, left: narrow ? 40 : 360, right: 40 };
  if (feats.length) state.map.fitBounds([[w, s], [e, n]], { padding: pad, maxZoom: 15, duration: 600 });
  renderPlans();
}
function clearPlan() {
  state.plans = null;
  if (state.map && state.map.getSource('plan')) {
    state.map.getSource('plan').setData(EMPTY);
    state.map.getSource('plan-pts').setData(EMPTY);
  }
}
function dayLabel(ms) {
  return new Date(ms).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' });
}
function badgeHtml(route) {
  return `<span class="badge" style="background:#${esc(route.color)};color:#${esc(route.text)}">${esc(route.short)}</span>`;
}
function renderFilters(s) {
  const m = state.m;
  const mr = [[1, 'Direct'], [2, '1 correspondance max.'], [3, 'Toutes']];
  const chips = (s.universe || []).map(sh => {
    const r = m.routes.find(x => x.short === sh), on = s.lines.has(sh);
    return `<button type="button" class="lchip${on ? ' on' : ''}" data-line="${esc(sh)}" style="--c:#${esc(r ? r.color : '1f6feb')};--t:#${esc(r ? r.text : 'ffffff')}">${esc(sh)}</button>`;
  }).join('');
  return `<div class="filters">` +
    `<div class="frow">${mr.map(([v, l]) => `<button type="button" class="fchip${s.maxRides === v ? ' on' : ''}" data-maxrides="${v}">${l}</button>`).join('')}` +
    `<button type="button" class="fchip${s.shortest ? ' on' : ''}" data-shortest="1">Les plus courts</button></div>` +
    (chips ? `<div class="flab">Lignes à utiliser (aucune sélection = toutes les lignes)</div><div class="frow">${chips}</div>` : '') +
    `</div>`;
}
function renderPlans() {
  const m = state.m, list = state.plans || [], i = state.planSel || 0, p = list[i], meta = state.planMeta || {}, s = state.search;
  const dur = o => fmtDur(o.arriveMs - o.departMs);
  const busWord = o => (o.buses > 1 ? o.buses + ' bus' : '1 bus');
  if (p) {
    $('tripSum').innerHTML = `<div class="sumRoute">${esc(meta.from || '')} → ${esc(meta.to || '')}</div>` +
      `<div class="muted">${dayLabel(p.departMs)} · ${hhmm(p.departMs)} → ${hhmm(p.arriveMs)} · ${dur(p)} · ${busWord(p)}</div>` +
      ($('trip').classList.contains('mini') ? `<div class="muted sumHint">Cliquez ici pour voir le détail</div>` : '') +
      `<button type="button" class="editBtn" data-act="edit">Modifier</button>`;
  }
  $('tripSum').hidden = !p || !$('tripForm').hidden;
  const filters = s ? renderFilters(s) : '';
  const fixes = meta.fixes && meta.fixes.length ? `<div class="muted fixnote">Lieux reconnus : ${meta.fixes.map(esc).join(' ; ')}</div>` : '';
  if (!list.length) {
    const hint = s && s.lines.size ? ' Aucun trajet n’utilise seulement ces lignes : ajoutez les lignes de correspondance, ou désélectionnez-les.' : '';
    $('tripRes').innerHTML = filters + `<div class="muted" style="margin-top:10px">Aucun itinéraire trouvé pour ce moment avec ces filtres (12 h au maximum).${hint}</div>`;
    return;
  }
  const mins = o => o.arriveMs - o.departMs;
  const fastest = list.reduce((bi, o, k) => (mins(o) < mins(list[bi]) ? k : bi), 0);
  const minBus = Math.min(...list.map(o => o.buses)), maxBus = Math.max(...list.map(o => o.buses));
  const opts = list.map((o, k) => {
    const badges = o.legs.filter(l => l.kind === 'bus').map(l => badgeHtml(l.route)).join(' ');
    const tags = [k === fastest ? 'Le plus rapide' : '', (minBus < maxBus && o.buses === minBus && k !== fastest) ? 'Moins de correspondances' : ''].filter(Boolean).map(t => `<span class="tag">${t}</span>`).join('');
    return `<button class="opt${k === i ? ' sel' : ''}" data-plan="${k}" type="button">` +
      `<span class="ot">${hhmm(o.departMs)} → ${hhmm(o.arriveMs)}</span>` +
      `<span class="muted">${dur(o)} · ${busWord(o)}</span>` +
      (tags ? `<span class="tags">${tags}</span>` : '') +
      `<span class="badges">${badges || '<span class="muted">à pied</span>'}</span></button>`;
  }).join('');
  let steps = '';
  if (p) {
    for (const l of p.legs) {
      if (l.wait >= 60) steps += `<li class="st wait"><span class="t"></span><span class="rl"></span><span class="c">Attente ${fmtDur(l.wait * 1000)} à ${esc(m.stops[l.from].name)}</span></li>`;
      if (l.kind === 'bus') {
        const head = m.trips[l.trip].headsign ? `<div class="muted">Direction ${esc(m.trips[l.trip].headsign)}</div>` : '';
        steps += `<li class="st"><span class="t">${hhmm(l.dep)}</span><span class="rl"><i></i></span><span class="c">` +
          `<div>${badgeHtml(l.route)} Monter à <b>${esc(m.stops[l.from].name)}</b></div>${head}` +
          `<div>Descendre à <b>${esc(m.stops[l.to].name)}</b>, ${hhmm(l.arr)} · ${l.stopCount} arrêt${l.stopCount > 1 ? 's' : ''} · ${fmtDur(l.arr - l.dep)}</div></span></li>`;
      } else {
        const same = m.stops[l.from].name === m.stops[l.to].name;
        steps += `<li class="st walk"><span class="t">${hhmm(l.dep)}</span><span class="rl"></span><span class="c muted">` +
          (same ? `Changer d’arrêt à pied (${fmtDur(l.arr - l.dep)})` : `Marcher ${fmtDur(l.arr - l.dep)} jusqu’à ${esc(m.stops[l.to].name)}`) + `</span></li>`;
      }
    }
    steps += `<li class="st end"><span class="t">${hhmm(p.arriveMs)}</span><span class="rl"><i></i></span><span class="c"><b>Arrivée</b> à ${esc(meta.to || '')}</span></li>`;
  }
  $('tripRes').innerHTML = `${fixes}${filters}<div class="secTitle">Départs, du plus tôt au plus tard</div><div class="opts">${opts}</div>` +
    (p ? `<div class="secTitle">Détail du trajet</div><ol class="tl">${steps}</ol>` : '');
}
function toggleTrip(force) {
  const el = $('trip');
  const show = force ?? !el.classList.contains('show');
  el.classList.toggle('show', show);
  if (show) {
    fillPlaces();
    initWhen();
    setFormOpen(!state.plans);
  } else { clearPlan(); drawRoute(null); el.classList.remove('mini'); expandLine(); }
}
// Onglets : Itinéraire / Ligne
function showTab(name) {
  document.querySelectorAll('#trip .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  $('tabRoute').hidden = name !== 'route';
  $('tabLine').hidden = name !== 'line';
  $('trip').classList.toggle('wideLine', name === 'line');
  if (name === 'line') fillLines();
}
// Heure d'un passage, au format horaire GTFS (ex. 25:10 pour une course qui passe après minuit)
const fmtSec = sec => `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor(sec % 3600 / 60)).padStart(2, '0')}`;
// Affiche une ligne : tracé sur la carte, puis son tableau d'horaires et d'arrêts
function showLine(text) {
  const m = state.m, k = norm(text), res = $('lineRes');
  if (!k) { res.innerHTML = ''; return; }
  const ri = m.routes.findIndex(r => norm(r.short) === k);
  if (ri < 0) { res.innerHTML = `<div class="muted">Ligne introuvable : « ${esc(text)} ». Choisissez un numéro dans la liste.</div>`; drawRoute(null); state.line = null; return; }
  state.line = { ri, date: ymdInput(ymdOf(Date.now())), dir: undefined };
  expandLine();
  drawRoute(ri);
  renderLine();
}
function renderLine() {
  const L = state.line, res = $('lineRes');
  if (!L) return;
  const m = state.m, route = m.routes[L.ri], ymd = L.date.replace(/-/g, '');
  const dirs = routeTimetable(m, L.ri, ymd);
  const head = `<div class="lineHead">${badgeHtml(route)}<b>${esc(route.long)}</b></div>`;
  if (!dirs.length) { res.innerHTML = head + `<div class="muted">Pas d’horaires pour cette ligne.</div>` + clearBtn(); return; }
  const busiest = dirs.reduce((bi, d, k) => (d.courses.length > dirs[bi].courses.length ? k : bi), 0);
  if (L.dir === undefined || !dirs.some(d => d.dir === L.dir)) L.dir = dirs[busiest].dir;
  const cur = dirs.find(d => d.dir === L.dir);
  const maxYmd = state.maxYmd || ymd;
  const dateIn = `<input type="date" id="lineD" value="${L.date}" min="${ymdInput(ymdOf(Date.now()))}" max="${ymdInput(maxYmd)}" aria-label="Jour">`;
  const dirTitle = d => (d.fromCity && d.toCity && d.fromCity !== d.toCity ? `${d.fromCity} → ${d.toCity}` : `Vers ${d.label || 'terminus'}`);
  const opts = dirs.map(d => `<option value="${d.dir}"${d.dir === cur.dir ? ' selected' : ''}>${esc(dirTitle(d))} · ${d.stops.length} arrêts · ${d.courses.length} course${d.courses.length > 1 ? 's' : ''}</option>`).join('');
  const controls = `<div class="ttCtl"><label>Jour${dateIn}</label><label>Sens de circulation<select id="linePat">${opts}</select></label></div>`;
  let table;
  if (!cur.courses.length) {
    table = `<div class="muted">Aucune course dans ce sens ce jour-là. Choisissez un autre jour ou un autre sens.</div>`;
  } else {
    const thead = `<tr><th class="s">Arrêt</th>${cur.courses.map((c, i) => `<th title="Course ${i + 1} : ${esc(c.trip.headsign || '')}">${fmtSec(c.trip.dep[0])}</th>`).join('')}</tr>`;
    // Lignes de regroupement : une par ville traversée (un arrêt sans commune reste dans la ville précédente)
    const span = cur.courses.length + 1;
    let city = -1, rows = '';
    cur.stops.forEach((si, j) => {
      const c = m.stops[si].c;
      if (c >= 0 && c !== city) {
        city = c;
        const nom = m.communes[c] ? m.communes[c].nom : 'Commune non précisée';
        rows += `<tr class="cityRow"><th class="city" colspan="${span}">${esc(nom)}</th></tr>`;
      } else if (city < 0 && j === 0) {
        city = -1;
        rows += `<tr class="cityRow"><th class="city" colspan="${span}">Commune non précisée</th></tr>`;
      }
      rows += `<tr><th class="s"><button type="button" class="stopLink" data-si="${si}">${esc(m.stops[si].name)}</button></th>${cur.courses.map(cr => (cr.times[j] === null ? '<td class="none">·</td>' : `<td>${fmtSec(cr.times[j])}</td>`)).join('')}</tr>`;
    });
    table = `<div class="muted ttNote">${cur.courses.length} course${cur.courses.length > 1 ? 's' : ''} ce jour-là · horaires théoriques à chaque arrêt (· = non desservi)</div>` +
      `<div class="tt"><table><thead>${thead}</thead><tbody>${rows}</tbody></table></div>`;
  }
  res.innerHTML = head + `<div class="muted">${dayLabel(midnightEpoch(ymd) + 12 * 3600e3)}</div>` + controls + table + clearBtn();
}
function clearBtn() { return '<button class="bigBtn ghost" id="lineClear" type="button">Masquer la ligne</button>'; }
$('tripBtn').addEventListener('click', () => toggleTrip());
$('tripClose').addEventListener('click', () => toggleTrip(false));
document.querySelectorAll('#trip .tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('addVia').addEventListener('click', () => addVia());
$('swapBtn').addEventListener('click', () => { const f = $('fromIn'), t = $('toIn'); [f.value, t.value] = [t.value, f.value]; });
$('whenSel').addEventListener('change', () => { $('whenBox').hidden = $('whenSel').value !== 'later'; });
$('tripGo').addEventListener('click', runTrip);
$('lineGo').addEventListener('click', () => showLine($('lineIn').value));
$('lineIn').addEventListener('change', () => showLine($('lineIn').value));
$('lineIn').addEventListener('keydown', e => { if (e.key === 'Enter') showLine($('lineIn').value); });
// Clic sur un arrêt du tableau : le volet se réduit au résumé et la carte montre l'arrêt
function showStopOnMap(si) {
  const s = state.m.stops[si], cityIdx = s.c;
  const city = cityIdx >= 0 && state.m.communes[cityIdx] ? state.m.communes[cityIdx].nom : '';
  state.line.stop = si;
  $('trip').classList.add('lineMini');
  $('lineSum').hidden = false;
  $('lineSum').innerHTML = `<b>${esc(s.name)}</b>` + (city ? `<span class="muted">${esc(city)}</span>` : '') + `<span class="rowLink">Rouvrir le tableau</span>`;
  focusStop(si);
}
// Rouvre le volet complet du tableau de la ligne
function expandLine() {
  $('trip').classList.remove('lineMini');
  $('lineSum').hidden = true;
}
$('lineSum').addEventListener('click', () => expandLine());
$('lineRes').addEventListener('click', e => {
  const st = e.target.closest('[data-si]');
  if (st) return showStopOnMap(+st.dataset.si);
  if (!e.target.closest('#lineClear')) return;
  expandLine(); drawRoute(null); $('lineRes').innerHTML = ''; $('lineIn').value = ''; state.line = null;
});
$('lineRes').addEventListener('change', e => {
  if (!state.line) return;
  if (e.target.id === 'lineD' && e.target.value) { state.line.date = e.target.value; state.line.dir = undefined; renderLine(); }
  if (e.target.id === 'linePat') { state.line.dir = +e.target.value; renderLine(); }
});
$('trip').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.id !== 'lineIn') runTrip(); });
$('tripRes').addEventListener('click', e => {
  const s = state.search;
  const opt = e.target.closest('[data-plan]');
  if (opt) return showPlan(+opt.dataset.plan);
  const mr = e.target.closest('[data-maxrides]');
  if (mr && s) { s.maxRides = +mr.dataset.maxrides; return searchNow(); }
  if (e.target.closest('[data-shortest]') && s) { s.shortest = !s.shortest; return searchNow(); }
  const ln = e.target.closest('[data-line]');
  if (ln && s) { const k = ln.dataset.line; if (s.lines.has(k)) s.lines.delete(k); else s.lines.add(k); return searchNow(); }
});
// Clic sur le résumé : affiche le détail ; bouton Modifier : rouvre le formulaire
$('tripSum').addEventListener('click', e => {
  if (e.target.closest('[data-act="edit"]')) return setFormOpen(true);
  if ($('trip').classList.contains('mini')) { $('trip').classList.remove('mini'); renderPlans(); }
});
// Un clic en dehors du panneau le réduit au résumé, la carte reste visible avec le tracé
document.addEventListener('pointerdown', e => {
  const el = $('trip');
  if (!el.classList.contains('show') || el.classList.contains('mini') || !state.plans) return;
  if (el.contains(e.target) || (e.target.closest && e.target.closest('#tripBtn'))) return;
  el.classList.add('mini');
  state.eatClickAt = Date.now();   // le clic qui suit ce geste ne doit pas toucher la carte
  renderPlans();
});

(async function boot() {
  try {
    const [net, geo] = await Promise.all([getJSON('data/network.json'), getJSON('data/communes.geojson')]);
    state.geo = geo;
    state.m = createModel(net, geo);
    await loadRT();
  } catch (e) {
    $('loadTxt').innerHTML = `Données indisponibles (${esc(e.message)}).<br><span class="muted small">Le workflow « Horaires ZOU! » doit d’abord avoir été lancé dans l’onglet Actions du dépôt.</span>`;
    $('spin').style.display = 'none';
    return;
  }
  initMap();
  $('loading').classList.add('hide');
  computeAndUpdate();
  setInterval(computeAndUpdate, COMPUTE_MS);
  setInterval(frame, FRAME_MS);
  setInterval(loadRT, 60 * 1000);

})();
