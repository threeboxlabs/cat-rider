import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8');

/** Serves recorded agency responses so tests never depend on live buses. */
export async function mockApis(page: Page) {
	const json = (name: string) => ({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: fixture(name) });
	await page.route('https://catpublic.etaspot.net/**', (route) => {
		const url = route.request().url();
		const name = url.includes('get_routes') ? 'cat-routes' : url.includes('get_stops') ? 'cat-stops' : url.includes('get_vehicles') ? 'cat-vehicles' : url.includes('stopID=') ? 'cat-etas' : 'cat-etas-all';
		return route.fulfill(json(name));
	});
	await page.route('https://uva.transloc.com/**', (route) => {
		const url = route.request().url();
		const name = url.includes('GetRoutesForMap') ? 'uva-routes' : url.includes('GetMapVehiclePoints') ? 'uva-vehicles' : 'uva-arrivals';
		return route.fulfill(json(name));
	});
	// Jaunt's commuter buses are off the road most of the day.
	await page.route('https://jaunt.transloc.com/**', (route) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[]' }));
}
