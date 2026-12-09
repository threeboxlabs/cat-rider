<script lang="ts">
	import { onMount } from 'svelte';
	import Map from '#lib/Map.svelte';
	import Badge from '#lib/Badge.svelte';
	import { live, sources } from '#lib/live.svelte.ts';
	import type { Arrival, Route, Stop } from '#lib/types.ts';

	onMount(() => live.start());

	const sel = $derived(live.selection);
	const stop = $derived(sel?.kind === 'stop' ? live.stops[sel.key] : undefined);
	const bus = $derived(sel?.kind === 'bus' ? live.vehicles.find((v) => v.key === sel.key) : undefined);
	const route = $derived(sel?.kind === 'route' ? live.routes[sel.key] : bus ? live.routes[bus.route] : undefined);
	const groups = $derived(
		sources.map((s) => ({
			source: s,
			routes: Object.values(live.routes)
				.filter((r) => r.agency === s.id)
				.sort((a, b) => Number(b.running) - Number(a.running))
		}))
	);
	// What the star in the sheet header applies to: the open stop, or the open route (a bus stars its route).
	const starred = $derived(stop ? { kind: 'stop' as const, key: stop.key } : route ? { kind: 'route' as const, key: route.key } : undefined);
	const favorites = $derived(
		live.favorites.flatMap((id): ({ id: string; stop: Stop; route?: undefined } | { id: string; stop?: undefined; route: Route })[] => {
			const [kind, key] = [id.slice(0, id.indexOf('/')), id.slice(id.indexOf('/') + 1)];
			const s = kind === 'stop' ? live.stops[key] : undefined;
			const r = kind === 'route' ? live.routes[key] : undefined;
			return s ? [{ id, stop: s }] : r ? [{ id, route: r }] : [];
		})
	);
	// Stops ahead of the open bus: favorites first, each group soonest first.
	// Until the full list arrives (or if it fails) fall back to the few the vehicle feed carries.
	const ahead = $derived.by(() => {
		if (!bus) return [];
		const list = live.arrivals?.length ? live.arrivals : bus.next;
		const starred = (a: Arrival) => !!a.stop && live.isFavorite('stop', a.stop);
		return [...list.filter(starred), ...list.filter((a) => !starred(a))];
	});
	const buses = (key: string) => live.vehicles.filter((v) => v.route === key).length;
	const due = (a: Arrival) => (a.minutes <= 0 ? 'Due' : `${a.minutes} min`);
	const agency = (id: string) => sources.find((s) => s.id === id)?.name ?? '';
</script>

<svelte:head><title>{stop ? `${stop.name} · CAT Rider` : 'CAT Rider'}</title></svelte:head>

