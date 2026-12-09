import { test, expect } from '@playwright/test';
import { mockApis } from './api';
import { viewports, expectFits } from './fit';

// The map fills the screen and nothing may scroll the page, sideways or down;
// long lists scroll inside their sheet.
for (const vp of viewports) {
	test(`every screen fits: ${vp.name} ${vp.width}×${vp.height}`, async ({ page }) => {
		await page.setViewportSize({ width: vp.width, height: vp.height });
		await mockApis(page);
		await page.goto('/');
		const routes = page.getByRole('button', { name: 'Routes', exact: true });
		await expect(routes).toBeVisible();
		await expect(page.locator('.bus').first()).toBeAttached();
		await expectFits(page, 'map');

		await routes.click();
		await expect(page.getByRole('heading', { name: 'UVA' })).toBeVisible();
		await expectFits(page, 'routes');

		await page.locator('.sheet').getByRole('button', { name: /Emmet St\/Seminole Trail/ }).click();
		await expect(page.getByRole('heading', { name: 'Emmet St/Seminole Trail' })).toBeVisible();
		await expectFits(page, 'route');

		await page.goto('/#stop/cat:17333');
		await page.reload();
		await expect(page.getByRole('heading', { name: /Downtown Transit/ })).toBeVisible();
		await expect(page.getByText('3 min').first()).toBeVisible();
		await expectFits(page, 'stop');

		await page.getByRole('button', { name: 'Favorite' }).click();
		await page.getByRole('button', { name: 'Close' }).click();
		await page.getByRole('button', { name: 'Routes', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Favorites' })).toBeVisible();
		await expectFits(page, 'routes with favorites');
	});
}

test('tapping a bus shows its route and next stops', async ({ page }) => {
	await mockApis(page);
	await page.goto('/');
	await page.getByRole('button', { name: /Cherry Ave\/Harris Rd, bus 100/ }).dispatchEvent('click');
	await expect(page.getByRole('heading', { name: 'Cherry Ave/Harris Rd' })).toBeVisible();
	await expect(page.getByText('CAT bus 100')).toBeVisible();
	// Every stop ahead, through the end of this trip and into the next one.
	const rows = page.locator('.sheet .row');
	await expect(rows).toHaveCount(31);
	await expect(rows.first()).toContainText('W Main St at 11th St Eastbound');
	await expect(rows.nth(11)).toContainText('Downtown Transit Station');
});

test('favorite stops head the list of stops ahead of a bus', async ({ page }) => {
	await mockApis(page);
	await page.goto('/#stop/cat:17333');
	await page.getByRole('button', { name: 'Favorite' }).click();
	await page.getByRole('button', { name: /Cherry Ave\/Harris Rd, bus 100/ }).dispatchEvent('click');
	const rows = page.locator('.sheet .row');
	await expect(rows).toHaveCount(31);
	await expect(rows.first()).toContainText('Downtown Transit Station');
	await expect(rows.nth(1)).toContainText('W Main St at 11th St Eastbound');
});

test('hiding an agency removes its buses', async ({ page }) => {
	await mockApis(page);
	await page.goto('/');
	await expect(page.locator('.bus')).toHaveCount(31);
	await page.getByRole('button', { name: 'Routes', exact: true }).click();
	await page.getByRole('checkbox', { name: 'UVA' }).uncheck();
	await expect(page.locator('.bus')).toHaveCount(20);
});

test('starred stops and routes are kept and listed under Favorites', async ({ page }) => {
	await mockApis(page);
	await page.goto('/#stop/cat:17333');
	const star = page.getByRole('button', { name: 'Favorite' });
	await expect(star).toHaveAttribute('aria-pressed', 'false');
	await star.click();
	await expect(star).toHaveAttribute('aria-pressed', 'true');

	// A bus stars its route.
	await page.getByRole('button', { name: /Cherry Ave\/Harris Rd, bus 100/ }).dispatchEvent('click');
	await page.getByRole('button', { name: 'Favorite' }).click();

	await page.goto('/');
	await page.reload();
	await page.getByRole('button', { name: 'Routes', exact: true }).click();
	const rows = page.locator('.sheet ul').first().getByRole('button');
	await expect(rows).toHaveText([/Downtown Transit Station/, /Cherry Ave\/Harris Rd/]);

	await rows.first().click();
	await expect(page.getByRole('heading', { name: /Downtown Transit/ })).toBeVisible();
	await page.getByRole('button', { name: 'Favorite' }).click();
	await page.getByRole('button', { name: 'Close' }).click();
	await page.getByRole('button', { name: 'Routes', exact: true }).click();
	await expect(rows).toHaveText([/Cherry Ave\/Harris Rd/]);
});

test('the box around the favorites is kept for the next launch', async ({ page }) => {
	await mockApis(page);
	await page.goto('/#stop/cat:17333');
	await page.getByRole('button', { name: 'Favorite' }).click();
	const home = () => page.evaluate(() => JSON.parse(localStorage.getItem('cr:home') ?? 'null'));
	await expect.poll(home).toEqual([[-78.47733306884766, 38.028987884521484], [-78.47733306884766, 38.028987884521484]]);

	// Adding a route widens it to the whole line.
	await page.getByRole('button', { name: /Pantops, bus/ }).first().dispatchEvent('click');
	await page.getByRole('button', { name: 'Favorite' }).click();
	await expect.poll(async () => (await home())[1][0]).toBeGreaterThan(-78.46);

	await page.getByRole('button', { name: 'Favorite' }).click();
	await page.goto('/#stop/cat:17333');
	await page.reload();
	await page.getByRole('button', { name: 'Favorite' }).click();
	await expect.poll(home).toBeNull();
});

test('Jaunt is off and loads nothing until switched on', async ({ page }) => {
	await mockApis(page);
	const calls: string[] = [];
	page.on('request', (r) => r.url().includes('jaunt.transloc.com') && calls.push(r.url()));
	await page.goto('/');
	await expect(page.locator('.bus')).toHaveCount(31);
	await page.getByRole('button', { name: 'Routes', exact: true }).click();
	const jaunt = page.getByRole('checkbox', { name: 'Jaunt' });
	await expect(jaunt).not.toBeChecked();
	expect(calls).toEqual([]);
	await jaunt.check();
	await expect.poll(() => calls.length).toBeGreaterThan(0);
});
