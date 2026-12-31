// Sources de données officielles ZOU! (Région Sud Provence-Alpes-Côte d'Azur).
// Les URL viennent des pages transport.data.gouv.fr ; elles peuvent changer : à vérifier si un build échoue.
export const SOURCES = [
  {
    id: 'proximite',
    name: 'ZOU! Proximité',
    enabled: true,
    staticUrl: 'https://www.datasud.fr/fr/dataset/datasets/3745/resource/5016/download/',
    tripUrl: 'https://proxy-data.zou.maregionsud.fr/GTFS-RT/GTFS-RT_trips_ZOU_proximite.pb',
    alertUrl: 'https://proxy-data.zou.maregionsud.fr/GTFS-RT/GTFS-RT_SA_ZOU_proximite.pb',
    // Flux communautaire (non publié par la Région) : positions GPS des bus.
    vehicleUrl: 'https://mybusfinder.fr/gtfsrt/zou-prox/vehicle_positions.pb'
  },
  {
    // Ce GTFS couvre Express bus, ZOU! TER et Intermétropole.
    id: 'express',
    name: 'ZOU! Express, TER et Intermétropole',
    enabled: true,
    staticUrl: 'https://www.datasud.fr/fr/dataset/datasets/3743/resource/5153/download/',
    tripUrl: 'https://proxy-data.zou.maregionsud.fr/GTFS-RT/GTFS-RT_trips_ZOU_express.pb',
    alertUrl: 'https://proxy-data.zou.maregionsud.fr/GTFS-RT/GTFS-RT_SA_ZOU_express.pb'
  },
  {
    // Désactivé : le GTFS Express inclut déjà les trains ZOU! TER ; l'activer ferait apparaître les trains deux fois.
    id: 'trains',
    name: 'Trains ZOU! (fichier ferroviaire séparé)',
    enabled: false,
    staticUrl: 'https://proxy-data.zou.maregionsud.fr/GTFS/GTFS_SIBR_zou_ferre_datasud.zip'
  }
];

// Départements dont on télécharge les contours des communes (geo.api.gouv.fr).
export const COMMUNE_DEPARTEMENTS = ['04', '05', '06', '13', '83', '84', '26', '38'];
