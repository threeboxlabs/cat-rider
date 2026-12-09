<script lang="ts">
	import { inkOn } from './live.svelte.ts';
	import type { Route } from './types.ts';

	let { route }: { route: Route } = $props();
</script>

<span class="badge" style:background={route.color} style:color={inkOn(route.color)}>{route.short}</span>

<style>
	.badge {
		flex: none;
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 50%;
		font-weight: 700;
		font-size: 0.875rem;
	}
</style>
