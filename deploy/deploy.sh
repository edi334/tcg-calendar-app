#!/bin/bash
# Builds, pushes and rolls out the app's images. This is the only sanctioned
# way to change the cluster from this repo: it restarts existing deployments
# in one namespace and never applies, edits or deletes manifests.
#
# Usage: deploy/deploy.sh [backend] [web] [downloads]   (default: backend web)
set -euo pipefail
cd "$(dirname "$0")/.."

CONTEXT=microk8s
NAMESPACE=tcg-calendar-app
URL=https://calendar.tcg.edicz.com
k() { kubectl --context "$CONTEXT" -n "$NAMESPACE" "$@"; }

[ $# -gt 0 ] || set -- backend web

# Sets DIR, DEPLOYMENT and CHECK for one target.
target() {
  case "$1" in
    backend)   DIR=backend;        DEPLOYMENT=backend;                    CHECK=/api/health ;;
    web)       DIR=app;            DEPLOYMENT=web;                        CHECK=/ ;;
    downloads) DIR=downloads-site; DEPLOYMENT=tcg-calendar-app-downloads; CHECK=/downloads ;;
    *) echo "Unknown target: $1 (expected backend, web or downloads)" >&2; exit 1 ;;
  esac
}

# Check everything up front so a typo can't leave a half-finished deploy.
for t in "$@"; do
  target "$t"
  [ -f "$DIR/build.sh" ] || { echo "Missing $DIR/build.sh (gitignored, holds the registry host)" >&2; exit 1; }
  k get deployment "$DEPLOYMENT" >/dev/null
done

git fetch -q origin main
if [ -n "$(git status --porcelain)" ] || [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "Refusing to deploy: commit and push first, so what's live is always on origin/main." >&2
  exit 1
fi
echo "Deploying $(git log -1 --format='%h %s'): $*"

# Build and push everything before restarting anything. -e matters: without
# it, build.sh would push the previous image after a failed build.
for t in "$@"; do
  target "$t"
  # The downloads image carries the APK itself; get the latest one first.
  if [ "$t" = downloads ]; then "$DIR/fetch-apk.sh"; fi
  echo "==> $t: build and push"
  (cd "$DIR" && bash -e ./build.sh)
done

for t in "$@"; do
  target "$t"
  # Images are all tagged :latest, so this digest is what a rollback needs.
  echo "==> $t: replacing $(k get pods -l "app=$DEPLOYMENT" -o jsonpath='{.items[0].status.containerStatuses[0].imageID}')"
  k rollout restart "deployment/$DEPLOYMENT"
  k rollout status "deployment/$DEPLOYMENT" --timeout=180s
  curl -fsS -o /dev/null --max-time 60 --retry 5 --retry-all-errors "$URL$CHECK"
  echo "==> $t: live, $URL$CHECK responds"
done
