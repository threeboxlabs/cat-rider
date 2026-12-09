import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin, type ResolvedServerUrls } from 'vite';
import { renderUnicodeCompact } from 'uqr';

/** Prints a QR code for the LAN URL so a phone or tablet can open the dev/preview server. */
function phoneQr(): Plugin {
	const print = (urls: ResolvedServerUrls | null) => {
		const url = urls?.network[0];
		if (!url) return;
		console.log(`\n  Scan to open on a phone or tablet (${url}):\n`);
		console.log(renderUnicodeCompact(url, { border: 1 }).replace(/^/gm, '  ') + '\n');
	};
	return {
		name: 'phone-qr',
		configureServer(server) {
			server.httpServer?.once('listening', () => setTimeout(() => print(server.resolvedUrls), 50));
		},
		configurePreviewServer(server) {
			server.httpServer.once('listening', () => setTimeout(() => print(server.resolvedUrls), 50));
		}
	};
}

export default defineConfig({
	server: { host: true },
	preview: { host: true },
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		}),
		phoneQr()
	]
});