<main>
	<Map />

	{#if !sel}
		<button class="key routes" onclick={() => live.select({ kind: 'routes', key: '' })}>Routes</button>
	{/if}
	{#if live.down.length}
		<p class="notice" role="status">No live data: {live.down.join(', ')}</p>
	{/if}

	{#if sel}
		<section class="sheet" aria-label={sel.kind === 'routes' ? 'Routes' : (stop?.name ?? route?.name ?? '')}>
			<header>
				{#if sel.kind === 'routes'}
					<h1>Routes</h1>
				{:else if stop}
					<div>
						<h1>{stop.name}</h1>
						<p class="sub">{agency(stop.agency)} stop {stop.agency === 'cat' ? stop.id : ''}</p>
					</div>
				{:else if route}
					<Badge {route} />
					<div>
						<h1>{route.name}</h1>
						<p class="sub">{agency(route.agency)}{bus ? ` bus ${bus.name}` : ''}{route.note ? ` · ${route.note}` : ''}</p>
					</div>
				{/if}
				{#if starred}
					{@const on = live.isFavorite(starred.kind, starred.key)}
					<button class="key star" class:on aria-label="Favorite" aria-pressed={on} onclick={() => live.toggleFavorite(starred.kind, starred.key)}>{on ? '★' : '☆'}</button>
				{/if}
				<button class="key close" aria-label="Close" onclick={() => live.select(null)}>✕</button>
			</header>

			<div class="body">
				{#if sel.kind === 'routes'}
					{#if favorites.length}
						<div class="agency"><h2>Favorites</h2></div>
						<ul>
							{#each favorites as f (f.id)}
								<li>
									{#if f.stop}
										<button class="row" onclick={() => live.select({ kind: 'stop', key: f.stop.key })}>
											<span class="dot"></span>
											<span class="name">{f.stop.name}<small>{agency(f.stop.agency)} stop</small></span>
										</button>
									{:else}
										<button class="row" class:off={!f.route.running} onclick={() => live.select({ kind: 'route', key: f.route.key })}>
											<Badge route={f.route} />
											<span class="name">{f.route.name}<small>{agency(f.route.agency)}</small></span>
											<span class="when">{f.route.running ? buses(f.route.key) || '' : 'Not running'}</span>
										</button>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
					{#each groups as g (g.source.id)}
						<label class="agency">
							<h2>{g.source.name}</h2>
							<input type="checkbox" checked={live.shown(g.source.id)} onchange={() => live.toggle(g.source.id)} />
						</label>
						{#if live.shown(g.source.id)}
							<ul>
								{#each g.routes as r (r.key)}
									<li>
										<button class="row" class:off={!r.running} onclick={() => live.select({ kind: 'route', key: r.key })}>
											<Badge route={r} />
											<span class="name">{r.name}{#if r.note}<small>{r.note}</small>{/if}</span>
											<span class="when">{r.running ? buses(r.key) || '' : 'Not running'}</span>
										</button>
									</li>
								{/each}
							</ul>
						{/if}
					{/each}
					<p class="credit">
						Unofficial. Live data from CAT, UVA and Jaunt. Map ©
						<a href="https://openstreetmap.org/copyright">OpenStreetMap</a>.
					</p>
				{:else if stop}
					{#if !live.arrivals}
						<p class="empty">Loading…</p>
					{:else if !live.arrivals.length}
						<p class="empty">{live.arrivalsFailed ? 'No live data' : 'No buses due'}</p>
					{:else}
						<ul>
							{#each live.arrivals as a, i (i)}
								{@const r = live.routes[a.route]}
								{#if r}
									<li class="row">
										<Badge route={r} />
										<span class="name">{r.name}<small>{a.time}{a.bus ? ` · bus ${a.bus}` : ''}</small></span>
										<span class="when" class:due={a.minutes <= 1}>{due(a)}</span>
									</li>
								{/if}
							{/each}
						</ul>
					{/if}
				{:else if bus}
					{#if ahead.length}
						<ul>
							{#each ahead as a (a.stop)}
								{@const s = a.stop ? live.stops[a.stop] : undefined}
								{#if s}
									<li>
										<button class="row" onclick={() => live.select({ kind: 'stop', key: s.key })}>
											<span class="name">{s.name}<small>{a.time}</small></span>
											{#if live.isFavorite('stop', s.key)}<span class="fav" aria-label="Favorite">★</span>{/if}
											<span class="when" class:due={a.minutes <= 1}>{due(a)}</span>
										</button>
									</li>
								{/if}
							{/each}
						</ul>
					{/if}
				{:else if route}
					<p class="empty">{route.running ? `${buses(route.key)} on the road` : 'Not running'}</p>
				{/if}
			</div>
		</section>
	{/if}
</main>

<style>
	main {
		position: fixed;
		inset: 0;
		overflow: hidden;
	}
	.key {
		min-height: var(--tap);
		padding: 0 16px;
		border: 1px solid var(--edge);
		border-bottom-width: 3px;
		border-radius: var(--r);
		background: var(--paper);
		font-weight: 650;
	}
	.key:active {
		border-bottom-width: 1px;
		translate: 0 2px;
	}
	.routes {
		position: absolute;
		top: calc(10px + env(safe-area-inset-top));
		left: calc(10px + env(safe-area-inset-left));
	}
	.notice {
		position: absolute;
		left: 50%;
		top: calc(64px + env(safe-area-inset-top));
		translate: -50% 0;
		max-width: calc(100% - 20px);
		padding: 6px 12px;
		border-radius: var(--r);
		background: var(--ink);
		color: var(--paper);
		font-size: 0.875rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.routes,
	.notice,
	.sheet {
		z-index: 3;
	}
	.sheet {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		flex-direction: column;
		max-height: 50%;
		padding-bottom: env(safe-area-inset-bottom);
		border-top: 1px solid var(--edge);
		border-radius: 12px 12px 0 0;
		background: var(--paper);
		box-shadow: 0 -2px 12px rgb(0 0 0 / 0.18);
	}
	@media (min-width: 700px) {
		.sheet {
			top: calc(10px + env(safe-area-inset-top));
			left: calc(10px + env(safe-area-inset-left));
			right: auto;
			bottom: auto;
			width: 350px;
			max-height: calc(100% - 20px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
			padding-bottom: 0;
			border: 1px solid var(--edge);
			border-radius: 12px;
		}
	}
	header {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 10px 10px 16px;
	}
	header div {
		min-width: 0;
	}
	h1 {
		font-size: 1.0625rem;
		font-weight: 650;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.sub {
		color: var(--muted);
		font-size: 0.8125rem;
	}
	.close,
	.star {
		flex: none;
		width: var(--tap);
		padding: 0;
	}
	.star {
		font-size: 1.25rem;
	}
	.star.on {
		color: var(--accent);
	}
	/* Whichever comes first is pushed to the right edge. */
	.star,
	.close:first-of-type {
		margin-left: auto;
	}
	/* A stop, drawn as it is on the map. */
	.dot {
		flex: none;
		width: 30px;
		height: 14px;
		background: radial-gradient(circle, var(--accent) 0 4px, var(--ink) 4.5px 6.5px, transparent 7px);
	}
	.body {
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
	}
	.agency {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: var(--tap);
		padding: 0 16px;
		background: var(--surface);
	}
	h2 {
		font-size: 0.8125rem;
		font-weight: 650;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	input[type='checkbox'] {
		width: 22px;
		height: 22px;
		margin: 0;
		accent-color: var(--accent);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: 52px;
		padding: 6px 16px;
		border: 0;
		border-bottom: 1px solid var(--line);
		background: none;
		text-align: left;
	}
	.row.off {
		color: var(--muted);
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		color: var(--muted);
		font-size: 0.8125rem;
	}
	.when {
		flex: none;
		font-weight: 650;
	}
	.row.off .when {
		font-weight: 400;
		font-size: 0.8125rem;
	}
	.due,
	.fav {
		color: var(--accent);
	}
	.fav {
		flex: none;
	}
	.empty,
	.credit {
		padding: 14px 16px;
		color: var(--muted);
	}
	.credit {
		font-size: 0.8125rem;
	}
</style>
