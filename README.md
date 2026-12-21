# TCG Calendar App

A calendar for Magic: The Gathering and Flesh and Blood tabletop events happening
between Timișoara, Romania and Vienna, Austria — filtered to just the event types
that matter:

- **Magic**: Prerelease, Regional Championship Qualifier, Store Championship
- **Flesh and Blood**: Prerelease, Skirmish, Pro Quest, Battlegrounds,
  Road to Nationals
- **Big Events**, worldwide and spanning several days: Magic's World
  Championship, Pro Tours, Limited Championship, MagicCons, Spotlight Series
  and Regional Championships; Flesh and Blood's World Championship, Pro Tours,
  Callings and World Premieres

Sign in with Google to set a home address and build **Trips** — named groups of
one or more events — with a one-tap "Drive there" button that opens Google Maps
with a driving route from home through every store in the trip, so you can chain
a weekend of events into one drive.

Two parts:

- **`backend/`** — a small Node/TypeScript service that pulls events from
  Wizards' and Legend Story Studios' own store-locator endpoints, normalizes
  them into one schema, stores them in Postgres, and serves them over a REST
  API. Also handles Google sign-in (verifies the ID token, issues its own
  session JWT) and owns the `trips`/`users` data. Fetching events runs as its
  own separate process/job (`src/jobs/runOnce.ts`), not inside the API
  server — see "Running the backend" below.
- **`app/`** — an Expo (React Native) app — iOS, Android, and Web from one
  codebase — with a month calendar view, an agenda list, filters, a Big Events
  tab (grouped by kind or by month, filterable by continent), a Trips tab, and a Profile tab.

## How the data is sourced

Neither game has an official public API. Both locator websites, however, call
their own backend endpoints directly from the browser, and those turned out to
return structured data rather than requiring HTML scraping:

- **Wizards** (`locator.wizards.com`) is a React Router 7 app; its search results
  come from `GET /search.data?...`, encoded in React Router's "turbo-stream"
  wire format (decoded with the `turbo-stream` npm package). Event-type
  categories (Prerelease, RCQ, Store Championship, etc.) are stable tag slugs
  returned in the same response's taxonomy, so filtering matches on those tags
  rather than on event titles (which stores can name however they like).
- **Flesh and Blood** (`fabtcg.com/locator`) calls a plain JSON REST API at
  `fabtcg.com/api/fab/v1/locator/events/`. Event-type names rotate every
  season/set (e.g. "Usurp the Shadow Throne Pre-Release"), so filtering matches
  on keywords ("Pre-Release", "Skirmish", "Pro Quest", "Battlegrounds",
  "Road to Nationals") instead of exact titles.
  Its `start_time` field always carries a bogus `+12:00` offset regardless of
  the event's real location (Legend Story Studios is NZ-based) — the backend
  strips that and reconstructs the correct UTC instant from the venue's actual
  country time zone. The locator itself has no per-event permalink page (it's
  an embedded map with inline details), but its client-side router will
  deep-link straight to a specific event's detail modal given
  `?tab=event&search=<address>&eventId=<id>` — `eventId` alone silently falls
  back to a generic "near you" list, it only resolves to the right event when
  `search` also happens to surface it, which the event's own address reliably
  does. "View original listing" prefers a real link when the source gives us
  one (e.g. a Facebook event), and falls back to that locator deep link
  otherwise — see `buildLocatorUrl` in `backend/src/sources/fabLocator.ts`.

These are undocumented endpoints, not a published API — if either site changes
its frontend architecture, the corresponding fetcher in `backend/src/sources/`
may need updating. Both fetchers fail independently: if one source throws or
comes back with zero events, the sync job logs it and leaves that source's
existing events untouched (no pruning, so they stay in users' trips and don't
re-trigger "new event" notifications next run), while the other source still
syncs and prunes its own cancelled events normally. The per-source outcome
(`ok` / `failed` / `empty`) is in the job's log line and in `POST /api/sync`'s
response.

