/** One agency's data, normalised. Keys are `${agency}:${id}` so agencies never collide. */
export type LngLat = [number, number];

export type Route = {
	key: string;
	agency: string;
	name: string;
	/** Route number or letter shown on badges and buses; UVA and Jaunt have none. */
	short: string;
	color: string;
	note: string;
	line: LngLat[];
	stops: string[];
	/** False when the agency says the route is not operating right now. */
	running: boolean;
};

export type Stop = { key: string; agency: string; id: string; name: string; lng: number; lat: number; routes: string[] };

export type Arrival = { route: string; minutes: number; time: string; bus: string; stop?: string };

export type Vehicle = {
	key: string;
	agency: string;
	route: string;
	name: string;
	lng: number;
	lat: number;
	heading: number;
	/** When the bus last reported, ms since epoch. */
	at: number;
	next: Arrival[];
};

/** Soonest first, keeping only the first visit to each stop. */
export function eachStopOnce(arrivals: Arrival[]): Arrival[] {
	const seen = new Set<string | undefined>();
	return [...arrivals].sort((a, b) => a.minutes - b.minutes).filter((a) => !seen.has(a.stop) && seen.add(a.stop));
}

export type Source = {
	id: string;
	name: string;
	/** Shown until the rider says otherwise. Agencies that start off load nothing until switched on. */
	on: boolean;
	/** Poll vehicles every this many 5-second ticks. */
	every: number;
	hosts: string[];
	network(): Promise<{ routes: Route[]; stops: Stop[] }>;
	vehicles(): Promise<Vehicle[]>;
	arrivals(stop: Stop): Promise<Arrival[]>;
	/** Every stop the bus is predicted to reach, soonest first, each stop once. Runs past the end of the current trip. */
	upcoming(bus: Vehicle): Promise<Arrival[]>;
};
