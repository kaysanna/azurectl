<script lang="ts">
  // Draws only the rows on screen; every row has the same height.
  import type { Snippet } from 'svelte';
  let { count, height, row, header, width = '100%', resetKey = null }: {
    count: number; height: number; row: Snippet<[number]>; header?: Snippet; width?: string; resetKey?: unknown;
  } = $props();

  let box: HTMLDivElement | undefined = $state();
  let top = $state(0);
  let view = $state(600);

  const visible = $derived.by(() => {
    const first = Math.max(0, Math.floor(top / height) - 8);
    const last = Math.min(count, Math.ceil((top + view) / height) + 8);
    return Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i);
  });

  $effect(() => { resetKey; if (box) box.scrollTop = 0; });

  /** Scrolls only as far as needed to show the row, with one more row beyond it. */
  export function reveal(i: number) {
    if (!box) return;
    const y = i * height;
    if (y - height < box.scrollTop) box.scrollTop = Math.max(0, y - height);
    else if (y + 2 * height > box.scrollTop + box.clientHeight) box.scrollTop = y + 2 * height - box.clientHeight;
  }
</script>

<div class="box" bind:this={box} bind:clientHeight={view} onscroll={() => (top = box!.scrollTop)}>
  {#if header}<div class="header" style="width:{width};min-width:100%">{@render header()}</div>{/if}
  <div class="space" style="height:{count * height}px;width:{width};min-width:100%">
    {#each visible as i (i)}<div class="line" style="top:{i * height}px;height:{height}px">{@render row(i)}</div>{/each}
  </div>
</div>

<style>
  .box { flex: 1; min-width: 0; min-height: 0; overflow: auto; position: relative; }
  .header { position: sticky; top: 0; z-index: 2; }
  .space { position: relative; }
  .line { position: absolute; left: 0; right: 0; }
</style>
