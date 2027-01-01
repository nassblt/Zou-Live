// Dessin des bus (vue de profil, opaque). Un type par modèle : midibus, autocar, articulé, autocar à étage.
const GLASS = '#1e3a5f', GLASS_HI = '#bfdbfe', TIRE = '#111827', HUB = '#9ca3af';

function windows(x0, x1, y, h, n) {
  const span = (x1 - x0) / n; let out = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + i * span + 1.2, w = span - 2.4;
    out += `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${h}" rx="1.2" fill="${GLASS}"/>`
      + `<rect x="${(x + 0.8).toFixed(1)}" y="${(y + 0.8).toFixed(1)}" width="${(w * 0.45).toFixed(1)}" height="1.4" rx="0.7" fill="${GLASS_HI}" opacity="0.7"/>`;
  }
  return out;
}
function wheel(cx) {
  return `<circle cx="${cx}" cy="40" r="6.2" fill="${TIRE}"/><circle cx="${cx}" cy="40" r="2.6" fill="${HUB}"/>`;
}
function box(x0, x1, y0, y1, color) {
  const w = x1 - x0, h = y1 - y0;
  return `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="5" fill="${color}" stroke="#0f172a" stroke-width="0.8"/>`
    + `<rect x="${x0 + 2}" y="${y0 + 1.2}" width="${w - 4}" height="1.6" rx="0.8" fill="#fff" opacity="0.35"/>`
    + `<rect x="${x0 + 1}" y="${y1 - 6}" width="${w - 2}" height="5" rx="2" fill="#000" opacity="0.22"/>`;
}
function lights(x0, x1, y) {
  return `<rect x="${x1 - 3.5}" y="${y}" width="3" height="3.6" rx="0.8" fill="#fde68a"/>`
    + `<rect x="${x0 + 0.5}" y="${y}" width="2.2" height="3.6" rx="0.6" fill="#ef4444"/>`;
}
function door(x, y0, y1) {
  return `<rect x="${x}" y="${y0}" width="8" height="${y1 - y0}" rx="1" fill="${GLASS}" stroke="#0f172a" stroke-width="0.6"/>`
    + `<line x1="${x + 4}" y1="${y0 + 1}" x2="${x + 4}" y2="${y1 - 1}" stroke="#0f172a" stroke-width="0.5"/>`;
}

export function busSvg(body, color, electric) {
  let s = '';
  if (body === 'artic') {
    s += box(3, 57, 6, 34, color) + box(63, 117, 6, 34, color);
    s += `<rect x="57" y="11" width="6" height="18" rx="1" fill="#374151"/>`;
    s += windows(7, 53, 10, 10, 4) + windows(67, 113, 10, 10, 5);
    s += door(10, 20, 34) + door(72, 20, 34);
    s += wheel(17) + wheel(78) + wheel(102);
    s += lights(3, 117, 26);
  } else if (body === 'double') {
    s += box(6, 114, 2, 35, color);
    s += windows(12, 100, 6, 8, 8) + windows(12, 100, 18, 9, 8);
    s += `<rect x="102" y="6" width="9" height="22" rx="1.5" fill="${GLASS}"/>`;
    s += wheel(28) + wheel(92);
    s += lights(6, 114, 29);
  } else if (body === 'midi') {
    s += box(12, 108, 8, 34, color);
    s += windows(20, 92, 12, 9, 5);
    s += `<rect x="96" y="11" width="9" height="13" rx="1.5" fill="${GLASS}"/>`;
    s += door(66, 20, 34);
    s += wheel(34) + wheel(88);
    s += lights(12, 108, 24);
  } else { // autocar
    s += box(4, 116, 6, 36, color);
    s += windows(10, 94, 10, 11, 7);
    s += `<rect x="100" y="9" width="11" height="15" rx="1.5" fill="${GLASS}"/>`;
    s += wheel(24) + wheel(96);
    s += lights(4, 116, 28);
  }
  const rightX = body === 'artic' ? 117 : body === 'midi' ? 108 : body === 'double' ? 114 : 116;
  const bolt = electric
    ? `<circle cx="${rightX - 3}" cy="2.6" r="5" fill="#16a34a" stroke="#fff" stroke-width="0.8"/>`
      + `<path d="M${rightX - 2.2} -0.4 L${rightX - 4.6} 3 H${rightX - 3} L${rightX - 3.8} 5.8 L${rightX - 1.4} 2.2 H${rightX - 3} Z" fill="#fff"/>`
    : '';
  return `<svg viewBox="0 0 120 48" width="72" height="29" xmlns="http://www.w3.org/2000/svg">`
    + `<ellipse cx="60" cy="44.5" rx="54" ry="2.6" fill="#000" opacity="0.28"/>`
    + s + bolt + `</svg>`;
}
