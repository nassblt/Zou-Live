# Changelog

## 2.20.0
- Bâtiments : façades en 3D, avec fenêtres dessinées sur les murs (motif « immeuble » pour les bâtiments hauts, « maison » pour les autres). Gratuit, sans clé ; les toits reprennent le même motif.
- Temps réel : les données sont publiées sur une branche dédiée (« data ») qui n'est plus redéployée à chaque passage. Le site les lit directement, avec repli sur l'ancien fichier. Les positions et retards se mettent à jour beaucoup plus vite, sans surcharger le déploiement du site.

## 2.19.0
- Bus en 3D : maquette détaillée (caisse arrondie blanche, bande bleue, bandeau de vitres et montants, six roues avec moyeux, phares, feux arrière, climatisation, plaque de ligne à la couleur de la ligne). Visible quand la carte est inclinée ; cliquer un bus en 3D ouvre sa fiche.

## 2.18.0
- Bus sur la route : la position GPS ne décale plus un bus de plus de 20 m de son tracé. Au-delà, le bus reste sur sa route au lieu de rouler sur une route voisine.
- Bâtiments en 3D : les bâtiments sont en volume, selon leur hauteur issue des données de la carte, en plan comme en vue satellite.

## 2.17.1
- Bus en volume : les bus reprennent la livrée des bus (caisse blanche, bande bleue, bandeau de vitres) au lieu de la couleur de leur ligne. Ils ont des proportions de bus (environ 12 m de long, 2,5 m de large, 3,2 m de haut).

## 2.17.0
- Vitesse des bus : entre deux arrêts, chaque bus suit un profil de vitesse calé sur son horaire réel. Il accélère au départ, ralentit dans les virages serrés et les ronds-points (d'après la courbure du tracé), puis arrive à l'heure prévue, en tenant compte du retard connu. Le type de route se reflète dans la durée du trajet : sur autoroute, la vitesse de croisière monte (plafonnée à 120 km/h).
- Arrêts : chaque arrêt est un petit panneau bleu au logo de bus, visible à partir du zoom 14 (point blanc en dessous). Cliquer le panneau ouvre la fiche de l'arrêt.

## 2.16.0
- Bus en volume : quand la carte est inclinée (vue plus réaliste, ou caméra qui suit un bus), les bus apparaissent en volume orienté selon leur cap, au lieu d'un sprite plat. En vue de dessus, ils redeviennent plats. Cliquer un bus en volume ouvre toujours sa fiche.

## 2.15.1
- Temps réel : la publication des données ne plante plus quand deux exécutions se chevauchent. En cas de refus, l'exécution repart de la dernière version du dépôt, reconstruit les positions et réessaie (jusqu'à 5 fois). Les positions et retards restent ainsi à jour au lieu de rester bloqués sur une vieille version.

## 2.15.0
- Bus en direct : un bus suivi par GPS avance maintenant le long de son tracé entre deux mesures, au lieu de rester figé puis de sauter. L'écart mesuré avec la position GPS est conservé et se recale en douceur à chaque nouvelle mesure.
- Une position GPS reste utilisée pendant 12 minutes (au lieu de 6), ce qui évite que les bus changent de mode à chaque cycle de mise à jour toutes les 10 minutes.

## 2.14.0
- Ligne : cliquer le nom d'un arrêt du tableau centre la carte sur cet arrêt (repère bleu, zoom 16). Le volet se réduit pendant ce temps à un résumé « Rouvrir le tableau ». Un clic sur le résumé rouvre le tableau complet.
- Tableau d'horaires : les arrêts sont regroupés par ville (une ligne de titre par commune traversée, dans l'ordre de passage du bus).
- Sens de circulation : chaque sens est nommé par ses villes de départ et d'arrivée (par exemple « Manosque → Veynes »).

## 2.13.0
- Ligne : recherche d'un numéro = tableau complet d'horaires. Un bloc par sens de circulation, avec tous les arrêts du sens dans l'ordre et une colonne par course.
- Le tableau suit le jour choisi (calendrier) : seules les courses qui roulent ce jour-là apparaissent. « · » indique un arrêt non desservi par la course.
- Cliquer un nom d'arrêt ouvre sa fiche.

