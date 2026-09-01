#!/bin/sh
# Runs automatically before nginx starts (nginx's official image executes
# every executable script in /docker-entrypoint.d/). Substitutes the
# ${EXPO_PUBLIC_API_URL}/${EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID} placeholders
# baked into index.html at build time with the real values from this
# container's environment (see app/Dockerfile and the k8s Deployment's
# envFrom: configMapRef/secretRef — same key names as app/.env.example, on
# purpose, so there's one name to remember). Runs fresh on every container
# start, so restarts/redeploys always pick up the current values.
set -eu

: "${EXPO_PUBLIC_API_URL:=}"
: "${EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID:=}"
export EXPO_PUBLIC_API_URL EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID

envsubst '${EXPO_PUBLIC_API_URL} ${EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID}' \
  < /usr/share/nginx/html/index.html > /tmp/index.html.rendered
mv /tmp/index.html.rendered /usr/share/nginx/html/index.html
