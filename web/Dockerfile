FROM node:26-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build

FROM caddy:2-alpine AS base
# setcap -r : avec cap_drop ALL et no-new-privileges, le binaire ne démarre pas sinon.
RUN apk upgrade --no-cache && setcap -r /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /web/dist /srv
USER 10001

FROM build AS check
RUN npm run check && npm test
# Budget de la page 2D : 80 ko compressés, 3D non comprise.
RUN total=0; for f in $(find dist/app -name '*.js' -not -path 'dist/app/vue3d/*') dist/style.css dist/secours.js dist/index.html; do total=$((total + $(gzip -9c "$f" | wc -c))); done; \
  echo "page : $total octets compressés"; [ "$total" -le 80000 ]
RUN relief=$(gzip -9c dist/app/vue3d/index.js | wc -c); echo "3D : $relief octets compressés"; [ "$relief" -le 220000 ]

FROM base AS test
# Cette copie oblige à passer par l'étape précédente.
COPY --from=check /web/package.json /tmp/
RUN caddy validate --config /etc/caddy/Caddyfile && test -s /srv/index.html

FROM base
EXPOSE 8080