## 2.12.0
- Itinéraire : la recherche propose une liste de départs, du plus tôt au plus tard à partir de l'heure choisie (par exemple Carpentras → Châteauneuf-de-Gadagne à 13 h : 13 h 50, 14 h 15, 14 h 30…), avec des trajets différents (par Avignon ou par L'Isle-sur-la-Sorgue).
- Filtres : correspondances (direct, une correspondance au maximum, toutes), « Les plus courts » (à 10 min près du plus rapide), et choix des lignes à utiliser. La liste reste toujours en ordre croissant de départ. Étiquettes « Le plus rapide » et « Moins de correspondances ».
- Réduction du panneau : le clic qui réduit le panneau n'atteint plus la carte (plus de sélection de commune par erreur).
- Calendrier vérifié : chaque course n'est proposée que les jours où son calendrier la fait rouler (semaine, week-end, jours précis, exceptions de dates).

## 2.11.0
- Itinéraire : nouvelle mise en page type Google Maps. Départ et arrivée empilés, bouton d'inversion à droite entre les deux, « + Ajouter une étape » en bas, et chaque étape ajoutée apparaît entre le départ et l'arrivée. Boutons bleus plus grands.
- Itinéraire : « Partir le… » remplace « Partir à… » : choix du jour dans le calendrier (limité aux dates couvertes par les horaires) et de l'heure. Un trajet affiche son jour.
- Onglet « Ligne » : saisir un numéro de ligne affiche son tracé et ses arrêts sur la carte.

## 2.10.1
- Itinéraire : le bouton « Réduire » est supprimé. Un clic en dehors du panneau le réduit au résumé, et le tracé reste affiché sur la carte. Un clic sur le résumé rouvre le détail.
- Bouton « Modifier » agrandi (pleine largeur, plus lisible).

## 2.10.0
- Itinéraire : le bus est tracé sur sa vraie route (forme GTFS de la course, coupée entre la montée et la descente), et non plus en segments droits entre arrêts.
- Carte : fond de carte en plan (rues, noms, parcs, OpenFreeMap, sans clé). Bouton « Satellite » pour basculer. Repli sur un fond uni si le plan n'est pas accessible.
- Suppression du bloc « Vue » (inclinaison et rotation) en haut à droite, et de la boussole ; le zoom reste.

## 2.9.0
- Accueil : les lignes du réseau ne sont plus affichées à l'ouverture. Restent les bus en service ; les lignes utilisées apparaissent seulement pour un itinéraire (ou une ligne choisie).
- Itinéraire : les fautes de frappe sont acceptées (« Digne les Bain » → Digne-les-Bains), avec indication du lieu reconnu.
- Itinéraire : le classement privilégie moins de correspondances (chaque bus de plus compte comme 15 min de trajet), avec 3 bus au maximum. Une alternative plus de 90 min plus lente n'est pas proposée.
- Itinéraire : durées en heures au-delà de 59 min (« 1 h 51 »), bouton pour inverser départ et arrivée.
- Itinéraire : une fois le trajet calculé, le formulaire se réduit en résumé (« Modifier », « Réduire ») pour laisser voir le tracé sur la carte.
- Itinéraire : détail par bus (ligne, direction, arrêts de montée et descente, durée), attente à chaque correspondance, et points de départ, correspondance et arrivée sur la carte.

## 2.8.0
- Itinéraire : bouton « Itinéraire » en haut. Saisir un départ et une arrivée (arrêt ou commune, avec suggestions), ajouter jusqu'à 4 étapes (par exemple une ville à traverser), et choisir « Partir maintenant » ou une heure de départ (demain si l'heure est passée).
- Calcul sur les horaires réels du jour, avec les retards et suppressions temps réel connus. Jusqu'à 3 options, chacune utilisant des bus différents.
- Pour chaque option : liste des bus à prendre, arrêts de montée et descente, marches à pied entre arrêts proches, et temps d'attente à chaque correspondance.
- Tracé de l'itinéraire affiché sur la carte (bus en couleur de ligne, marche en pointillés).
- Mise en page mobile : le bouton Itinéraire reste visible, le panneau défile au-dessus de la bannière temps réel.

## 2.7.2
- Tracés : seuls les tracés des lignes de bus sont conservés dans les données (les tracés ferroviaires, 873 formes, étaient encore présents dans le fichier sans être dessinés).

## 2.7.1
- Trains : plus aucune trace dans le logiciel (source ferroviaire désactivée retirée, libellés et tests nettoyés).
- Dessin du bus refait à partir de la structure de la photo de référence (climatisations du toit, vitres, bande diagonale, bande basse, roues), sans aucun logo, blason, plaque ni texte. Utilisé pour l'icône, le chargement et la fiche bus.

