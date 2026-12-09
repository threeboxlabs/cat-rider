// Picks up a new release without prompts, as GridZero does: check at every
// launch and every return to the foreground, and if a new version is ready
// before the rider has touched anything, switch to it and reload once. A rider
// who is already using the map is left alone; they get it next time.
export async function watchForUpdates() {
	if (!('serviceWorker' in navigator)) return;
	let touched = false;
	let requested = false;
	for (const event of ['pointerdown', 'keydown', 'wheel']) {
		document.addEventListener(event, () => (touched = true), { capture: true, passive: true });
	}
	navigator.serviceWorker.addEventListener('controllerchange', () => {
		if (!requested) return;
		// Tells the map to stay where it is rather than return to the opening view.
		sessionStorage.setItem('cr:resume', '1');
		location.reload();
	});
	try {
		const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
		const adopt = () => {
			if (!navigator.serviceWorker.controller || !registration.waiting || touched || document.hidden || requested) return;
			requested = true;
			registration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
		};
		const watch = () => {
			const installing = registration.installing;
			installing?.addEventListener('statechange', () => {
				if (installing.state === 'installed') adopt();
			});
		};
		registration.addEventListener('updatefound', watch);
		watch();
		document.addEventListener('visibilitychange', () => {
			if (document.hidden) return;
			// Coming back to the app counts as a fresh start.
			touched = false;
			void registration.update().then(adopt).catch(() => {});
		});
		adopt();
		await registration.update();
		adopt();
	} catch {
		// Offline, a failed download, or no service workers: keep the current app.
	}
}