**Wizards' locator only searches up to 100 miles (~160km) around a point.**
Asking for more returns a redirect instead of events (React Router encodes it
as a `202` with a `SingleFetchRedirect` body) — this is what silently stopped
all Magic events in late November 2026, when a previously harmless cap became
a hard limit. `wizardsLocator.ts` therefore clamps `RADIUS_KM` to 100 miles per
search, and pages using the `pageSize` the server reports, since that cap has
changed too (100 → 50). FAB has no such limit (tested up to 5000km). To cover a
wider area for Wizards, `ORIGIN_QUERY`
accepts several waypoints separated by `;` (each entry can itself contain
commas, e.g. `Timisoara, Romania;Budapest, Hungary;Vienna, Austria`) —
`wizardsLocator.ts` queries each one and merges/dedupes results by event ID.
Effective coverage is the *union* of ~160km circles around each waypoint, not
a true `RADIUS_KM`-radius circle around a single point, so waypoints roughly
200km apart give solid overlap along a corridor. FAB only ever uses the first
entry (its own radius already works correctly). Each event's `distanceKm` is
recomputed via the haversine formula from the *first* waypoint's geocoded
coordinates (not the API's own per-event `distance`, which is relative to
whichever waypoint's search happened to find it), so the figure shown in the
app stays consistent regardless of which waypoint surfaced an event.

**Big Events come from web pages, not an API** (`magicBigEvents.ts`,
`fabBigEvents.ts`). Each page is its own source, so one breaking doesn't
affect the others:

| Source | Page |
| --- | --- |
| Spotlight Series | `magic.gg/spotlight` |
| MagicCons, Pro Tours, Worlds, Limited Championship | the yearly announcement, found through the "MagicCons in &lt;year&gt;" link in magic.gg's menu |
| Regional Championships | the "Regional Championship Promos" articles listed on `magic.gg/news` |
| Callings, Pro Tours, Worlds, World Premieres (FAB) | `fabtcg.com/organised-play` (blocked from the cluster, like the locator) |

The pages are matched on their wording, since magic.gg's CSS classes change
with every release. If a source keeps logging `empty` or `failed`, its page was
probably reworded. They only publish days, so a big event is stored with
`startTime` at noon UTC on its first day plus an `endDate`, and clients never
show an hour for it. `eventType` is always `big_event`; `bigEventType` holds the
kind, and is only used to group the Big Events tab. `GET /api/events` leaves big
events out unless asked (`include=big_events`), because Android builds up to 13
crash on event types they don't know. Later builds ignore unknown types.

**Wizards' raw API gives no country field at all** (FAB's does — a plain ISO
alpha-2 code like `"RO"`). `syncEvents.ts` backfills it via reverse geocoding
(`backend/src/geo/nominatim.ts`, Nominatim's `/reverse`, rate-limited to
~1req/s per that API's usage policy) using each event's own lat/lng, caching
the result per venue against whatever's already in the DB, so only genuinely
new venues get geocoded on any given run. First sync
after this lands will be slower (about a second per venue); after that it's
just new venues.

**If FAB sync fails with a 403 on a server deploy:** `fabtcg.com`'s origin
blocks requests from known hosting/datacenter IP ranges outright (a bare
"403 Forbidden" straight from its load balancer, not a bot-detection page —
confirmed this isn't a missing-header issue, since the exact same request
with the exact same headers succeeds from a residential IP). This is common
across cloud providers, not specific to any one host. There's no code fix for
an IP-range block; if you hit this, set `FAB_PROXY_URL` (`backend/.env.sync`
locally, or the `FAB_PROXY_URL` key in the k8s Secret on the server) to an
HTTP/HTTPS/SOCKS proxy URL — a VPN client's local proxy, or a proxy service
— with a non-datacenter exit IP, and FAB requests will route through it
instead of connecting directly. Leave it unset to connect directly (the
default); Wizards/MTG sync is unaffected either way.

## Running the backend

```bash
cd backend
cp .env.example .env
docker compose up --build
```

This starts three things: Postgres, the API server (`backend`, migrations run
automatically on boot), and `sync` — a container that runs the event fetch
once immediately and then loops every 6h (see `docker-compose.yaml`). The API
server itself never fetches events; it only serves whatever's already in the
DB. The API listens on `http://localhost:4000`.

Without Docker, point `DATABASE_URL` in `.env` at your own Postgres and run:

```bash
npm install
npm run db:migrate
npm run dev        # API server only — doesn't fetch events
npm run sync:once   # fetches events once, in a separate terminal/whenever you want fresh data
```

`npm run sync:once` (and the `sync` container above) both run
`src/jobs/runOnce.ts` — the same script that runs in production, on a
computer outside the cluster (see "Where the sync runs"). It's self-contained: it runs pending
migrations itself, fetches from both sources, upserts, prunes stale events,
sends any new-event push notifications, then exits.

`npm run sync:once` reads `backend/.env.sync` instead of `.env` (see
`.env.sync.example`) — a separate file from the API server's, so you can
point the sync job at different config (e.g. a `FAB_PROXY_URL`) without
touching what the server uses. `cp .env.sync.example .env.sync` to set it up;
it's gitignored like `.env`.

Useful endpoints (full interactive docs at `GET /api/docs`):

- `GET /api/health`
- `GET /api/events?game=mtg,fab&type=prerelease,rcq,store_championship,skirmish,pro_quest,battlegrounds,road_to_nationals,big_event&include=big_events&from=&to=`
- `GET /api/events/:id`
- `GET /api/meta` — origin location + search radius
- `POST /api/sync` — manual re-sync, requires header `x-sync-token: <SYNC_TOKEN>`
- `POST /api/auth/google` — `{ idToken }` → `{ token, user }`
- `GET /api/me` / `PUT /api/me` — profile (requires `Authorization: Bearer <token>`)
- `GET/POST /api/trips`, `PATCH/DELETE /api/trips/:id`,
  `POST /api/trips/:id/events`, `DELETE /api/trips/:id/events/:eventId` — all
  require `Authorization: Bearer <token>`

Config (`backend/.env`, see `.env.example`): `ORIGIN_QUERY` and `RADIUS_KM`
control the search corridor — one radius, in km, applied to both the MTG and
FAB sources (Wizards' locator API takes miles, so the backend converts
internally); `GOOGLE_WEB_CLIENT_ID`/`GOOGLE_IOS_CLIENT_ID`/`GOOGLE_ANDROID_CLIENT_ID`
and `JWT_SECRET` control sign-in (see below); `RUN_MIGRATIONS_ON_STARTUP`
(default `true`) controls whether the API server and the sync job each run
pending migrations on startup — see the Kubernetes section for when to turn
it off. How often events get re-fetched is no longer an env var — locally
it's the `sleep` in `docker-compose.yaml`'s `sync` service, in production
it's the schedule on the external computer (see "Where the sync runs").

## Running the app

```bash
cd app
cp .env.example .env   # EXPO_PUBLIC_API_URL, defaults to http://localhost:4000
npm install
npm run web       # or: npm run ios / npm run android
```

Note: on an Android emulator, `localhost` refers to the emulator itself, not
your host machine — set `EXPO_PUBLIC_API_URL` to `http://10.0.2.2:4000`
instead. On a physical device, use your machine's LAN IP.

## Running on your phone

The whole app requires Google sign-in now, and that interacts with how you
run it on a real device — read the note at the end before picking a path.

**1. Find your laptop's LAN IP** (so the phone can reach the backend —
`localhost` on the phone means the phone itself, not your laptop):