## 2.7.0
- Temps réel toutes les 10 minutes (minutes hors pics, que GitHub ignore moins), au lieu de toutes les 5 minutes.
- Horaires mis à jour deux fois par jour (02 h 20 et 14 h 20 UTC, soit 03 h 20 et 15 h 20 à Paris en hiver).
- Avertissement « temps réel ancien » à partir de 25 minutes.

## 2.6.2
- Documentation : section trains mise à jour (trains exclus du réseau).
- Mobile : titre « ZOU! Live » sur une seule ligne.

## 2.6.1
- Temps réel : la publication des données échouait (`git pull --rebase` bloqué par des modifications non commitées du runner). Corrigé avec `--autostash` dans les deux workflows. Cause de l'absence de bus en direct depuis la nuit.
- Le site signale maintenant un temps réel ancien (plus de 15 min) au lieu d'afficher une heure figée sans avertir.
- Alertes : entités HTML (`&nbsp;`) décodées, espaces rétablis.
- Mobile : le panneau « Vue » ne recouvre plus la barre du haut.

## 2.6.0
- Seules les lignes de bus sont affichées : les lignes ferroviaires (TER, Intermétropole en train) du fichier Express sont retirées à la construction des données, ainsi que leurs arrêts.
- Bus visibles sur la vue d'ensemble : chaque bus est un point de la couleur de sa ligne à faible zoom, et devient un bus dessiné en zoomant. Les points sont cliquables.
- Tests : filtre bus/trains ajouté.
- Nettoyage : règles CSS de l'ancienne version retirées, légende mise à jour.

## 2.5.0
- Icône du site (favicon) : bus de profil dessiné dans les couleurs de la livrée.
- Écran de chargement : un bus de profil roule sur une route droite, vers la droite (sens de la porte avant), pendant le chargement des horaires. Animation désactivée si le système demande moins de mouvement.

## 2.4.0
- Carte 3D : inclinaison et rotation réglables (panneau « Vue » et molette), bouton « Nord et vue à plat ».
- Bouton « Suivre ce bus depuis l'arrière » dans la fiche d'un bus : la caméra suit le bus et tourne avec son cap.
- Bus dessinés en vue de dessus, posés sur la chaussée et orientés selon leur sens de marche (plus de silhouettes de côté).
- Fiche bus : vues des deux flancs (côté droit avec la porte avant, côté gauche).
- Numéro de ligne affiché sous chaque bus sur la carte.
- Correctif : les étiquettes de ligne n'apparaissaient pas (propriété `icon-offset` invalide pour MapLibre).
- Mise à jour de l'affichage à 10 images par seconde pour un déplacement plus fluide.

## 2.3.0
- Bus redessinés : formes pleines et opaques, ombre au sol, vitres, roues, phares, éclair vert pour l'électrique.
- Plus de transparence sur les bus estimés (c'était l'effet « plastique à moitié transparent »).
- Dessin isolé dans `busart.mjs`, un type par modèle : midibus, autocar, articulé, autocar à étage.

## 2.2.0
- Mouvement des bus calculé sur le tracé de la route à chaque image : plus de trajet en ligne droite à travers les virages.
- Silhouettes proportionnées fixées (taille fixe, pas d'étirement).
- Quatre types de véhicules : midibus, autocar, bus articulé, autocar à étage.
- Lignes électriques sourcées : 600 (bus articulés Transdev), 630 (autocars à étage BYD, modèle probable), 620 et 653 (midibus, modèle probable), 902, 905, 910, 922 (Iveco Crossway Elec).

## 2.1.0
- Carte en vue satellite, avec les noms de lieux affichés par-dessus.
- Toutes les lignes ZOU! visibles en permanence (tracé coloré avec liseré blanc), cliquables.
- Communes invisibles mais cliquables : plus de contours bleus partout.
- Bus représentés par une silhouette proportionnée à leur modèle (midibus ou autocar), orientée dans le sens de la marche.
- Éclair vert et mention « électrique » pour les lignes dont une source publique précise la flotte électrique (902, 905, 910, 922, 620, 653).
- Bus à l'arrêt pendant sa durée d'arrêt réelle, puis accélération et freinage doux entre deux arrêts.
- Temps réel : décodage GTFS-RT officiel (gtfs-realtime-bindings). Le décodeur maison échouait sur les vrais flux.

## 2.0.0
- Données construites côté serveur (GitHub Actions) et servies par GitHub Pages : plus d'appels directs aux serveurs de la Région (cause probable du « Failed to fetch »).
- Horaires nocturnes, temps réel toutes les 5 minutes.
