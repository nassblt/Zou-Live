// Flotte ZOU! : modèle réel et motorisation, seulement là où une source publique le précise.
// Le GTFS ne donne pas le véhicule par course : une ligne absente d'ici reste un autocar générique.
export const MODELS = {
  gx137: { name: 'Heuliez GX 137 Elec', body: 'midi', electric: true, note: 'midibus 100 % électrique, de 9,5 à 10,7 m selon la version' },
  crossway: { name: 'Iveco Crossway Elec', body: 'coach', electric: true, note: 'autocar 100 % électrique, de 12 à 13 m' },
  artic: { name: 'Bus articulé électrique (Transdev)', body: 'artic', electric: true, note: 'bus articulé 100 % électrique à pantographe, modèle non précisé' },
  bydDD: { name: 'BYD-UNVI DD13 (autocar électrique à étage)', body: 'double', electric: true, note: 'autocar électrique à étage' },
  standard: { name: 'Autobus ou autocar', body: 'coach', electric: false, note: 'modèle non précisé par les sources publiques' }
};
export const LINE_FLEET = {
  '902': { model: 'crossway', note: 'flotte électrique Iveco (Voyages Arnaud) sur les lignes 902, 905, 910 et 922, Vaucluse' },
  '905': { model: 'crossway', note: 'flotte électrique Iveco (Voyages Arnaud), Vaucluse' },
  '910': { model: 'crossway', note: 'flotte électrique Iveco (Voyages Arnaud), Vaucluse' },
  '922': { model: 'crossway', note: 'flotte électrique Iveco (Voyages Arnaud), Vaucluse' },
  '600': { model: 'artic', note: 'ligne Nice – Monaco – Menton : bus articulés électriques (pantographe), Transdev' },
  '630': { model: 'bydDD', note: 'ligne Nice – Sophia Antipolis : autocars à étage électriques BYD prévus en remplacement ; modèle probable' },
  '653': { model: 'gx137', note: 'bus électriques sur cette ligne depuis octobre 2022 ; modèle probable' },
  '620': { model: 'gx137', note: 'bus électriques sur cette ligne depuis 2023 ; modèle probable' }
};
export function fleetOf(short) {
  const l = LINE_FLEET[String(short)];
  const m = MODELS[l ? l.model : 'standard'];
  return { name: m.name, body: m.body, electric: m.electric, note: l ? l.note : m.note };
}