```bash
ipconfig getifaddr en0   # macOS, prints something like 192.168.1.42
```

**2. Point the app at your laptop** — set both of these to that IP, then
restart any running `expo start`:

```
# app/.env
EXPO_PUBLIC_API_URL=http://192.168.1.42:4000
```

Make sure the backend is actually running and reachable (`docker compose up`
in `backend/`, or `npm run dev`) — `curl http://192.168.1.42:4000/api/health`
from another device on the same network is a quick way to confirm before
involving the phone at all.

**3. Install Expo Go** on your phone — free, from the App Store (iOS) or Play
Store (Android).

**4. Start Metro and connect:**

```bash
cd app
npx expo start
```

This prints a QR code in the terminal.
- **iOS**: scan it with the Camera app.
- **Android**: scan it from inside the Expo Go app ("Scan QR code").
- Both need the phone on the **same Wi-Fi network** as your laptop.
- **Android over USB instead of Wi-Fi**: enable Developer Options →
  USB debugging on the phone, plug it in, confirm the laptop sees it with
  `adb devices`, then press `a` in the `expo start` terminal — Expo tunnels
  the connection over the cable via `adb reverse` automatically. iOS has no
  equivalent for Expo Go; it needs Wi-Fi (or `npx expo start --tunnel`, which
  works over any network but is slower to load).

