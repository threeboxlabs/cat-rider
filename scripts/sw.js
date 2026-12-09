// Generates build/sw.js after `vite build`.
//  - App files and the low-zoom map are precached, so the app opens offline.
//  - A new release installs alongside the running one and waits; the page asks
//    it to take over when that will not interrupt anyone (src/lib/updates.ts).
//    Until then the old page keeps its own cache.
//  - Street-level map tiles are cached as they are viewed and kept until the
//    basemap is rebuilt (`pnpm basemap`).
//  - Route and stop lists are fetched fresh, falling back to the last copy.
//  - Live positions and arrival times are never cached.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const root = 'build';
const basemap = JSON.parse(readFileSync('src/lib/basemap.json', 'utf8'));
const PRECACHE_ZOOM = 13;
const skip = /\.(br|gz)$|^sw\.js$|^_headers$|robots\.txt$/;

function walk(dir) {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

const all = walk(root)
	.map((p) => relative(root, p).split('\\').join('/'))
	.filter((p) => !skip.test(p))
	.sort();
const isTile = (f) => f.startsWith('tiles/');
const files = all.filter((f) => !isTile(f));
const tiles = all.filter((f) => isTile(f) && Number(f.split('/')[1]) <= PRECACHE_ZOOM);

const hash = createHash('sha1');
for (const f of files) hash.update(f).update(readFileSync(join(root, f)));
const version = hash.digest('hex').slice(0, 10);
const urls = files.map((f) => '/' + (f === 'index.html' ? '' : f.replace(/\.html$/, '')));

const sw = `const APP = 'cr-${version}';
const TILES = 'cr-tiles-${basemap.build}';
const DATA = 'cr-data';
const URLS = ${JSON.stringify(urls)};
const LOW = ${JSON.stringify(tiles.map((f) => '/' + f))};
const NETWORK = /service=get_(routes|stops)\\b|GetRoutesForMapWithScheduleWithEncodedLine/;

self.addEventListener('install', (e) => {
	e.waitUntil(
		Promise.all([
			caches.open(APP).then((c) => c.addAll(URLS)),
			caches.open(TILES).then((c) => c.addAll(LOW))
		])
	);
});
self.addEventListener('message', (e) => {
	if (e.data?.type !== 'ACTIVATE_UPDATE' || !e.source) return;
	e.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
			// Another open window may be mid-use on the old version; leave it be.
			if (windows.every((w) => w.id === e.source.id)) return self.skipWaiting();
		})
	);
});
self.addEventListener('activate', (e) => {
	const keep = [APP, TILES, DATA];
	e.waitUntil(
		caches.keys()
			.then((keys) => Promise.all(keys.filter((k) => !keep.includes(k)).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

async function tile(req) {
	const cache = await caches.open(TILES);
	const hit = await cache.match(req);
	if (hit) return hit;
	const res = await fetch(req);
	if (res.ok) cache.put(req, res.clone());
	return res;
}
async function fresh(req) {
	const cache = await caches.open(DATA);
	try {
		const res = await fetch(req);
		if (res.ok) cache.put(req, res.clone());
		return res;
	} catch (err) {
		return (await cache.match(req)) ?? Response.error();
	}
}

self.addEventListener('fetch', (e) => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== location.origin) {
		if (NETWORK.test(url.href)) e.respondWith(fresh(req));
		return;
	}
	if (url.pathname.startsWith('/tiles/')) return e.respondWith(tile(req));
	e.respondWith(
		caches.match(req, { ignoreSearch: true }).then((hit) => {
			if (hit) return hit;
			return fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('/') : Response.error()));
		})
	);
});
`;

writeFileSync(join(root, 'sw.js'), sw);
console.log(`sw.js: ${urls.length} files and ${tiles.length} map tiles precached (cache cr-${version})`);
