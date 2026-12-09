// Charlottesville Area Transit. CAT's tracker is ETA Transit's "ETA SPOT"; its
// JSON service is undocumented but open (CORS *, the public site's own token).
import { decodePolyline } from './polyline.ts';
import { eachStopOnce, type Arrival, type Source, type Stop, type Vehicle } from './types.ts';

const base = 'https://catpublic.etaspot.net/service.php?token=TESTING&service=';

async function get<T>(service: string): Promise<T[]> {
	const res = await fetch(base + service);
	if (!res.ok) throw new Error(`CAT ${service}: ${res.status}`);
	const body = await res.json();
	return body[service.split('&')[0]] ?? [];
}

type Eta = { stopID: number; routeID: number; minutes: number; time: string; equipmentID: string };

const arrival = (e: Eta): Arrival => ({
	route: `cat:${e.routeID}`,
	minutes: e.minutes,
	time: e.time.replace(/(AM|PM)$/, ' $1'),
	bus: e.equipmentID,
	stop: `cat:${e.stopID}`
});

export const cat: Source = {
	id: 'cat',
	name: 'CAT',
	on: true,
	every: 1,
	hosts: ['catpublic.etaspot.net'],

	async network() {
		const [routes, rows] = await Promise.all([
			get<{ id: number; name: string; abbr: string; color: string; encLine: string; stops: number[] }>('get_routes'),
			get<{ id: number; rid: number; name: string; lat: number; lng: number }>('get_stops')
		]);
		const stops = new Map<number, Stop>();
		for (const s of rows) {
			let stop = stops.get(s.id);
			if (!stop) stops.set(s.id, (stop = { key: `cat:${s.id}`, agency: 'cat', id: String(s.id), name: s.name, lng: s.lng, lat: s.lat, routes: [] }));
			if (!stop.routes.includes(`cat:${s.rid}`)) stop.routes.push(`cat:${s.rid}`);
		}
		return {
			routes: routes.map((r) => ({
				key: `cat:${r.id}`,
				agency: 'cat',
				// "1 PVCC/Woolen Mills" → "PVCC/Woolen Mills"; the number is the badge.
				name: r.name.startsWith(r.abbr + ' ') ? r.name.slice(r.abbr.length + 1) : r.name,
				short: r.abbr,
				color: r.color,
				note: '',
				line: decodePolyline(r.encLine),
				stops: r.stops.map((id) => `cat:${id}`),
				running: true
			})),
			stops: [...stops.values()]
		};
	},

	async vehicles() {
		const rows = await get<{
			routeID: number; equipmentID: string; lat: number; lng: number; h: number;
			inService: number; receiveTime: number; minutesToNextStops?: Eta[];
		}>('get_vehicles&includeETAData=1&orderedETAArray=1');
		// Parked buses report on a placeholder route with inService 0.
		return rows.filter((v) => v.inService === 1).map((v): Vehicle => ({
			key: `cat:${v.equipmentID}`,
			agency: 'cat',
			route: `cat:${v.routeID}`,
			name: v.equipmentID,
			lng: v.lng,
			lat: v.lat,
			heading: v.h,
			at: v.receiveTime,
			next: (v.minutesToNextStops ?? []).map(arrival)
		}));
	},

	async arrivals(stop) {
		const rows = await get<{ enRoute: Eta[] }>(`get_stop_etas&stopID=${stop.id}`);
		return (rows[0]?.enRoute ?? []).map(arrival);
	},

	// The vehicle feed lists only a bus's next five stops. Asking for every
	// stop's arrivals and picking out this bus gives the rest, including the
	// start of its next trip.
	async upcoming(bus) {
		const rows = await get<{ enRoute: Eta[] }>('get_stop_etas');
		return eachStopOnce(rows.flatMap((r) => r.enRoute).filter((e) => e.equipmentID === bus.name).map(arrival));
	}
};
