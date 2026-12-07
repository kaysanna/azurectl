<script lang="ts">
  // Artwork behind the glass: the bundled Azurepro art plus the player's own pictures,
  // filtered and paced by Settings. Two stacked layers crossfade so a change never
  // flashes the flat page.
  import { untrack } from 'svelte';
  import { prefs, artSrc, artwork, type Artwork } from './prefs.svelte';

  let layers = $state<[string | null, string | null]>([null, null]);
  let front = $state(0);
  let order: Artwork[] = [];
  let index = 0;

  function shuffle<T>(list: T[]) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function show(a: Artwork) {
    const src = artSrc(a);
    if (untrack(() => layers[front]) === src) return;
    const img = new Image();
    img.onload = () => {
      const back = front === 0 ? 1 : 0;
      layers[back] = src;
      front = back;
    };
    img.src = src;
  }

  /** Skip to the next picture (Settings' "Next picture"). */
  export function next() {
    if (!order.length) return;
    index = (index + 1) % order.length;
    show(order[index]);
  }

  // Shuffled once per artwork list; toggles keep that order instead of reshuffling.
  let shuffled: Artwork[] = [];
  let shuffledFor = -1;

  $effect(() => {
    const version = artwork.version;
    const hidden = prefs.hidden;
    const on = prefs.art;
    if (version !== shuffledFor) {
      shuffled = shuffle(artwork.list);
      shuffledFor = version;
    }
    const visible = on ? shuffled.filter((a) => !hidden.includes(a.path)) : [];
    const current = order[index];
    order = visible;
    if (!visible.length) {
      layers = [null, null];
      return;
    }
    const keep = current ? visible.findIndex((a) => a.path === current.path) : -1;
    index = keep >= 0 ? keep : 0;
    show(visible[index]);
  });

  $effect(() => {
    const seconds = prefs.interval;
    const count = prefs.art ? artwork.list.length : 0;
    if (!seconds || !count) return;
    const timer = setInterval(next, seconds * 1000);
    return () => clearInterval(timer);
  });

</script>

{#if prefs.art}
  <div class="backdrop-art" aria-hidden="true">
    {#each layers as src, i (i)}
      {#if src}<img class:on={front === i} {src} alt="" draggable="false" />{/if}
    {/each}
    <div class="shade"></div>
  </div>
{/if}

<style>
  .backdrop-art { position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
  img {
    position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 30%;
    opacity: 0;
    /* Crossfade only. A slow zoom here never stopped (the art changes before it ends), and
       every glass panel refracts the art, so it kept the GPU redrawing every frame. */
    transition: opacity 1.6s ease;
  }
  img.on { opacity: 1; }
  /* A light shade only; the panels' smoked glass carries legibility. */
  .shade {
    position: absolute; inset: 0;
    background:
      linear-gradient(90deg, color-mix(in srgb, var(--glass-page-bg) 40%, transparent) 0%, transparent 40%),
      color-mix(in srgb, var(--glass-page-bg) 22%, transparent);
  }
  @media (prefers-reduced-motion: reduce) {
    img { transition: opacity 0.4s ease; }
  }
</style>
