// Downloads the Charlottesville-area basemap from the latest Protomaps daily
// build (OpenStreetMap data, ODbL) into static/tiles/{z}/{x}/{y}.mvt, plus the
// fonts and sprites the style needs into static/basemap/. Everything the map
// draws is then served from our own origin, so it can be cached offline.
// Run `pnpm basemap` to refresh; commit the result.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { PMTiles } from 'pmtiles';

// west, south, east, north: Crozet to Pantops, Southwood to past the airport.
const bounds = [-78.76, 37.93, -78.38, 38.18];
const minzoom = 9;
const maxzoom = 15;

const builds = await (await fetch('https://build-metadata.protomaps.dev/builds.json')).json();
const build = builds.at(-1).key;
const archive = new PMTiles(`https://build.protomaps.com/${build}`);

const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => {
	const r = (lat * Math.PI) / 180;
	return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

const wanted = [];
for (let z = minzoom; z <= maxzoom; z++) {
	for (let x = tileX(bounds[0], z); x <= tileX(bounds[2], z); x++) {
		for (let y = tileY(bounds[3], z); y <= tileY(bounds[1], z); y++) wanted.push([z, x, y]);
	}
}

function save(path, data) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, data);
}

rmSync('static/tiles', { recursive: true, force: true });
let bytes = 0;
let next = 0;
async function worker() {
	while (next < wanted.length) {
		const [z, x, y] = wanted[next++];
		const tile = await archive.getZxy(z, x, y);
		if (!tile) continue;
		bytes += tile.data.byteLength;
		save(`static/tiles/${z}/${x}/${y}.mvt`, new Uint8Array(tile.data));
	}
}
await Promise.all(Array.from({ length: 12 }, worker));

const assets = 'https://protomaps.github.io/basemaps-assets';
const files = [];
for (const font of ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic']) {
	for (const range of ['0-255', '256-511', '8192-8447']) files.push(`fonts/${font}/${range}.pbf`);
}
for (const flavor of ['light', 'dark']) {
	for (const ext of ['.json', '.png', '@2x.json', '@2x.png']) files.push(`sprites/v4/${flavor}${ext}`);
}
for (const file of files) {
	const res = await fetch(`${assets}/${encodeURI(file)}`);
	if (!res.ok) throw new Error(`${file}: ${res.status}`);
	save(`static/basemap/${file}`, new Uint8Array(await res.arrayBuffer()));
}

save('src/lib/basemap.json', JSON.stringify({ build, bounds, minzoom, maxzoom }, null, '\t') + '\n');
console.log(`${wanted.length} tiles (${(bytes / 1e6).toFixed(1)} MB) from ${build}, ${files.length} font and sprite files`);
