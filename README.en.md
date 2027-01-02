# Rafalune

[Français](README.md)

A turn-based board game for the browser, alone or with 2 to 4 players.

Play: https://tferhat.com/projects/rafalune/en/

## Start

Requires Docker with Compose.

```sh
cp .env.example .env
docker compose up -d --build --wait
```

Open http://localhost:8080/projects/rafalune/. Stop with `docker compose down`; add `--volumes` to delete the games too.
If something fails: `docker compose ps`, then `docker compose logs`.

## Test

`./test.sh` builds the images, runs their tests, then tries a separate copy of the application; your running instance
and its data are left alone. `E2E=1 ./test.sh` adds the browser tests, in Chromium, after `npm ci` and
`npx playwright install chromium` in `web/`. `./scan.sh` then looks for secrets and known vulnerabilities. CI runs
everything.

## Architecture

See the diagram in [README.md](README.md). `/projects/rafalune/health` reports status and version,
`/projects/rafalune/api/openapi.json` describes the API;
[docs/api.md](docs/api.md) (in French) covers the game itself. The page (`web/src/`) is TypeScript without a framework;
every board view follows the interface in `web/src/vue.ts`.

## Known limit

An unknown room code is only reported after you have chosen a crew.

## Two generations

- **Rafalune** (`api/`, `web/`): the current game, with its own rules.
- **Mille Bornes, 2023** (`ancien/`): a rough draft, kept as it was. Its routes return a fixed message and the page has
  a single button: the game itself is not implemented, even though [its README](ancien/README.md) says otherwise.
  Rafalune reuses none of it.
