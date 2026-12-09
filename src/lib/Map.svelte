<script lang="ts">
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { onMount } from 'svelte';
	import maplibregl, { type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
	import { layers, namedFlavor } from '@protomaps/basemaps';
	import basemap from './basemap.json';
	import { inkOn, live } from './live.svelte.ts';
	import type { LngLat, Vehicle } from './types.ts';

	let el: HTMLDivElement;
	let map: maplibregl.Map | undefined;
	let ready = $state(false);
	const dark = matchMedia('(prefers-color-scheme: dark)');
	const empty = { type: 'FeatureCollection' as const, features: [] };

	function style(): StyleSpecification {
		const flavor = dark.matches ? 'dark' : 'light';
		const halo = dark.matches ? '#1c2124' : '#ffffff';
		const ink = dark.matches ? '#f0f0e9' : '#252c30';
		const accent = dark.matches ? '#e8b39d' : '#a45c43';
		return {
			version: 8,
			glyphs: `${location.origin}/basemap/fonts/{fontstack}/{range}.pbf`,
			sprite: `${location.origin}/basemap/sprites/v4/${flavor}`,
			sources: {
				protomaps: {
					type: 'vector',
					tiles: [`${location.origin}/tiles/{z}/{x}/{y}.mvt`],
					minzoom: basemap.minzoom,
					maxzoom: basemap.maxzoom,
					bounds: basemap.bounds as [number, number, number, number],
					attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>'
				},
				routes: { type: 'geojson', data: empty },
				stops: { type: 'geojson', data: empty }
			},
			layers: [
				...layers('protomaps', namedFlavor(flavor), { lang: 'en' }),
				{
					id: 'routes',
					type: 'line',
					source: 'routes',
					layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'rank'] },
					paint: {
						'line-color': ['get', 'color'],
						'line-opacity': ['get', 'opacity'],
						'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 4, 17, 7]
					}
				},
				{
					id: 'stops',
					type: 'circle',
					source: 'stops',
					minzoom: 13,
					paint: {
						'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, ['case', ['get', 'selected'], 6, 2.5], 16, ['case', ['get', 'selected'], 10, 6]],
						'circle-color': ['case', ['get', 'selected'], ink, ['get', 'favorite'], accent, halo],
						'circle-stroke-color': ['case', ['get', 'selected'], halo, ink],
						'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 13, 1, 16, 2],
						'circle-opacity': ['get', 'opacity'],
						'circle-stroke-opacity': ['get', 'opacity']
					}
				},
				{
					id: 'stop-names',
					type: 'symbol',
					source: 'stops',
					minzoom: 16,
					layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 9, 'text-optional': true },
					paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.5, 'text-opacity': ['get', 'opacity'] }
				}
			]
		};
	}

	function drawRoutes() {
		const focus = live.focus;
		const features = Object.values(live.routes)
			.filter((r) => live.shown(r.agency) && r.line.length > 1 && (r.running || r.key === focus))
			.map((r) => ({
				type: 'Feature' as const,
				properties: { color: r.color, opacity: focus ? (r.key === focus ? 1 : 0.12) : 0.75, rank: r.key === focus ? 1 : 0 },
				geometry: { type: 'LineString' as const, coordinates: r.line }
			}));
		(map?.getSource('routes') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
	}

	function drawStops() {
		const focus = live.focus;
		const selected = live.selection?.kind === 'stop' ? live.selection.key : '';
		const features = Object.values(live.stops)
			.filter((s) => live.shown(s.agency) && (s.key === selected || live.isFavorite('stop', s.key) || s.routes.some((r) => live.routes[r]?.running || r === focus)))
			.map((s) => ({
				type: 'Feature' as const,
				properties: { key: s.key, name: s.name, selected: s.key === selected, favorite: live.isFavorite('stop', s.key), opacity: !focus || s.routes.includes(focus) || s.key === selected ? 1 : 0.15 },
				geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] }
			}));
		(map?.getSource('stops') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
	}

	// Buses are DOM markers so they can be tapped, labelled and glided between reports.
	type Bus = { marker: maplibregl.Marker; el: HTMLButtonElement; from: LngLat; to: LngLat; t0: number };
	const buses = new Map<string, Bus>();
	let frame = 0;

	function glide(now: number) {
		frame = 0;
		for (const b of buses.values()) {
			const t = Math.min(1, (now - b.t0) / 1500);
			b.marker.setLngLat([b.from[0] + (b.to[0] - b.from[0]) * t, b.from[1] + (b.to[1] - b.from[1]) * t]);
			if (t < 1) frame ||= requestAnimationFrame(glide);
		}
	}

	function drawBuses(vehicles: Vehicle[]) {
		if (!map) return;
		const focus = live.focus;
		const selected = live.selection?.kind === 'bus' ? live.selection.key : '';
		const seen = new Set<string>();
		for (const v of vehicles) {
			const route = live.routes[v.route];
			if (!route) continue;
			seen.add(v.key);
			let b = buses.get(v.key);
			if (!b) {
				const button = document.createElement('button');
				button.className = 'bus';
				button.innerHTML = '<span class="dir"></span><span class="num"></span>';
				button.addEventListener('click', (e) => {
					e.stopPropagation();
					live.select({ kind: 'bus', key: v.key });
				});
				b = { el: button, marker: new maplibregl.Marker({ element: button }).setLngLat([v.lng, v.lat]).addTo(map), from: [v.lng, v.lat], to: [v.lng, v.lat], t0: 0 };
				buses.set(v.key, b);
			}
			const at = b.marker.getLngLat();
			if (at.lng !== v.lng || at.lat !== v.lat) {
				b.from = [at.lng, at.lat];
				b.to = [v.lng, v.lat];
				b.t0 = performance.now();
			}
			b.el.style.setProperty('--c', route.color);
			b.el.style.setProperty('--on', inkOn(route.color));
			b.el.style.setProperty('--h', `${v.heading}deg`);
			b.el.classList.toggle('dim', !!focus && v.route !== focus);
			b.el.classList.toggle('selected', v.key === selected);
			b.el.setAttribute('aria-label', `${route.short ? route.short + ' ' : ''}${route.name}, bus ${v.name}`);
			b.el.lastElementChild!.textContent = route.short;
		}
		for (const [key, b] of buses) {
			if (seen.has(key)) continue;
			b.marker.remove();
			buses.delete(key);
		}
		frame ||= requestAnimationFrame(glide);
	}

	onMount(() => {
		// Open on the rider's favorites when there are any, otherwise where they
		// last looked. A reload to pick up an app update keeps the current view.
		const resumed = sessionStorage.getItem('cr:resume');
		sessionStorage.removeItem('cr:resume');
		const view = JSON.parse(localStorage.getItem('cr:view') ?? 'null') as { center: LngLat; zoom: number } | null;
		const home = resumed ? null : (JSON.parse(localStorage.getItem('cr:home') ?? 'null') as [LngLat, LngLat] | null);
		const [w, s, e, n] = basemap.bounds;
		const m = new maplibregl.Map({
			container: el,
			style: style(),
			...(home
				? { bounds: home, fitBoundsOptions: { padding: { top: 70, bottom: 40, left: 30, right: 30 }, maxZoom: 15 } }
				: { center: view?.center ?? [-78.4905, 38.0335], zoom: view?.zoom ?? 13.2 }),
			minZoom: basemap.minzoom,
			maxZoom: 19,
			maxBounds: [[w, s], [e, n]],
			dragRotate: false,
			pitchWithRotate: false,
			touchPitch: false,
			attributionControl: false
		});
		m.touchZoomRotate.disableRotation();
		m.keyboard.disableRotation();
		m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
		m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'top-right');
		m.on('style.load', () => {
			ready = true;
			drawRoutes();
			drawStops();
		});
		m.on('moveend', () => localStorage.setItem('cr:view', JSON.stringify({ center: m.getCenter().toArray(), zoom: m.getZoom() })));
		m.on('click', (e) => {
			// A generous target: stops are small dots.
			const p = e.point;
			const hits = m.queryRenderedFeatures([[p.x - 14, p.y - 14], [p.x + 14, p.y + 14]], { layers: ['stops'] });
			const nearest = hits
				.map((f) => {
					const at = m.project((f.geometry as unknown as { coordinates: LngLat }).coordinates);
					return { key: f.properties.key as string, d: Math.hypot(at.x - p.x, at.y - p.y) };
				})
				.sort((a, b) => a.d - b.d)[0];
			live.select(nearest ? { kind: 'stop', key: nearest.key } : null);
		});
		const restyle = () => m.setStyle(style());
		dark.addEventListener('change', restyle);
		map = m;
		return () => {
			dark.removeEventListener('change', restyle);
			cancelAnimationFrame(frame);
			buses.clear();
			m.remove();
			map = undefined;
		};
	});

	$effect(() => {
		if (ready) drawRoutes();
	});
	$effect(() => {
		if (ready) drawStops();
	});
	$effect(() => {
		drawBuses(live.vehicles);
	});

	// Remember the box around the favorites for the next launch. Favorites whose
	// agency has not loaded are left out; nothing is written until one is known.
	$effect(() => {
		if (!live.favorites.length) return void localStorage.removeItem('cr:home');
		const box = new maplibregl.LngLatBounds();
		for (const id of live.favorites) {
			const key = id.slice(id.indexOf('/') + 1);
			const stop = id.startsWith('stop/') ? live.stops[key] : undefined;
			if (stop) box.extend([stop.lng, stop.lat]);
			for (const c of (id.startsWith('route/') && live.routes[key]?.line) || []) box.extend(c);
		}
		if (!box.isEmpty()) localStorage.setItem('cr:home', JSON.stringify(box.toArray()));
	});

	// Bring the chosen route, stop or bus into view, clear of the sheet. Once per
	// selection: after that the rider is free to pan away.
	let shownFor = '';
	$effect(() => {
		const sel = live.selection;
		const id = sel ? `${sel.kind}/${sel.key}` : '';
		if (!sel || sel.kind === 'routes') return void (shownFor = id);
		if (!map || !ready || shownFor === id) return;
		const wide = el.clientWidth >= 700;
		const padding = wide ? { top: 40, bottom: 40, left: 400, right: 40 } : { top: 70, bottom: Math.round(el.clientHeight * 0.5) + 20, left: 30, right: 30 };
		if (sel.kind === 'route') {
			const line = live.routes[sel.key]?.line;
			if (!line?.length) return;
			const box = new maplibregl.LngLatBounds(line[0], line[0]);
			for (const c of line) box.extend(c);
			map.fitBounds(box, { padding, maxZoom: 15 });
		} else {
			const at = sel.kind === 'stop' ? live.stops[sel.key] : live.vehicles.find((v) => v.key === sel.key);
			if (!at) return;
			map.easeTo({ center: [at.lng, at.lat], zoom: Math.max(map.getZoom(), sel.kind === 'stop' ? 15 : 13), padding });
		}
		shownFor = id;
	});
