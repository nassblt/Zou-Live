// Interface : carte plein écran, communes cliquables, bus animés, panneau d'information.
import { fleetOf } from './fleet.mjs';
import { createModel, applyRT, computeVehicles, vehicleLatLon, communeDepartures, communeRoutes, communeAlerts, pointInCommune, departuresAt, hhmm } from './core.mjs';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COMPUTE_MS = 2000;

const state = {
  m: null, geo: null, map: null,
  communeLayer: null, stopLayer: null, routeLayer: null, busLayer: null,
  busMarkers: new Map(), vehicles: [], vehById: new Map(),
  panel: null, rtUpdated: 0, rtErr: null, communeHi: null
};

async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.json();
}
async function loadRT() {
  try {
    const rt = await getJSON(`data/rt.json?t=${Date.now()}`);
    applyRT(state.m, rt);
    state.rtUpdated = rt.updated; state.rtErr = null;
  } catch (e) { state.rtErr = e.message; }
}

// ---------- Carte ----------
function initMap() {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  state.map = L.map('map', { zoomControl: false, preferCanvas: true }).setView([43.75, 5.9], 9);
  L.control.zoom({ position: 'bottomright' }).addTo(state.map);
  // Vue satellite (Esri) avec les noms de lieux par-dessus
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imagerie © Esri, Maxar, Earthstar · Horaires : Région Sud (ZOU!) · Positions GPS : My Bus Finder'
  }).addTo(state.map);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, pane: 'overlayPane'
  }).addTo(state.map);
  state.routeLayer = L.featureGroup().addTo(state.map);
  state.busLayer = L.layerGroup().addTo(state.map);
  state.stopLayer = L.layerGroup();
  state.communeLayer = L.geoJSON(state.geo, {
    // Zone cliquable invisible : pas de contour, pas de remplissage, pas de survol
    style: () => ({ stroke: false, fillColor: '#000', fillOpacity: 0, interactive: true }),
    onEachFeature: (f, layer) => {
      layer.on({ click: () => openCommune(f.properties.i, layer) });
    }
  }).addTo(state.map);
  state.overviewLayer = L.layerGroup().addTo(state.map);
  buildOverview();
  state.map.fitBounds(state.communeLayer.getBounds(), { padding: [20, 20] });
  state.map.on('zoomend', syncStops);
  buildStops();
}
// Toutes les lignes ZOU! visibles en permanence (tracé coloré avec liseré blanc)
function buildOverview() {
  const m = state.m;
  state.overviewLayer.clearLayers();
  const seen = new Set();
  m.routes.forEach((route, ri) => {
    for (const t of (m.routeTrips[ri] || [])) {
      if (t.shapeIdx < 0 || seen.has(ri + ':' + t.shapeIdx)) continue;
      seen.add(ri + ':' + t.shapeIdx);
      const pts = m.shapes[t.shapeIdx];
      L.polyline(pts, { color: '#ffffff', weight: 5, opacity: 0.6, interactive: false }).addTo(state.overviewLayer);
      L.polyline(pts, { color: '#' + route.color, weight: 3, opacity: 0.95 })
        .on('click', e => { L.DomEvent.stopPropagation(e); drawRoute(ri); })
        .addTo(state.overviewLayer);
    }
  });
}
function buildStops() {
  state.stopLayer.clearLayers();
  state.m.stops.forEach(s => {
    if (!state.m.stopTrips[s.i].length) return;
    L.circleMarker([s.lat, s.lon], { radius: 3.5, color: '#1f2937', weight: 1, fillColor: '#fff', fillOpacity: 1 })
      .on('click', e => { L.DomEvent.stopPropagation(e); openStop(s.i); }).addTo(state.stopLayer);
  });
  syncStops();
}
function syncStops() {
  const show = state.map.getZoom() >= 13;
  if (show && !state.map.hasLayer(state.stopLayer)) state.stopLayer.addTo(state.map);
  if (!show && state.map.hasLayer(state.stopLayer)) state.map.removeLayer(state.stopLayer);
}
// Silhouettes SVG proportionnées aux modèles (vue de profil) ; éclair vert si électrique
function winRow(x0, x1, n, y, h) {
  const span = (x1 - x0) / n; let out = '';
  for (let i = 0; i < n; i++) out += `<rect x="${(x0 + i * span + 1).toFixed(1)}" y="${y}" width="${(span - 3).toFixed(1)}" height="${h}" rx="1.5" fill="#dbeafe"/>`;
  return out;
}
function wheelsAt(xs, cy) { return xs.map(cx => `<circle cx="${cx}" cy="${cy}" r="5" fill="#111827" stroke="#fff" stroke-width="1.5"/>`).join(''); }
function busSvg(body, electric) {
  const fill = 'style="fill:var(--bus-bg)" stroke="#fff" stroke-width="1.5"';
  let shape;
  if (body === 'artic') {
    shape = `<rect x="1" y="6" width="46" height="26" rx="3" ${fill}/>
      <rect x="47" y="10" width="6" height="18" fill="#374151"/>
      <rect x="53" y="6" width="46" height="26" rx="3" ${fill}/>
      ${winRow(4, 42, 4, 9, 10)}${winRow(56, 94, 5, 9, 10)}${wheelsAt([14, 70, 86], 33)}`;
  } else if (body === 'double') {
    shape = `<rect x="2" y="2" width="96" height="31" rx="4" ${fill}/>
      ${winRow(6, 90, 8, 6, 8)}${winRow(6, 90, 8, 18, 9)}${wheelsAt([22, 78], 34)}`;
  } else if (body === 'midi') {
    shape = `<rect x="10" y="6" width="80" height="26" rx="3" ${fill}/>
      ${winRow(16, 78, 4, 9, 10)}<rect x="80" y="9" width="8" height="12" rx="1.5" fill="#bfdbfe"/>
      ${wheelsAt([26, 72], 33)}`;
  } else {
    shape = `<rect x="2" y="6" width="96" height="26" rx="4" ${fill}/>
      ${winRow(8, 80, 6, 9, 10)}<rect x="86" y="9" width="10" height="12" rx="1.5" fill="#bfdbfe"/>
      ${wheelsAt([22, 76], 33)}`;
  }
  const bolt = electric ? `<circle cx="94" cy="3.5" r="6" fill="#16a34a" stroke="#fff" stroke-width="1"/>
    <path d="M95 -0.5 L91.5 4 H94 L93 7.5 L96.5 3 H94 Z" fill="#fff"/>` : '';
  return `<svg viewBox="0 0 100 40" preserveAspectRatio="xMidYMid meet" width="60" height="24" xmlns="http://www.w3.org/2000/svg">${shape}${bolt}</svg>`;
}
function busIcon(route, real, fl) {
  const r = route || { short: '?', color: '1F6FEB', text: 'FFFFFF' };
  const bg = '#' + r.color;
  return L.divIcon({
    className: 'busw', iconSize: [64, 38], iconAnchor: [32, 19],
    html: `<div style="display:flex;flex-direction:column;align-items:center;${real ? '' : 'opacity:.78'}">
      <div class="bsvg" style="--bus-bg:${bg};width:60px;height:24px">${busSvg(fl.body, fl.electric)}</div>
      <span style="margin-top:1px;font-size:11px;font-weight:800;line-height:1;padding:2px 5px;border-radius:5px;border:1.5px solid #fff;box-shadow:0 1px 4px #0006;background:${bg};color:#${r.text}">${esc(r.short)}</span>
    </div>`
  });
}
function updateBuses() {
  const now = Date.now(), seen = new Set();
  for (const v of state.vehicles) {
    seen.add(v.key);
    const route = state.m.routes[v.routeIdx];
    const fl = fleetOf(route && route.short);
    const to = [v.lat, v.lon];
    let b = state.busMarkers.get(v.key);
    if (!b) {
      const marker = L.marker(to, { icon: busIcon(route, v.real, fl), keyboard: false, zIndexOffset: v.real ? 500 : 0 })
        .on('click', e => { L.DomEvent.stopPropagation(e); openBus(v.key); }).addTo(state.busLayer);
      b = { marker, from: to, to, t0: now, cur: to, real: v.real, routeIdx: v.routeIdx, fl, route, flip: false, v };
      state.busMarkers.set(v.key, b);
    } else {
      b.from = b.cur || b.to; b.to = to; b.t0 = now; b.v = v;
      if (b.real !== v.real) { b.real = v.real; b.marker.setIcon(busIcon(route, v.real, fl)); }
    }
  }
  for (const [k, b] of state.busMarkers) if (!seen.has(k)) { state.busLayer.removeLayer(b.marker); state.busMarkers.delete(k); }
}
function renderFrame() {
  const now = Date.now();
  for (const b of state.busMarkers.values()) {
    let p = null;
    // Véhicule estimé : position calculée sur le tracé de la route à cet instant (pas de raccourci à travers les virages)
    if (b.v && !b.v.real && b.v.trip) p = vehicleLatLon(state.m, b.v, now);
    if (p) b.cur = p;
    else {
      const f = Math.min(1, Math.max(0, (now - b.t0) / COMPUTE_MS));
      b.cur = [b.from[0] + (b.to[0] - b.from[0]) * f, b.from[1] + (b.to[1] - b.from[1]) * f];
    }
    b.marker.setLatLng(b.cur);
    // Le véhicule regarde dans le sens de la marche (miroir si on roule vers l'ouest)
    if (b.last && Math.abs(b.cur[1] - b.last[1]) > 1e-7) b.flip = b.cur[1] < b.last[1];
    b.last = b.cur;
    const el = b.marker.getElement() && b.marker.getElement().querySelector('.bsvg');
    if (el && el.dataset.flip !== String(b.flip)) { el.style.transform = b.flip ? 'scaleX(-1)' : ''; el.dataset.flip = String(b.flip); }
  }
}
function drawRoute(ri) {
  state.routeLayer.clearLayers();
  if (ri === null || ri === undefined) return;
  const m = state.m, route = m.routes[ri];
  const shapes = new Set(), trips = m.routeTrips[ri];
  let rep = null;
  for (const t of trips) { if (t.shapeIdx >= 0) shapes.add(t.shapeIdx); if (!rep || t.st.length > rep.st.length) rep = t; }
  for (const sh of shapes) L.polyline(m.shapes[sh], { color: '#' + route.color, weight: 5, opacity: 0.85 }).addTo(state.routeLayer);
  if (rep) for (const si of rep.st) {
    const s = m.stops[si];
    L.circleMarker([s.lat, s.lon], { radius: 4.5, color: '#1f2937', weight: 1.5, fillColor: '#fff', fillOpacity: 1 })
      .on('click', e => { L.DomEvent.stopPropagation(e); openStop(si); }).bindTooltip(esc(s.name)).addTo(state.routeLayer);
  }
  if (state.routeLayer.getLayers().length) state.map.fitBounds(state.routeLayer.getBounds(), { padding: [60, 60], maxZoom: 14 });
}

