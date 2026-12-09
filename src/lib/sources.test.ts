import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { cat } from './cat.ts';
import { decodePolyline } from './polyline.ts';
import { transloc } from './transloc.ts';

const fixture = (name: string) => readFileSync(`e2e/fixtures/${name}.json`, 'utf8');
function serve(map: Record<string, string>) {
	vi.stubGlobal('fetch', async (url: string) => {
		const hit = Object.keys(map).find((k) => url.includes(k));
		return hit ? new Response(fixture(map[hit])) : new Response('', { status: 500 });
	});
}
afterEach(() => vi.unstubAllGlobals());

test('decodes an encoded polyline to [lng, lat]', () => {
	expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
});

test('CAT: routes, merged stops, in-service buses and arrivals', async () => {
	serve({ get_routes: 'cat-routes', get_stops: 'cat-stops', get_vehicles: 'cat-vehicles', 'stopID=': 'cat-etas', get_stop_etas: 'cat-etas-all' });
	const { routes, stops } = await cat.network();
	expect(routes).toHaveLength(12);
	expect(routes[0]).toMatchObject({ key: 'cat:1', short: '1', name: 'PVCC/Woolen Mills', color: '#F47721' });
	expect(routes[0].line[0][0]).toBeCloseTo(-78.48, 1);
	expect(routes.at(-1)).toMatchObject({ short: 'T', name: 'Trolley' });
	const station = stops.find((s) => s.key === 'cat:17333')!;
	expect(station.name).toContain('Downtown Transit');
	expect(station.routes.length).toBeGreaterThan(5);
	expect(new Set(stops.map((s) => s.key)).size).toBe(stops.length);

	const buses = await cat.vehicles();
	expect(buses).toHaveLength(20);
	expect(buses.every((b) => routes.some((r) => r.key === b.route))).toBe(true);
	expect(buses[0].next[0]).toMatchObject({ stop: 'cat:11193', time: '10:40 AM' });

	const arrivals = await cat.arrivals(station);
	expect(arrivals[0]).toMatchObject({ route: 'cat:6', minutes: 3, time: '10:50 AM' });

	// Bus 100 finishes its inbound trip at the station and carries on outbound.
	const ahead = await cat.upcoming(buses.find((b) => b.name === '100')!);
	expect(ahead).toHaveLength(31);
	expect(new Set(ahead.map((a) => a.stop)).size).toBe(31);
	expect(ahead.map((a) => a.minutes)).toEqual([...ahead.map((a) => a.minutes)].sort((a, b) => a - b));
	expect(ahead[0]).toMatchObject({ stop: 'cat:11138', minutes: 1 });
	expect(ahead.findIndex((a) => a.stop === 'cat:17333')).toBe(11);
	expect(ahead.at(-1)).toMatchObject({ stop: 'cat:19324', minutes: 42 });
});

test('TransLoc: routes, stops shared between routes, buses and arrivals', async () => {
	serve({ GetRoutesForMap: 'uva-routes', GetMapVehiclePoints: 'uva-vehicles', GetStopArrivalTimes: 'uva-arrivals' });
	const uva = transloc('uva', 'UVA', 'uva.transloc.com', true, 1);
	const { routes, stops } = await uva.network();
	expect(routes).toHaveLength(10);
	expect(routes[0]).toMatchObject({ key: 'uva:66', name: 'Green Line', note: 'Exam Service', running: true });
	expect(stops.some((s) => s.routes.length > 1)).toBe(true);

	const buses = await uva.vehicles();
	expect(buses[0]).toMatchObject({ key: 'uva:22', route: 'uva:53', name: '12532', at: 1796856070000 });

	const arrivals = await uva.arrivals(stops.find((s) => s.key === 'uva:113')!);
	expect(arrivals[0]).toMatchObject({ route: 'uva:53', minutes: 5, bus: '12532' });
	expect(arrivals.map((a) => a.minutes)).toEqual([...arrivals.map((a) => a.minutes)].sort((a, b) => a - b));

	const ahead = await uva.upcoming(buses[0]);
	expect(ahead.length).toBeGreaterThan(5);
	expect(new Set(ahead.map((a) => a.stop)).size).toBe(ahead.length);
	expect(ahead.find((a) => a.stop === 'uva:113')).toMatchObject({ minutes: 5, bus: '12532' });
});
