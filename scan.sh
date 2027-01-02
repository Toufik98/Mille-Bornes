#!/usr/bin/env bash
# Secrets dans les fichiers, puis failles corrigées en amont dans les images construites par test.sh.
set -euo pipefail
cd "$(dirname "$0")"
docker run --rm -v "$PWD:/src:ro" ghcr.io/gitleaks/gitleaks:v8.30.1 dir /src --redact --no-banner
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
for file in */Dockerfile; do
  image=ghcr.io/toufik98/rafalune-${file%/*}:${TAG:-dev}
  echo "$image"
  docker save -o "$archive" "$image"
  docker run --rm -v "$archive:/image.tar:ro" -v grype-db:/db -e GRYPE_DB_CACHE_DIR=/db \
    anchore/grype:v0.124.0 docker-archive:/image.tar --only-fixed --fail-on critical -q
done