// ---------- Panneau ----------
function setHi(layer) {
  if (state.communeHi && state.communeHi !== layer) state.communeLayer.resetStyle(state.communeHi);
  state.communeHi = layer;
  if (layer) layer.setStyle({ fillOpacity: 0.07 });
}
function openCommune(c, layer) {
  setHi(layer);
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
  state.panel = null; setHi(null); drawRoute(null);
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
      return `<li>${`<span class="t">${hhmm(d.t)}</span>`}${badge(r)}<span class="grow">${esc(m.stops[d.si].name)}</span>${delayTxt(d.delay, d.live)}</li>`;
    }).join('');
    const alertRows = alerts.map(a => `<li class="alert"><b>${esc(a.header || 'Information trafic')}</b>${a.desc ? `<br><span class="muted small">${esc(a.desc)}</span>` : ''}</li>`).join('');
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
      html = `
        <div class="head">${badge(r)}<h3>${esc(v.trip ? v.trip.headsign : r.long)}</h3></div>
        <div class="muted">${esc(r.long)}</div>
        <div class="small" style="margin-top:4px">Véhicule : <b>${esc(fl.name)}</b>${fl.electric ? ' · <span style="color:#16a34a;font-weight:700">électrique</span>' : ''}<br><span class="muted">${esc(fl.note)}</span></div>
        <div style="margin-top:6px">${delayTxt(v.delay || 0, !!v.trip)} · <span class="muted">${v.real ? 'Position GPS (flux communautaire)' : 'Position estimée à partir de l’horaire et du retard'}</span></div>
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
// Clics dans le panneau : lignes, bus
$('panelBody').addEventListener('click', e => {
  const bus = e.target.closest('[data-bus]');
  if (bus) { openBus(bus.dataset.bus); return; }
  const line = e.target.closest('[data-route]');
  if (line) { drawRoute(+line.dataset.route); }
});

// ---------- Cycle ----------
function status() {
  const upd = state.rtUpdated ? new Date(state.rtUpdated).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }) : null;
  const gps = state.vehicles.filter(v => v.real).length;
  $('liveTxt').textContent = `${state.vehicles.length} bus en service` + (gps ? ` · ${gps} GPS` : '') + (upd ? ` · temps réel ${upd}` : ' · temps réel indisponible');
  $('dot').classList.toggle('off', !upd);
  const msgs = [];
  if (state.rtErr) msgs.push('Temps réel indisponible : ' + state.rtErr);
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
  setInterval(renderFrame, 100);
  setInterval(loadRT, 60 * 1000);
})();
