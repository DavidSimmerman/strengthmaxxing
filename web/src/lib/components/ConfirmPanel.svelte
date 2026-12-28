<script lang="ts">
	/**
	 * "Are you sure?" asked in the page. Use this, not confirm(): the iPhone app's web view shows no
	 * confirm() box and answers "no". Inside a form the yes button submits it, unless `onyes` is given.
	 */
	let {
		message,
		yes,
		onyes,
		onkeep
	}: { message: string; yes: string; onyes?: () => void; onkeep: () => void } = $props();

	let root: HTMLElement | undefined = $state();
	// The button that opened this can sit at the bottom edge of the screen.
	$effect(() => root?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
</script>

<!-- scroll margins: clear of the bottom tab bar and the sticky rest timer -->
<div bind:this={root} class="scroll-mt-32 scroll-mb-28 rounded-2xl border border-line bg-panel p-4 text-left">
	<p class="mb-3 text-sm font-semibold">{message}</p>
	<div class="flex gap-2">
		<button type="button" onclick={onkeep} class="flex-1 rounded-xl border border-line py-3 font-semibold text-zinc-300"
			>Keep</button
		>
		<button
			type={onyes ? 'button' : 'submit'}
			onclick={onyes}
			class="flex-1 rounded-xl bg-red-500/20 py-3 font-bold text-red-400 active:scale-[0.98]">{yes}</button
		>
	</div>
</div>
