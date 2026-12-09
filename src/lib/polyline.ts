import type { LngLat } from './types.ts';

/** Decodes a Google encoded polyline (precision 5) to [lng, lat] pairs. */
export function decodePolyline(text: string): LngLat[] {
	const out: LngLat[] = [];
	let i = 0;
	let lat = 0;
	let lng = 0;
	const next = () => {
		let result = 0;
		let shift = 0;
		let byte: number;
		do {
			byte = text.charCodeAt(i++) - 63;
			result |= (byte & 31) << shift;
			shift += 5;
		} while (byte >= 32 && i < text.length);
		return result & 1 ? ~(result >> 1) : result >> 1;
	};
	while (i < text.length) {
		lat += next();
		lng += next();
		out.push([lng / 1e5, lat / 1e5]);
	}
	return out;
}
