import { test as base, expect, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, join } from 'node:path';

// Serves build/ as a numbered release: bumping `version` changes sw.js (so the
// browser sees an update) and stamps the page so a test can tell which one it got.
async function serveReleases() {
	const root = fileURLToPath(new URL('../build/', import.meta.url));
	const release = { version: 1, url: '' };
	const mime: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
	const server = createServer(async (request, response) => {
		try {
			const pathname = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname);
			const file = join(root, pathname === '/' ? 'index.html' : pathname);
			let content = await readFile(file);
			if (pathname === '/sw.js') content = Buffer.from(content.toString().replace(/const APP = 'cr-\w+'/, `const APP = 'cr-test-${release.version}'`));
			if (pathname === '/') content = Buffer.from(content.toString().replace('<head>', `<head><meta name="release" content="${release.version}">`));
			response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
			response.end(content);
		} catch {
			response.writeHead(404);
			response.end();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	release.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
	return Object.assign(release, { server });
}

const test = base.extend<{ release: Awaited<ReturnType<typeof serveReleases>> }>({
	release: async ({}, use) => {
		const release = await serveReleases();
		try {
			await use(release);
		} finally {
			release.server.closeAllConnections();
			await new Promise<void>((resolve) => release.server.close(() => resolve()));
		}
	}
});

const shown = (page: Page) => page.locator('meta[name="release"]');
async function installed(page: Page) {
	await page.evaluate(() => navigator.serviceWorker.ready);
	await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}
const waiting = (page: Page) => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);

test('an untouched launch switches to a new release and still works offline', async ({ page, context, release }) => {
	await page.goto(release.url);
	await installed(page);
	await expect(shown(page)).toHaveAttribute('content', '1');

	release.version = 2;
	await page.reload();
	await expect(shown(page)).toHaveAttribute('content', '2', { timeout: 15_000 });
	await expect.poll(() => page.evaluate(() => caches.keys())).not.toContain('cr-test-1');

	await context.setOffline(true);
	await page.reload();
	await expect(shown(page)).toHaveAttribute('content', '2');
	await expect(page.getByRole('button', { name: 'Routes', exact: true })).toBeVisible();
});

test('a rider using the map is not reloaded; the update lands when they come back', async ({ page, release }) => {
	await page.goto(release.url);
	await installed(page);
	await page.getByRole('button', { name: 'Routes', exact: true }).click();

	release.version = 2;
	await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
	await expect.poll(() => waiting(page)).toBe(true);
	await expect(shown(page)).toHaveAttribute('content', '1');
	await expect(page.getByRole('heading', { name: 'Routes' })).toBeVisible();
	expect(await page.evaluate(() => caches.keys())).toContain('cr-test-1');

	// Returning to the foreground is a fresh start.
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(shown(page)).toHaveAttribute('content', '2', { timeout: 15_000 });
});
