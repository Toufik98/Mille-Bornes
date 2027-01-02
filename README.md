# Rafalune

[English](README.en.md)

Jeu de plateau au tour par tour, dans le navigateur, seul ou de 2 à 4 joueurs.

Jouer : https://tferhat.com/projects/rafalune/

## Démarrer

Prérequis : Docker avec Compose.

```sh
cp .env.example .env
docker compose up -d --build --wait
```

Ouvrir http://localhost:8080/projects/rafalune/. Arrêter : `docker compose down`, avec `--volumes` pour effacer aussi
les parties. En cas de problème : `docker compose ps`, puis `docker compose logs`.

## Tester

`./test.sh` construit les images, lance leurs tests puis essaie une copie de l'ensemble, sans toucher à l'instance
lancée ni à ses données. `E2E=1 ./test.sh` y ajoute les essais de navigateur, dans Chromium, après `npm ci` et
`npx playwright install chromium` dans `web/`. `./scan.sh` cherche ensuite des secrets et des failles connues. La CI
lance tout.

## Architecture

```mermaid
flowchart LR
  V[Navigateur] --> P[Caddy]
  P -->|/projects/rafalune/| W[rafalune-web : page]
  P -->|/projects/rafalune/api/, WebSocket compris| A[rafalune-api : FastAPI, un seul processus]
  A --> D[(parties : SQLite)]
```

`/projects/rafalune/health` donne l'état et la version, `/projects/rafalune/api/openapi.json` le schéma de l'API ;
[docs/api.md](docs/api.md) décrit la partie. La page (`web/src/`) est en TypeScript, sans framework ; toute vue du
plateau suit l'interface de `web/src/vue.ts`.

## Limite connue

Un code de salon inconnu n'est signalé qu'après le choix de l'équipage.

## Deux générations

- **Rafalune** (`api/`, `web/`) : le jeu actuel, avec ses propres règles.
- **Mille Bornes, 2023** (`ancien/`) : une ébauche, gardée telle quelle. Ses routes répondent un message fixe et la page
  n'a qu'un bouton : le jeu n'y est pas programmé, même si [son README](ancien/README.md) l'annonce. Rafalune n'en
  reprend rien.
