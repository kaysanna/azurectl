<script lang="ts">
  import { glass } from './glass';
  import Icon from './Icon.svelte';
  import { searchNatures, tier, family, baseName, type Nature } from './catalog';

  let {
    pool,
    noun,
    current,
    onpick,
    onclose,
  }: { pool: Nature[]; noun: string; current: Nature; onpick: (n: Nature) => void; onclose: () => void } = $props();

  let query = $state('');
  let active = $state(0);
  let input: HTMLInputElement | undefined = $state();
  let listEl: HTMLDivElement | undefined = $state();

  const shown = $derived(searchNatures(pool, query));
  const chosen = $derived(shown[active]);

  $effect(() => {
    input?.focus();
    const i = pool.findIndex((n) => n.id === current.id && n.name === current.name);
    active = Math.max(0, i);
    queueMicrotask(() => listEl?.querySelector('.on')?.scrollIntoView({ block: 'center' }));
  });

  function onsearch() {
    active = 0;
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onclose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.min(shown.length - 1, Math.max(0, active + (e.key === 'ArrowDown' ? 1 : -1)));
      queueMicrotask(() => listEl?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }));
    } else if (e.key === 'Enter' && chosen) {
      e.preventDefault();
      onpick(chosen);
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="liquid-glass-scrim" onclick={(e) => e.target === e.currentTarget && onclose()} onkeydown={key}>
  <div class="modal picker liquid-glass liquid-glass--modal" use:glass={{ blurRadius: 9 }} role="dialog" aria-modal="true" aria-label="Select {noun}">
    <header>
      <h2>Select {noun}</h2>
      <button class="icon-btn" onclick={onclose} aria-label="Close"><Icon name="x" /></button>
    </header>
    <label class="search">
      <Icon name="search" size={16} />
      <input bind:this={input} bind:value={query} oninput={onsearch} placeholder="Search by name, effect or ID" spellcheck="false" />
    </label>
    <div class="count">{shown.length} of {pool.length}</div>
    <div class="rows" bind:this={listEl} role="listbox" aria-label={noun}>
      {#each shown as n, i (n.id + n.name)}
        <button class="row" class:on={i === active} role="option" aria-selected={i === active} onclick={() => (active = i)} ondblclick={() => onpick(n)}>
          <span class="name">
            {tier(n.name) ? family(n.name) : n.name}
            {#if tier(baseName(n))}<span class="tier t-{n.rarity}">{tier(baseName(n))}</span>{/if}
          </span>
          <span class="effect">{n.effect}</span>
          {#if n.id}<span class="id">{n.id}</span>{/if}
        </button>
      {:else}
        <p class="empty">Nothing matches “{query}”.</p>
      {/each}
    </div>
    <footer>
      <button class="btn" onclick={onclose}>Cancel</button>
      <button class="btn primary" disabled={!chosen} onclick={() => chosen && onpick(chosen)}>Select {noun}</button>
    </footer>
  </div>
</div>

<style>
  .picker { width: min(760px, calc(100vw - 48px)); height: min(640px, calc(100vh - 80px)); display: flex; flex-direction: column; padding: 20px 22px; gap: 10px; }
  header { display: flex; align-items: center; justify-content: space-between; }
  h2 { margin: 0; font-size: 18px; font-weight: 600; }
  .count { font-size: 12px; color: var(--muted); }
  .rows { flex: 1; overflow: auto; margin: 0 -8px; padding: 0 8px; }
  .row {
    position: relative; display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; width: 100%; text-align: left;
    padding: 9px 12px; border: 0; border-radius: 12px; background: transparent;
  }
  .row:hover { background: rgba(128, 128, 128, 0.12); }
  .row.on { background: color-mix(in srgb, var(--accent) 26%, transparent); }
  .name { font-weight: 600; display: flex; align-items: center; gap: 8px; }
  .effect { grid-column: 1; color: var(--muted); font-size: 12.5px; }
  .id { grid-row: 1 / span 2; grid-column: 2; align-self: center; font-family: var(--mono); font-size: 12px; color: var(--faint); }
  .empty { color: var(--muted); text-align: center; margin-top: 40px; }
  footer { display: flex; justify-content: flex-end; gap: 10px; padding-top: 4px; }
</style>
