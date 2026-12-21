# TCG Calendar App — Downloads Site

A tiny, standalone website that shows the latest finished **production**
Android build and serves its APK. The APK is part of the image, because EAS
deletes builds after 30 days. **After each new Android build, run
`deploy/deploy.sh downloads`** to publish it.

It's a plain Express server (`src/server.js`), no build step, no framework.
Responsive down to small phones and centered/readable on desktop.

## Public-internet hardening

This is meant to be reachable from the open internet with no login (the
question of whether an APK link needs a password came up while building it —
the APK doesn't contain any secrets: everything baked into the client bundle
is `EXPO_PUBLIC_*`/Firebase config that's meant to be public). Given that, it
ships with:

- `helmet` — CSP, `X-Frame-Options`, HSTS, and the other standard security
  headers, all served from a same-origin `/style.css` (no inline `<style>`,
  so the default CSP needs no relaxing).
- `express-rate-limit` — 30 req/min/IP on `/` and `/download/:profile`.
  `/healthz` is excluded so k8s liveness/readiness probes aren't throttled.
- `app.set("trust proxy", 1)` so rate limiting reads the real client IP from
  behind your ingress instead of the ingress's own IP. Adjust the hop count
  if you ever add another proxy layer in front.
- `<meta name="robots" content="noindex, nofollow">` so it doesn't end up in
  search results.
- Minimal attack surface: a page, its stylesheet, one fixed file and
  `/healthz`. No body parsing, no static directory, no secrets.

## How it finds builds

`fetch-apk.sh` asks EAS for the newest finished production build (using the
minimal project in `eas-project/`), downloads it, checks it's an intact APK,
and writes `apk/app.apk` and `apk/build.json` (both gitignored). It needs
`jq` and an `eas login` on the machine that deploys. The running site never
contacts EAS.

## Config

- `PORT` — optional, defaults to `3001`.
- `BASE_PATH` — optional, e.g. `/downloads`. Set this when the site is routed
  behind an Ingress on a shared host at a sub-path rather than the domain
  root — every link/route in the page is built from it, so it works
  correctly either way. Leave unset to serve at `/`.

## Local run

```bash
npm install
./fetch-apk.sh
npm start
```

## Deploying

`deploy/deploy.sh downloads` from the repo root: fetches the APK, builds and
pushes the image, restarts the deployment. No k8s manifests live in this repo;
the Deployment exposes port `3001` and sets `BASE_PATH`.