**⚠️ Google sign-in likely won't work inside Expo Go itself.** Expo Go
redirects OAuth back into the app via its own `exp://...` URL scheme, and the
Google OAuth client you created is a **Web application** client — Google only
allows `http`/`https` redirect URIs for that client type, not `exp://`. So
you'll hit the sign-in screen, but tapping the button will fail.

Two ways around it:
- **Easiest today**: open the **web** build in your phone's browser instead
  of using Expo Go — `npm run web` on the laptop, then visit
  `http://192.168.1.42:8081` in Safari/Chrome on the phone (same Wi-Fi). Add
  that same URL as an extra Authorized JavaScript origin *and* redirect URI
  on your existing Web OAuth client in Google Cloud Console, next to
  `http://localhost:8081`. No new Google Cloud setup beyond that one line.
- **True native app later**: create the iOS/Android OAuth client types (see
  "Google sign-in setup" above) and build a custom dev client with EAS Build
  or Xcode/Android Studio — Expo Go can't use those either, only a real
  native build can.

## Google sign-in setup

There's no password system — just Google. This needs one thing from you that
I can't do on your behalf: a Google Cloud OAuth client. It's free (no billing,
no Maps/Directions API key needed — "Drive there" uses Google's free public
Maps deep-link URLs).

1. Go to [console.cloud.google.com](https://console.cloud.google.com/), create
   or pick a project.
2. **APIs & Services → OAuth consent screen**: choose "External", fill in an
   app name and your email as support/developer contact. Leave it in
   "Testing" status and add your own Google account under "Test users" — no
   need to publish or verify it for personal use.
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Type **Web application**.
   - Authorized JavaScript origins: `http://localhost:8081`
   - Authorized redirect URIs: `http://localhost:8081`
     (if sign-in fails, Expo/Google's error page shows the exact redirect URI
     it actually used — add that literal value if it differs)
   - Save, copy the client ID (`xxxx.apps.googleusercontent.com`) into
     **both** `backend/.env`'s `GOOGLE_WEB_CLIENT_ID` and `app/.env`'s
     `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
4. That's enough to sign in via `npm run web`. iOS/Android need their own
   OAuth client (type "iOS"/"Android", no secret, keyed to the app's bundle
   ID/package name) once you're ready to test native builds — same
   Credentials page, then fill `GOOGLE_IOS_CLIENT_ID`/`GOOGLE_ANDROID_CLIENT_ID`
   (backend) and their `EXPO_PUBLIC_...` counterparts (app).

**Android specifically** needs two extra things beyond the client ID, both
one-time setup:
- The client's **SHA-1 certificate fingerprint** (`eas credentials` →
  Keystore → view details) — Android clients are validated by package name +
  SHA-1, not a redirect URI list like Web clients have.
- The redirect scheme registered in `app.json`'s `android.scheme` to match
  the client ID (see below) — without it, Google completes the redirect
  correctly after sign-in, but nothing on the OS catches it, and the browser
  just dead-ends on a blank google.com instead of returning to the app.

  `expo-auth-session`'s Google provider defaults the native redirect to
  `<applicationId>:/oauthredirect` (i.e. the app's package name). We
  initially tried enabling **"Enable Custom URI Scheme"** on the Android
  client and overriding the redirect to the app's own custom `scheme`
  instead — that *can* work, but Google enforced it inconsistently in
  practice (worked once, then rejected the identical request on a later
  attempt). The reliable fix: Google's Android/iOS OAuth clients inherently
  trust a redirect using the **reversed-client-ID** scheme —
  `com.googleusercontent.apps.<client-id-without-the-.apps.googleusercontent.com-suffix>`
  — with no toggle required, since only the legitimate owner of that client
  ID could derive it. `auth.tsx`'s `nativeGoogleRedirectUri()` computes this
  from whichever client ID applies to the current platform, and
  `app.json`'s `android.scheme` registers the matching intent filter (this
  value is tied to the Android client ID — if you ever regenerate that
  client, update this to match the new one).
- Also needs a route matching the redirect path, or `expo-router` shows its
  own "Unmatched Route" screen when the redirect lands — see
  `app/app/oauthredirect.tsx`.

Also set `JWT_SECRET` in `backend/.env` to a long random string — this signs
the app's own 30-day session tokens after Google verification.

A Web application client ID is already wired into `backend/.env` and
`app/.env` for local dev. The Google Cloud Console download also includes a
`client_secret` — that's for server-side authorization-code exchange, which
this app doesn't use (the app requests an ID token directly and the backend
verifies it), so the secret is never referenced anywhere in this repo. Don't
paste it into either `.env` file.

## Push notifications for new events

On the Profile screen, pick which event types you care about ("Notify me
about"). Whenever the sync job adds newly-discovered events of a subscribed
type, you get **one** push notification summarizing everything new from that
sync run (e.g. "3 new events — 2 Skirmish, 1 Prerelease"), never one per
event.

How it fits together:
- `backend/src/db/schema.ts` — `notification_subscriptions` (user ↔ event
  type) and `push_tokens` (device ↔ Expo push token) tables.
- `backend/src/jobs/syncEvents.ts` — diffs which event ids are new before
  upserting, then calls `notifyNewEvents()`.
- `backend/src/notifications/notifyNewEvents.ts` — groups the new events by
  each subscribed user's chosen types and builds one summarized message per
  user (not per event).
- `backend/src/notifications/push.ts` — sends via Expo's free push API
  (`https://exp.host/--/api/v2/push/send`), logs what Expo rejected and why,
  and forgets devices that no longer exist. The backend needs no credentials,
  but **Expo does**: Android delivery needs a Firebase service account key
  (FCM V1) uploaded to the EAS project (`eas credentials` → Android →
  production → Google Service Account). Without it every push is rejected
  with `InvalidCredentials`.
- `app/src/components/PushNotificationRegistrar.tsx` — on native (iOS/
  Android), requests notification permission and registers the device's Expo
  push token with `POST /api/me/push-token` once signed in.

Push notifications only work in the native iOS/Android app (via a real
device or `expo-notifications`-capable build) — there's no web push support,
so the Profile screen shows a note there instead. `expo-notifications` is
also only ever imported dynamically, gated to native platforms; its web
shim isn't SSR-safe (it touches `localStorage` at import time), which is
also why `app.json`'s `web.output` is `"single"` rather than `"static"`.

## Deploying to Kubernetes

The K8s manifests aren't kept in this repo — they live only on the k8s
server, maintained by hand there. To release new code, commit and push, then:

```bash
deploy/deploy.sh                 # backend and web
deploy/deploy.sh downloads       # after every new Android build; or any of: backend web downloads
```

It runs each part's own `build.sh` (gitignored, holds the registry host),
restarts the matching deployment, waits for it, and checks the public URL. It
only restarts existing deployments; manifest changes are still made directly on
the server. It prints the digest of each image it replaces, for rollbacks.

What's deployed there: a `Namespace` (`tcg-calendar-app`), a `ConfigMap` +
`Secret` (`backend-config`/`backend-secrets`, env-injected via
`envFrom`), and a `Deployment`/`Service` for the API server. The API server
never fetches events, it only serves what's already in Postgres, and runs
pending migrations on startup (`RUN_MIGRATIONS_ON_STARTUP=true`).

### Where the sync runs

There is deliberately no CronJob in the cluster: `fabtcg.com` blocks its IP
(see the 403 note above). `npm run sync:once` runs on a schedule on a separate
computer instead, writing to the production database via its own
`backend/.env.sync`. Deploying the cluster does **not** update it — after any
change under `backend/src/sources`, `jobs`, `notifications` or `geo`, also
`git pull && npm ci` there, and keep its `ORIGIN_QUERY` in step with
`backend-config`.

Don't use `POST /api/sync` in production for a full refresh: it runs inside
the cluster, so it can only update Magic.

**Whenever a code change needs a new/changed ConfigMap key, Secret key, or
anything else on the server side (ports, image name, resource limits,
etc.), I'll call it out explicitly in chat** — apply it to
the live manifests yourself when that happens, rather than expecting it to
already be reflected anywhere in this repo.

`downloads-site/` (a page serving the latest Android build, whose APK is part of its image) and `app/`'s own web
build (via `app/Dockerfile` + `app/nginx.conf`) follow the same pattern —
each has its own `build.sh` (gitignored, holds the private registry host)
and no manifests in the repo. All three share one host,
`calendar.tcg.edicz.com`, split by path: `/api` → backend, `/downloads` →
downloads-site, `/` → the web app.

The web image bakes in nothing environment-specific at all — `app/build.sh`
is a plain `docker build && docker push`, no `--build-arg`s, no local `.env`
involved. Both `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
are injected at **container startup** instead: the image ships with
`${EXPO_PUBLIC_API_URL}`/`${EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID}` placeholders
in `index.html` (`app/Dockerfile`'s last `RUN`), and
`app/docker-entrypoint.d/40-runtime-config.sh` substitutes them from env
vars of the same name at container start — `EXPO_PUBLIC_API_URL` from a k8s
**ConfigMap** (it's just a URL, not sensitive), `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
from a k8s **Secret**, both via `envFrom` on the Deployment. Same key names
as `app/.env.example` on purpose — nothing to keep straight between local
dev and the cluster. On web, `src/config/runtimeConfig.ts` reads
these off `window.__RUNTIME_CONFIG__` in preference to the `EXPO_PUBLIC_*`
build-time value (which native builds still use, via EAS env vars, since
there's no server there to inject anything at runtime). Same web image works
against any backend/OAuth client without a rebuild.

To trigger a sync manually (e.g. right after a fresh deploy, instead of
waiting for the schedule), run `npm run sync:once` in `backend/` on a computer
whose `.env.sync` points at the production database.

## Project layout

```
backend/src/
  sources/        wizardsLocator.ts, fabLocator.ts, magicBigEvents.ts, fabBigEvents.ts,
                  normalize.ts, timezones.ts
  db/             Drizzle schema (events, users, trips, tripEvents) + Postgres client + migration runner
  jobs/           syncEvents.ts (fetch → normalize → upsert → prune stale → notify),
                  runOnce.ts (standalone entrypoint — migrate, sync once, exit;
                  run by the docker-compose sync service, or `npm run
                  sync:once` by hand or on a schedule)
  notifications/  push.ts (Expo push API), notifyNewEvents.ts (batches new
                  events per user's subscribed types into one notification)
  auth/           google.ts (verify ID token), jwt.ts (session tokens), middleware.ts (requireAuth)
  api/            Express app + routes (events, auth, me, trips) + OpenAPI spec — serves only, never fetches
app/
  app/           expo-router screens: (tabs)/index (calendar), (tabs)/big-events, (tabs)/trips,
                 (tabs)/profile, event/[id], trip/[id]
  src/           api client + react-query hooks, components, theme, auth/filter state
```

## Verification notes

Both fetchers and the full sync → Postgres → API → app pipeline were exercised
against the live sites during development (real events across all 6 target
types, correct venue-local time conversion, working filters, working event
detail links, working Trips flow including "Drive there" URL construction).

Trip persistence was verified against a **real** Postgres, not just an
in-memory stand-in: `docker compose up --build` end to end (migrations ran,
sync populated real events), then a trip was created through the live API,
the `backend` container was fully restarted, and the trip was still there
afterward — confirming it's actually landing in the `postgres_data` volume
and not just process memory.

The Google sign-in *button* itself couldn't be exercised end-to-end in this
environment (no way to complete an interactive Google consent screen here);
`/api/auth/google` was verified to correctly reject malformed/absent tokens
with a 401 rather than crashing, and the client ID is now wired in on both
sides — worth a real click-through on your end.

The iOS build specifically wasn't verified on-device — this machine only has
the Xcode command-line tools, not a full Xcode install, so the Simulator
wasn't available this session. `npm run ios` should work once Xcode is
installed; the app uses only standard Expo/React Native APIs.
