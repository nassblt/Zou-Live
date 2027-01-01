# ZOU! Live

Carte des bus ZOU! (Région Sud) : arrêts, lignes, communes et bus en mouvement.
Clic sur une commune : les lignes qui la desservent, les bus qui s'y trouvent et les passages de l'heure.

Aucun serveur à payer. Le site est statique (GitHub Pages) ; GitHub Actions télécharge les données officielles.

## Mise en place (une seule fois, environ 10 minutes)

1. Créez un dépôt GitHub public et déposez-y tout le contenu de ce dossier.
2. **Settings → Actions → General → Workflow permissions** : cochez *Read and write permissions*.
3. **Settings → Pages** : *Source* = *Deploy from a branch*, branche `main`, dossier `/ (root)`.
4. **Actions → Horaires ZOU! → Run workflow** : lancez-le une fois pour créer `data/network.json`.
5. Le workflow **Temps réel ZOU!** tourne ensuite toutes les 5 minutes.
6. Le site est disponible à `https://<votre-pseudo>.github.io/<nom-du-depot>/`.

## Fonctionnement

| Fichier | Produit par | Fréquence |
|---|---|---|
| `data/network.json` | `scripts/build-static.mjs` (GTFS ZOU!) | chaque nuit |
| `data/communes.geojson` | `scripts/build-static.mjs` (geo.api.gouv.fr) | chaque nuit |
| `data/rt.json` | `scripts/build-realtime.mjs` (GTFS-RT) | toutes les 5 min |

Les sources sont listées dans `scripts/sources.mjs`. Les bus sont animés entre leurs arrêts selon l'horaire
et le retard annoncé. Une position GPS remplace l'estimation quand un flux en fournit une.

## Limites connues

- **Fraîcheur.** GitHub Actions ne descend pas sous 5 minutes. Le temps réel est donc mis à jour toutes les 5 à 15 minutes ; entre deux mises à jour, les bus restent estimés.
- **Positions GPS.** Seule la ligne ZOU! Proximité a un flux GPS, et il est communautaire (My Bus Finder), pas publié par la Région.
- **Communes.** Seuls les départements listés dans `COMMUNE_DEPARTEMENTS` sont couverts (PACA, Drôme, Isère).
- **Trains exclus.** Le GTFS Express mélange bus et trains ZOU! TER : seules les lignes de bus (types GTFS 3, 200-299, 700-799) sont gardées, avec leurs arrêts (`scripts/lib/gtfs.mjs`). Le fichier ferroviaire séparé reste désactivé.
- **Scolaire.** Les lignes scolaires ne sont pas incluses (URL de téléchargement non retrouvée).
- Si une URL officielle change, le workflow signale l'erreur dans `data/meta.json` ou `data/rt.json` ; il faut alors mettre à jour `scripts/sources.mjs`.

## Tests

```bash
npm install
npm test
```

Les tests construisent des données GTFS factices et vérifient le pipeline complet (construction, temps réel, calcul des bus et des passages).
