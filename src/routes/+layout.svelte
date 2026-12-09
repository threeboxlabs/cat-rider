<script lang="ts">
	import '../app.css';
	import { dev } from '$app/env';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	$effect(() => {
		if (!dev && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
	});
</script>

{@render children()}
