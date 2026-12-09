// TransLoc's public map service, used by UVA's University Transit Service and
// Jaunt's CONNECT commuter routes. Undocumented but open (CORS *).
import { decodePolyline } from './polyline.ts';
import { eachStopOnce, type Arrival, type Route, type Source, type Stop, type Vehicle } from './types.ts';

type TlStop = { AddressID: number; Description: string; Latitude: number; Longitude: number };
type TlRoute = {
	RouteID: number; Description: string; InfoText: string; MapLineColor: string;
	EncodedPolyline: string; IsRunning: boolean; IsVisibleOnMap: boolean; Stops: TlStop[];
};
type TlVehicle = { VehicleID: number; RouteID: number; Name: string; Latitude: number; Longitude: number; Heading: number; TimeStamp: string };
type TlArrival = { RouteId: number; StopId: number; Times: { Seconds: number; VehicleId: number }[] };

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

export function transloc(id: string, name: string, host: string, on: boolean, every: number): Source {
	const get = async <T>(method: string): Promise<T> => {
		const res = await fetch(`https://${host}/Services/JSONPRelay.svc/${method}`);
		if (!res.ok) throw new Error(`${name} ${method}: ${res.status}`);
		return res.json();
	};
	let names = new Map<number, string>();

	return {
		id,
		name,
		on,
		every,
		hosts: [host],

		async network() {
			const rows = (await get<TlRoute[]>('GetRoutesForMapWithScheduleWithEncodedLine')).filter((r) => r.IsVisibleOnMap);
			const stops = new Map<number, Stop>();
			const routes = rows.map((r): Route => {
				const key = `${id}:${r.RouteID}`;
				for (const s of r.Stops) {
					let stop = stops.get(s.AddressID);
					if (!stop) stops.set(s.AddressID, (stop = { key: `${id}:${s.AddressID}`, agency: id, id: String(s.AddressID), name: s.Description.trim(), lng: s.Longitude, lat: s.Latitude, routes: [] }));
					if (!stop.routes.includes(key)) stop.routes.push(key);
				}
				const title = r.Description.trim();
				const note = r.InfoText.trim();
				return {
					key,
					agency: id,
					name: title,
					short: '',
					color: r.MapLineColor,
					note: note.toLowerCase() === title.toLowerCase() ? '' : note,
					line: decodePolyline(r.EncodedPolyline),
					stops: [...new Set(r.Stops.map((s) => `${id}:${s.AddressID}`))],
					running: r.IsRunning
				};
			});
			return { routes, stops: [...stops.values()] };
		},

		async vehicles() {
			const rows = await get<TlVehicle[]>('GetMapVehiclePoints?isPublicMap=true');
			names = new Map(rows.map((v) => [v.VehicleID, v.Name]));
			return rows.map((v): Vehicle => ({
				key: `${id}:${v.VehicleID}`,
				agency: id,
				route: `${id}:${v.RouteID}`,
				name: v.Name,
				lng: v.Longitude,
				lat: v.Latitude,
				heading: v.Heading,
				// "/Date(1796856045000-0700)/"
				at: Number(/\d+/.exec(v.TimeStamp)?.[0] ?? Date.now()),
				next: []
			}));
		},

		async arrivals(stop) {
			const rows = await get<TlArrival[]>('GetStopArrivalTimes');
			const now = Date.now();
			return rows
				.filter((r) => String(r.StopId) === stop.id)
				.flatMap((r) => r.Times.map((t): Arrival => ({
					route: `${id}:${r.RouteId}`,
					minutes: Math.max(0, Math.round(t.Seconds / 60)),
					time: clock.format(now + t.Seconds * 1000),
					bus: names.get(t.VehicleId) ?? ''
				})))
				.sort((a, b) => a.minutes - b.minutes);
		},

		async upcoming(bus) {
			const rows = await get<TlArrival[]>('GetStopArrivalTimes');
			const now = Date.now();
			return eachStopOnce(
				rows.flatMap((r) =>
					r.Times.filter((t) => `${id}:${t.VehicleId}` === bus.key).map((t): Arrival => ({
						route: `${id}:${r.RouteId}`,
						minutes: Math.max(0, Math.round(t.Seconds / 60)),
						time: clock.format(now + t.Seconds * 1000),
						bus: bus.name,
						stop: `${id}:${r.StopId}`
					}))
				)
			);
		}
	};
}
