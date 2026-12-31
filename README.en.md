# Skerra

[Français](README.md)

A turn-based board game project for the browser. **In development**: nothing is online yet.

## Start

Requires Docker with Compose.

```sh
cp .env.example .env
docker compose up -d --build --wait
```

Open http://localhost:8080/projects/skerra/. Stop with `docker compose down`; add `--volumes` to delete the games too.
If something fails: `docker compose ps`, then `docker compose logs`.

## Test

`./test.sh` builds the images, runs their tests, then tries a separate copy of the application; your running instance
and its data are left alone. `./scan.sh` then looks for secrets and known vulnerabilities. CI runs both.

## Architecture

See the diagram in [README.md](README.md). `/projects/skerra/health` reports status and version,
`/projects/skerra/api/openapi.json` describes the API.

## Two generations

- **Skerra** (`api/`, `web/`): the game in development, with its own rules.
- **Mille Bornes, 2023** (`ancien/`): a rough draft, kept as it was. Its routes return a fixed message and the page has
  a single button: the game itself is not implemented, even though [its README](ancien/README.md) says otherwise.
  Skerra reuses none of it.