</script>

<div class="map" bind:this={el}></div>

<style>
	.map {
		position: absolute;
		inset: 0;
	}
	.map :global(.bus) {
		width: 30px;
		height: 30px;
		padding: 0;
		border: 2px solid #fff;
		border-radius: 50%;
		background: var(--c);
		color: var(--on);
		font: 700 13px/1 system-ui, sans-serif;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
		cursor: pointer;
	}
	.map :global(.bus.dim) {
		opacity: 0.25;
	}
	.map :global(.bus.selected) {
		outline: 3px solid var(--c);
		outline-offset: 2px;
		z-index: 2;
	}
	/* A pointer on the rim showing which way the bus is heading. */
	.map :global(.bus .dir) {
		position: absolute;
		inset: -2px;
		transform: rotate(var(--h));
		pointer-events: none;
	}
	.map :global(.bus .dir::before) {
		content: '';
		position: absolute;
		left: 50%;
		top: -8px;
		translate: -50% 0;
		border: 6px solid transparent;
		border-top-width: 0;
		border-bottom: 9px solid var(--c);
		filter: drop-shadow(0 -1px 0 #fff);
	}
	.map :global(.bus .num) {
		position: relative;
	}
	.map :global(.maplibregl-ctrl-top-right) {
		top: env(safe-area-inset-top);
		right: env(safe-area-inset-right);
	}
	.map :global(.maplibregl-ctrl-bottom-right) {
		bottom: env(safe-area-inset-bottom);
	}
</style>
