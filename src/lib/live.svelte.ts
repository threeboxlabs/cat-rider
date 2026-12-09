import { cat } from './cat.ts';
import { transloc } from './transloc.ts';
import type { Arrival, Route, Source, Stop, Vehicle } from './types.ts';

export const sources: Source[] = [
	cat,
	transloc('uva', 'UVA', 'uva.transloc.com', true, 1),
	// Commuter runs only, mostly outside the mapped area: off until asked for.
	transloc('jaunt', 'Jaunt', 'jaunt.transloc.com', false, 3)
];

export type Selection = { kind: 'stop' | 'bus' | 'route' | 'routes'; key: string } | null;

const TICK = 5000;
function saved<T>(key: string, fallback: T): T {
	try {
		return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
	} catch {
		return fallback;
	}
}

class Live {
	routes = $state.raw<Record<string, Route>>({});
	stops = $state.raw<Record<string, Stop>>({});
	vehicles = $state.raw<Vehicle[]>([]);
	/** Names of agencies whose live feed is failing. */
	down = $state.raw<string[]>([]);
	/** The rider's own on/off choices by agency id; others follow the agency's default. */
	chosen = $state.raw(saved<Record<string, boolean>>('cr:agencies', {}));
	selection = $state.raw<Selection>(null);
	/** Buses due at the selected stop, or the stops ahead of the selected bus; null while loading. */
	arrivals = $state.raw<Arrival[] | null>(null);
	/** Starred stops and routes, oldest first, as `stop/${key}` or `route/${key}`. */
	favorites = $state.raw(saved<string[]>('cr:favorites', []));
	/** True when those could not be fetched. */
	arrivalsFailed = $state(false);

	#network = new Map<string, { routes: Route[]; stops: Stop[] }>();
	#vehicles = new Map<string, Vehicle[]>();
	#failed = new Set<string>();
	#ticks = 0;

	/** The route to emphasise on the map, if any. */
	get focus(): string | null {
		const s = this.selection;
		if (s?.kind === 'route') return s.key;
		if (s?.kind === 'bus') return this.vehicles.find((v) => v.key === s.key)?.route ?? null;
		return null;
	}

	shown(agency: string) {
		return this.chosen[agency] ?? sources.find((s) => s.id === agency)?.on ?? false;
	}

	isFavorite(kind: 'stop' | 'route', key: string) {
		return this.favorites.includes(`${kind}/${key}`);
	}

	toggleFavorite(kind: 'stop' | 'route', key: string) {
		const id = `${kind}/${key}`;
		this.favorites = this.favorites.includes(id) ? this.favorites.filter((f) => f !== id) : [...this.favorites, id];
		localStorage.setItem('cr:favorites', JSON.stringify(this.favorites));
	}

	toggle(agency: string) {
		this.chosen = { ...this.chosen, [agency]: !this.shown(agency) };
		localStorage.setItem('cr:agencies', JSON.stringify(this.chosen));
		const source = sources.find((s) => s.id === agency)!;
		if (this.shown(agency)) {
			if (!this.#network.has(agency)) void this.#load(source);
			void this.#poll(source);
		}
		this.#merge();
	}

	select(selection: Selection) {
		this.selection = selection;
		this.arrivals = null;
		this.arrivalsFailed = false;
		void this.#arrivals();
		const hash = selection?.kind === 'stop' ? `#stop/${selection.key}` : '';
		if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname);
	}

	/** Starts polling; returns a function that stops it. */
	start() {
		const stop = /^#stop\/(.+)$/.exec(location.hash)?.[1];
		if (stop) this.select({ kind: 'stop', key: decodeURIComponent(stop) });
		for (const s of sources) if (this.shown(s.id)) void this.#load(s);
		const tick = () => {
			if (document.hidden) return;
			this.#ticks++;
			for (const s of sources) if (this.shown(s.id) && this.#ticks % s.every === 0) void this.#poll(s);
			if (this.#ticks % 3 === 0) void this.#arrivals();
			// Routes start and stop running through the day.
			if (this.#ticks % 120 === 0) for (const s of sources) if (this.shown(s.id)) void this.#load(s);
		};
		const wake = () => {
			if (document.hidden) return;
			for (const s of sources) if (this.shown(s.id)) void this.#poll(s);
			void this.#arrivals();
		};
		const timer = setInterval(tick, TICK);
		document.addEventListener('visibilitychange', wake);
		wake();
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', wake);
		};
	}

	async #load(source: Source) {
		try {
			this.#network.set(source.id, await source.network());
			this.#merge();
			if (this.selection?.kind === 'stop' && this.arrivals === null) void this.#arrivals();
		} catch {
			// Keep whatever we already have; vehicles polling reports the outage.
		}
	}

	async #poll(source: Source) {
		try {
			this.#vehicles.set(source.id, await source.vehicles());
			this.#failed.delete(source.id);
		} catch {
			this.#failed.add(source.id);
		}
		this.#merge();
	}

	async #arrivals() {
		const sel = this.selection;
		if (sel?.kind !== 'stop' && sel?.kind !== 'bus') return;
		const stop = sel.kind === 'stop' ? this.stops[sel.key] : undefined;
		const bus = sel.kind === 'bus' ? this.vehicles.find((v) => v.key === sel.key) : undefined;
		const source = sources.find((s) => s.id === (stop ?? bus)?.agency);
		if (!source) return;
		try {
			const arrivals = stop ? await source.arrivals(stop) : await source.upcoming(bus!);
			if (this.selection !== sel) return;
			this.arrivals = arrivals;
			this.arrivalsFailed = false;
		} catch {
			// Minutes go stale fast: drop them rather than show old times.
			if (this.selection !== sel) return;
			this.arrivals = [];
			this.arrivalsFailed = true;
		}
	}

	#merge() {
		const on = sources.filter((s) => this.shown(s.id));
		const vehicles = on.flatMap((s) => this.#vehicles.get(s.id) ?? []);
		const live = new Set(vehicles.map((v) => v.route));
		const routes: Record<string, Route> = {};
		const stops: Record<string, Stop> = {};
		for (const s of sources) {
			const net = this.#network.get(s.id);
			if (!net) continue;
			// CAT has no "running" flag: a route is running when a bus is on it.
			// Until its buses are known, draw every CAT route.
			const unknown = !this.#vehicles.has(s.id) || this.#failed.has(s.id);
			for (const r of net.routes) routes[r.key] = { ...r, running: live.has(r.key) || (s.id === 'cat' ? unknown : r.running) };
			for (const stop of net.stops) stops[stop.key] = stop;
		}
		this.routes = routes;
		this.stops = stops;
		this.vehicles = vehicles.filter((v) => routes[v.route]);
		this.down = on.filter((s) => this.#failed.has(s.id)).map((s) => s.name);
	}
}

export const live = new Live();

/** Black or white, whichever reads better on the given hex colour. */
export function inkOn(hex: string) {
	const n = parseInt(hex.replace('#', ''), 16);
	const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
	return lum > 150 ? '#1c2124' : '#ffffff';
}
