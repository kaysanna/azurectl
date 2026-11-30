<script lang="ts">
  // Embedded 96px thumbnail from the official JP client, or the entry's initial.
  let { image, name, size = 40 }: { image: string | null; name: string; size?: number } = $props();
  let failed = $state(false);
  $effect(() => {
    image;
    failed = false;
  });
  const initial = $derived((name.trim()[0] ?? '?').toUpperCase());
</script>

<span class="thumb" style="width:{size}px;height:{size}px;font-size:{Math.round(size * 0.42)}px">
  {#if image && !failed}
    <img src="/images/{image}.png" alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed = true)} />
  {:else}
    <span class="initial">{initial}</span>
  {/if}
</span>

<style>
  .thumb {
    flex: none; display: grid; place-items: center; overflow: hidden;
    border-radius: 28%;
    background: radial-gradient(120% 120% at 30% 20%, color-mix(in srgb, var(--accent) 35%, transparent), color-mix(in srgb, var(--accent-2) 14%, transparent));
  }
  img { width: 100%; height: 100%; object-fit: cover; }
  .initial { font-weight: 700; color: #fff; opacity: 0.9; }
</style>
