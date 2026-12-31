#!/usr/bin/env bash
# Tests de chaque image, puis essai de l'ensemble. Identique sur le poste et en CI.
# Projet Compose séparé et port libre : l'instance locale et ses données ne bougent pas.
set -euo pipefail
cd "$(dirname "$0")"
export TAG=${TAG:-dev} COMPOSE_PROJECT_NAME=skerra-test PORT=0
trap 'docker compose --profile jobs --profile test down --volumes --rmi local' EXIT
docker compose --profile test build
docker compose up -d --wait
address=$(docker compose port proxy 8080)
get() { curl -fsS --retry 5 --retry-connrefused --retry-delay 1 "http://${address}/projects/skerra$1"; }

get / | grep -q '<base href="/projects/skerra/">'
get /un/lien/profond | grep -q '<base href="/projects/skerra/">'
get /health | grep -q "\"version\":\"$TAG\""
if get /absent.js 2>/dev/null; then echo "Un fichier absent doit répondre 404" >&2; exit 1; fi
get /api/openapi.json | grep -q '"openapi"'
# À travers le proxy, au chemin public.
docker compose exec -T skerra-api python -c '
from websockets.sync.client import connect
with connect("ws://proxy:8080/projects/skerra/api/v1/ws") as ws:
    assert "presents" in ws.recv()
    ws.send("bonjour")
    assert "bonjour" in ws.recv()'
