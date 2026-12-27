<script lang="ts">
  // Draws only the rows on screen. Rows in `open` get a body below them, measured as it renders.
  import type { Snippet } from 'svelte';
  let { count, height, open = new Set(), row, body, header, width = '100%', resetKey = null }: {
    count: number; height: number; open?: Set<number>; row: Snippet<[number]>; body?: Snippet<[number]>; header?: Snippet; width?: string; resetKey?: unknown;
  } = $props();

  let box: HTMLDivElement | undefined = $state();
  let top = $state(0);
  let view = $state(600);
  let sizes = $state<Record<number, number>>({});

  const opened = $derived([...open].filter((i) => i < count).sort((a, b) => a - b));
  const topOf = (i: number) => {
    let y = i * height;
    for (const o of opened) { if (o >= i) break; y += sizes[o] ?? 0; }
    return y;
  };
  const total = $derived(topOf(count));
  const visible = $derived.by(() => {
    let lo = 0, hi = count;
    while (lo < hi) { const m = (lo + hi) >> 1; if (topOf(m + 1) <= top - 200) lo = m + 1; else hi = m; }
    const out: number[] = [];
    for (let i = lo; i < count && topOf(i) < top + view + 200; i++) out.push(i);
    return out;
  });

  $effect(() => { resetKey; sizes = {}; if (box) box.scrollTop = 0; });

  export function scrollTo(i: number) {
    if (box) box.scrollTop = Math.max(0, topOf(i) - view / 3);
  }
  function measure(node: HTMLElement, i: number) {
    const ro = new ResizeObserver(() => (sizes[i] = node.offsetHeight));
    ro.observe(node);
    return { destroy: () => ro.disconnect() };
  }
</script>

<div class="box" bind:this={box} bind:clientHeight={view} onscroll={() => (top = box!.scrollTop)}>
  {#if header}<div class="header" style="width:{width};min-width:100%">{@render header()}</div>{/if}
  <div class="space" style="height:{total}px;width:{width};min-width:100%">
    {#each visible as i (i)}
      <div class="line" style="top:{topOf(i)}px">
        <div style="height:{height}px">{@render row(i)}</div>
        {#if body && open.has(i)}<div use:measure={i}>{@render body(i)}</div>{/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .box { flex: 1; min-height: 0; overflow: auto; position: relative; }
  .header { position: sticky; top: 0; z-index: 2; }
  .space { position: relative; }
  .line { position: absolute; left: 0; right: 0; }
</style>
