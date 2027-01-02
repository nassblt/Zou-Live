// Maquette 3D d'un bus (caisse blanche, bande bleue, vitres, roues, phares), dessinée dans la carte.
// Unités : mètres. Avant = +Y, haut = +Z, droite = +X. Les ombres sont cuites dans les couleurs des sommets.
import * as THREE from './vendor/three/three.module.js';

const LIGHT = new THREE.Vector3(0.35, -0.55, 0.75).normalize();   // lumière fixe : la maquette ne dépend pas de la caméra
const LIVERY = { body: '#f4f6fa', band: '#1d5fb8', glass: '#1e3a5f', tire: '#111827', hub: '#9ca3af', dark: '#1f2937', light: '#fff3c4', tail: '#dc2626', roof: '#d5dce6', green: '#16a34a' };

// Rectangle aux angles arrondis (plan de la caisse)
function roundedRect(w, l, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -l / 2, X = w / 2, Y = l / 2;
  s.moveTo(x + r, y); s.lineTo(X - r, y); s.quadraticCurveTo(X, y, X, y + r);
  s.lineTo(X, Y - r); s.quadraticCurveTo(X, Y, X - r, Y);
  s.lineTo(x + r, Y); s.quadraticCurveTo(x, Y, x, Y - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
const box = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
const cyl = (r, h, x, y, z) => new THREE.CylinderGeometry(r, r, h, 18).rotateZ(Math.PI / 2).translate(x, y, z);

// Fusionne les pièces en une seule géométrie à couleurs de sommets (une seule passe de dessin par bus)
function merge(parts) {
  let n = 0;
  const ng = parts.map(({ g, color }) => { const h = g.toNonIndexed(); n += h.attributes.position.count; return { h, color }; });
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const { h, color } of ng) {
    const c = new THREE.Color(color), p = h.attributes.position, nr = h.attributes.normal;
    for (let i = 0; i < p.count; i++, o++) {
      pos[o * 3] = p.getX(i); pos[o * 3 + 1] = p.getY(i); pos[o * 3 + 2] = p.getZ(i);
      const d = Math.max(0, nr.getX(i) * LIGHT.x + nr.getY(i) * LIGHT.y + nr.getZ(i) * LIGHT.z);
      const k = 0.62 + 0.38 * d;
      col[o * 3] = c.r * k; col[o * 3 + 1] = c.g * k; col[o * 3 + 2] = c.b * k;
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geom;
}

// Caisse, bandes, vitres, roues, équipements
export function busBodyGeometry(electric = false) {
  const parts = [];
  const add = (g, color) => parts.push({ g, color });
  // Caisse : coque arrondie, 12 m de long, 2,54 m de large, hauteur 3,3 m (garde au sol 0,7 m)
  const shell = new THREE.ExtrudeGeometry(roundedRect(2.3, 11.8, 0.5), { depth: 2.5, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 2, curveSegments: 6 });
  shell.translate(0, 0, 0.7 + 0.12);
  add(shell, LIVERY.body);
  add(box(2.6, 11.7, 0.42, 0, 0, 1.26), LIVERY.band);                   // bande bleue sur les flancs
  add(box(2.58, 9.4, 1.05, 0, 0.2, 2.05), LIVERY.glass);                 // bandeau de vitres
  for (let k = -3; k <= 3; k++) for (const x of [-1.3, 1.3]) add(box(0.07, 0.1, 1.1, x, k * 1.35, 2.05), LIVERY.body);   // montants
  add(box(2.0, 0.08, 1.9, 0, 6.0, 2.1), LIVERY.glass);                   // pare-brise
  add(box(0.05, 1.0, 2.1, 1.3, 4.6, 1.9), LIVERY.glass);                 // porte avant
  add(box(0.5, 0.06, 0.28, -0.8, 6.05, 1.1), LIVERY.light);              // phares
  add(box(0.5, 0.06, 0.28, 0.8, 6.05, 1.1), LIVERY.light);
  add(box(0.45, 0.06, 0.3, -0.85, -6.05, 1.2), LIVERY.tail);             // feux arrière
  add(box(0.45, 0.06, 0.3, 0.85, -6.05, 1.2), LIVERY.tail);
  add(box(2.4, 0.3, 0.38, 0, 6.12, 0.65), LIVERY.dark);                  // pare-chocs
  add(box(2.4, 0.3, 0.38, 0, -6.12, 0.65), LIVERY.dark);
  add(box(1.7, 3.8, 0.22, 0, -1.0, 3.45), LIVERY.roof);                  // groupe de climatisation
  for (const x of [-1.45, 1.45]) add(box(0.12, 0.3, 0.45, x, 5.4, 2.7), LIVERY.dark);   // rétroviseurs
  if (electric) add(cyl(0.14, 0.05, 0.9, -3.5, 3.5), LIVERY.green);          // pastille électrique
  for (const y of [3.9, -3.7]) for (const x of [-1.08, 1.08]) {                           // roues : pneu et moyeu
    add(cyl(0.46, 0.3, x, y, 0.46), LIVERY.tire);
    add(cyl(0.24, 0.32, x, y, 0.46), LIVERY.hub);
  }
  return merge(parts);
}

// Plaque de ligne à l'avant (numéro sur fond de la couleur de la ligne)
export function lineSignTexture(short, color) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 80;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#' + color.replace('#', ''); ctx.fillRect(0, 0, 256, 80);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 58px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(short), 128, 44);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
export function lineSignGeometry() {
  return new THREE.PlaneGeometry(0.9, 0.28).rotateX(-Math.PI / 2).translate(0, 6.14, 3.38);
}
