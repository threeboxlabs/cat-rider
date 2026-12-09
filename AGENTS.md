# Agent notes

CAT Rider is a live bus map for Charlottesville, VA, served at
https://cat-rider.3box.win. SvelteKit static app, MapLibre GL map. Use pnpm.

```sh
pnpm install
pnpm dev        # prints a LAN QR code for phones
pnpm test       # adapters against recorded responses (e2e/fixtures)
pnpm check
pnpm build      # writes build/ and the service worker
pnpm basemap    # re-download the map tiles; commit the result
```

Deploy with the `cf` CLI (never Wrangler): `pnpm run deploy` tests, builds, runs
the fit test, then publishes the assets-only Worker `cat-rider`
(`cloudflare.config.ts`).

## Data

There is no backend: the browser calls the agencies' own tracker services, which
are undocumented but send `Access-Control-Allow-Origin: *`. Each agency is a
`Source` (`src/lib/types.ts`) that normalises to routes, stops, vehicles and
arrivals; `src/lib/live.svelte.ts` polls them every 5 seconds while the page is visible.

- CAT: ETA Transit "ETA SPOT", `catpublic.etaspot.net/service.php` (`src/lib/cat.ts`).
  `get_routes`, `get_stops`, `get_vehicles`, `get_stop_etas`; `get_patterns` and
  `get_schedules` also work. Static GTFS: `apps.charlottesville.gov/publicfiles/GTFS.zip`.
  The vehicle feed carries only a bus's next five stops; `get_stop_etas` with no
  `stopID` returns every stop's arrivals, which gives the full list ahead of a bus.
- UVA (University Transit Service) and Jaunt CONNECT: TransLoc,
  `{uva,jaunt}.transloc.com/Services/JSONPRelay.svc` (`src/lib/transloc.ts`).
- Not included: Afton Express (BRITE) has a static GTFS feed only; Greyhound and
  Virginia Breeze stop elsewhere and have no open live feed.

The app is unofficial and must say so; do not use agency logos.

## Favorites

The star in a sheet's header saves the open stop or route (a bus stars its
route) to `localStorage` (`cr:favorites`). Favorites head the Routes sheet, and
favorite stops are filled with the accent colour on the map.

When there are favorites the map opens on the box around them (kept in
`cr:home` so it applies before any data loads); otherwise it opens where the
rider last looked.

## Updates

No prompts, as in GridZero (`src/lib/updates.ts`). The app checks for a new
release at every launch and every return to the foreground. A new service
worker installs alongside the running one and waits; if the rider has not
touched anything yet, the page tells it to take over and reloads once, keeping
the current map view. A rider already using the map is never reloaded.
`e2e/updates.sw.ts` covers this in Chromium against `build/`.

## Map

`scripts/basemap.js` copies the Charlottesville area out of the daily Protomaps
build (OpenStreetMap data) into `static/tiles/` with the fonts and sprites in
`static/basemap/`, so no third-party tile server is involved. The service worker
(`scripts/sw.js`) precaches the app and zooms 9 to 13, caches street-level tiles
as they are viewed, keeps the last route and stop lists for offline use, and
never caches live positions or arrival times. Keep the OpenStreetMap credit.

## Design

Follows GridZero's style (`threeboxlabs/gridzero`): paper controls with a 3px
bottom edge, 6px radii, system font. Ask the owner before adding visible text or
making new design decisions.

## Mobile fit

The map fills the screen and the page never scrolls, sideways or down; lists
scroll inside their sheet. The deploy script runs the fit test (`e2e/fit.e2e.ts`)
on phone, landscape and tablet viewports and stops if anything overflows. Never
deploy around it; fix the layout instead. Keep the `overflow-x: clip` /
`touch-action: manipulation` guard on `html`.
