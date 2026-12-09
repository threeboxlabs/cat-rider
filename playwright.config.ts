import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
	testDir: './e2e',
	use: { baseURL: 'http://127.0.0.1:4341' },
	projects: [
		{ name: 'iphone-webkit', testMatch: '*.e2e.ts', use: { ...devices['iPhone 13'], browserName: 'webkit' } },
		// Playwright's WebKit cannot drive service workers; updates are tested in Chromium against build/.
		{ name: 'updates-chromium', testMatch: 'updates.sw.ts', use: { ...devices['Pixel 7'] } }
	],
	webServer: { command: 'pnpm preview --port 4341 --strictPort --host 127.0.0.1', url: 'http://127.0.0.1:4341', reuseExistingServer: !process.env.CI }
});
