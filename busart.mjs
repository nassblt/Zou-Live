// Dessin des bus ZOU! (livraison bleue et blanche), sans copie de photo ni de logo officiel.
// Trois vues : dessus (sprite pour la carte, orienté vers le nord puis tourné selon le cap),
// profil droit (porte avant), profil gauche (sans porte). Couleurs opaques uniquement.

export const BODY_LEN = { coach: 12.1, midi: 9.5, artic: 18, double: 12.2 };
export const LIVERY = { body: '#f4f6fa', band: '#1d5fb8', glass: '#1e3a5f', glassHi: '#bfdbfe', tire: '#111827', hub: '#9ca3af', skirt: '#d5dce6', edge: '#1f2937', green: '#16a34a' };
const PX_PER_M = 10, PAD = 6, BODY_W = 2.55;

// Taille logique (px) du sprite de dessus pour un type de véhicule
export function topSpriteSize(body) {
  return { w: Math.round(BODY_W * PX_PER_M + 2 * PAD), h: Math.round(BODY_LEN[body] * PX_PER_M + 2 * PAD) };
}

// Dessin de dessus, à l'échelle 2 (rendu net), avant vers le haut de l'image
export function drawTopSprite(ctx, body, electric, real) {
  const { w: W, h: H } = topSpriteSize(body);
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const x0 = PAD, x1 = W - PAD, y0 = PAD, y1 = H - PAD, cx = W / 2;
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
  // carrosserie
  rr(x0, y0, x1 - x0, y1 - y0, 3.2); ctx.fillStyle = LIVERY.body; ctx.fill();
  ctx.lineWidth = 0.9; ctx.strokeStyle = LIVERY.edge; ctx.stroke();
  // bandes bleues sur les deux côtés
  ctx.fillStyle = LIVERY.band;
  ctx.fillRect(x0 + 0.6, y0 + 9, 4.4, y1 - y0 - 17);
  ctx.fillRect(x1 - 5, y0 + 9, 4.4, y1 - y0 - 17);
  // pare-brise avant
  rr(x0 + 1.6, y0 + 1.6, x1 - x0 - 3.2, 6.4, 1.6); ctx.fillStyle = LIVERY.glass; ctx.fill();
  ctx.fillStyle = LIVERY.glassHi; ctx.fillRect(x0 + 3, y0 + 3, 5, 0.9);
  // climatiseurs sur le toit
  ctx.fillStyle = LIVERY.skirt;
  const n = body === 'artic' ? 4 : body === 'double' ? 2 : 3;
  for (let i = 0; i < n; i++) {
    const y = y0 + 12 + i * ((y1 - y0 - 34) / Math.max(1, n - 1));
    ctx.fillRect(cx - 5.5, y, 11, 4.5);
  }
  if (body === 'double') {
    ctx.fillStyle = LIVERY.glass; ctx.fillRect(x0 + 7, y0 + 14, 2.2, y1 - y0 - 30); ctx.fillRect(x1 - 9.2, y0 + 14, 2.2, y1 - y0 - 30);
  }
  if (body === 'artic') {
    const ym = (y0 + y1) / 2;
    ctx.fillStyle = '#374151'; ctx.fillRect(x0, ym - 2.5, x1 - x0, 5);
  }
  // capot arrière (grille moteur)
  ctx.fillStyle = '#374151'; ctx.fillRect(x0 + 2, y1 - 6, x1 - x0 - 4, 4);
  ctx.fillStyle = '#6b7280';
  for (let i = 0; i < 4; i++) ctx.fillRect(x0 + 5 + i * 4.4, y1 - 5.2, 1, 2.4);
  // électrique : pastille verte à l'arrière du toit
  if (electric) {
    ctx.beginPath(); ctx.arc(cx, y1 - 13, 2.7, 0, Math.PI * 2); ctx.fillStyle = LIVERY.green; ctx.fill();
    ctx.lineWidth = 0.6; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  // position GPS : point blanc au centre du toit
  if (real) {
    ctx.beginPath(); ctx.arc(cx, y0 + 24, 1.8, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 0.7; ctx.strokeStyle = LIVERY.edge; ctx.stroke();
  }
}

// Pastille de ligne (numéro sur la couleur de la ligne), à l'échelle 2
export function drawLabelSprite(ctx, short, bg, fg) {
  const W = 44, H = 18;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.beginPath(); ctx.roundRect(1, 1, W - 2, H - 2, 5); ctx.fillStyle = bg; ctx.fill();
  ctx.lineWidth = 1.2; ctx.strokeStyle = '#ffffff'; ctx.stroke();
  ctx.fillStyle = fg; ctx.font = '800 11px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(short).slice(0, 6), W / 2, H / 2 + 0.5);
}

// Profils de côté (SVG). Côté droit : porte avant. Côté gauche : image miroir, sans porte.
function winRow(x0, x1, n, y, h) {
  const span = (x1 - x0) / n; let out = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + i * span + 1.2, w = span - 2.4;
    out += `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${h}" rx="1.2" fill="${LIVERY.glass}"/>`
      + `<rect x="${(x + 0.8).toFixed(1)}" y="${(y + 0.8).toFixed(1)}" width="${(w * 0.4).toFixed(1)}" height="1.3" rx="0.6" fill="${LIVERY.glassHi}"/>`;
  }
  return out;
}
function wheel(cx) {
  return `<circle cx="${cx}" cy="40" r="6.4" fill="${LIVERY.tire}"/><circle cx="${cx}" cy="40" r="2.7" fill="${LIVERY.hub}"/>`;
}
function sideBody(x0, x1, y0, y1) {
  const w = x1 - x0;
  return `<rect x="${x0}" y="${y0}" width="${w}" height="${y1 - y0}" rx="5" fill="${LIVERY.body}" stroke="${LIVERY.edge}" stroke-width="0.7"/>`
    + `<rect x="${x0 + 1}" y="${y0 + 1}" width="${w - 2}" height="2" rx="1" fill="${LIVERY.band}"/>`
    + `<rect x="${x0 + 1}" y="${y1 - 11}" width="${w - 2}" height="5.5" rx="2" fill="${LIVERY.band}"/>`
    + `<rect x="${x0 + 1}" y="${y1 - 5}" width="${w - 2}" height="4" rx="2" fill="${LIVERY.skirt}"/>`;
}
function sideContent(body, door) {
  let s = '';
  if (body === 'artic') {
    s += sideBody(3, 57, 6, 34) + sideBody(63, 117, 6, 34) + `<rect x="57" y="11" width="6" height="18" rx="1" fill="#374151"/>`;
    s += winRow(7, 53, 4, 9, 10) + winRow(67, 113, 5, 9, 10);
    if (door) s += `<rect x="10" y="20" width="8" height="13" rx="1" fill="${LIVERY.glass}"/><rect x="72" y="20" width="8" height="13" rx="1" fill="${LIVERY.glass}"/>`;
    s += wheel(17) + wheel(78) + wheel(102);
  } else if (body === 'double') {
    s += sideBody(6, 114, 2, 35);
    s += winRow(12, 100, 8, 6, 8) + winRow(12, 100, 8, 18, 9);
    s += `<rect x="102" y="6" width="9" height="22" rx="1.5" fill="${LIVERY.glass}"/>`;
    if (door) s += `<rect x="10" y="20" width="7" height="12" rx="1" fill="${LIVERY.glass}"/>`;
    s += wheel(28) + wheel(92);
  } else if (body === 'midi') {
    s += sideBody(12, 108, 8, 34);
    s += winRow(20, 92, 5, 12, 9);
    s += `<rect x="96" y="11" width="9" height="13" rx="1.5" fill="${LIVERY.glass}"/>`;
    if (door) s += `<rect x="66" y="20" width="8" height="13" rx="1" fill="${LIVERY.glass}"/>`;
    s += wheel(34) + wheel(88);
  } else {
    // Autocar : structure de la photo de référence, sans aucun logo ni texte
    s += sideBody(4, 116, 6, 36);
    // deux groupes de climatisation sur le toit
    s += `<rect x="26" y="2.5" width="20" height="4.5" rx="2" fill="${LIVERY.skirt}" stroke="${LIVERY.edge}" stroke-width="0.5"/>`
      + `<rect x="60" y="2.5" width="20" height="4.5" rx="2" fill="${LIVERY.skirt}" stroke="${LIVERY.edge}" stroke-width="0.5"/>`;
    // bande bleue diagonale vers l'avant, en haut, et bande arrière basse
    s += `<path d="M84 7 L92 7 L106 12 L98 12 Z" fill="${LIVERY.band}"/>`;
    s += `<path d="M4 25 L15 19 L15 24 L4 30 Z" fill="${LIVERY.band}"/>`;
    s += winRow(8, 96, 7, 11, 11);
    s += `<rect x="100" y="9" width="11" height="15" rx="1.5" fill="${LIVERY.glass}"/>`;
    if (door) s += `<rect x="96" y="20" width="8" height="14" rx="1" fill="${LIVERY.glass}"/>`;
    s += wheel(33) + wheel(94);
  }
  return s;
}
export function busSideSvg(body, side, electric) {
  const mirror = side === 'gauche' ? ' transform="translate(120 0) scale(-1 1)"' : '';
  const bolt = electric ? `<circle cx="${side === 'gauche' ? 9 : 111}" cy="5" r="4.6" fill="${LIVERY.green}" stroke="#fff" stroke-width="0.8"/>` : '';
  return `<svg viewBox="0 0 120 48" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Profil ${side}">`
    + `<ellipse cx="60" cy="44.6" rx="54" ry="2.4" fill="#000" opacity="0.28"/>`
    + `<g${mirror}>${sideContent(body, side === 'droit')}</g>${bolt}</svg>`;
}
