FROM caddy:2-alpine AS base
# setcap -r : avec cap_drop ALL et no-new-privileges, le binaire ne démarre pas sinon.
RUN apk upgrade --no-cache && setcap -r /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY site /srv
USER 10001

FROM base AS test
RUN caddy validate --config /etc/caddy/Caddyfile && test -s /srv/index.html

FROM base
EXPOSE 8080
