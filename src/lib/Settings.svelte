<script lang="ts">
  import { glass } from './glass';
  import Icon from './Icon.svelte';
  import { api, inTauri, type UpdateStatus } from './api';
  import { prefs, savePrefs, isShown, toggleArt, setAll, applyTheme, artSrc, artwork, reloadArtwork, type Theme } from './prefs.svelte';

  let { version, upd, onnext }: { version: string; upd: UpdateStatus; onnext: () => void } = $props();

  const intervals: [number, string][] = [
    [15, 'Every 15 seconds'],
    [30, 'Every 30 seconds'],
    [45, 'Every 45 seconds'],
    [60, 'Every minute'],
    [300, 'Every 5 minutes'],
    [900, 'Every 15 minutes'],
    [0, 'Never (keep one picture)'],
  ];
  const themes: [Theme, string][] = [['system', 'Follow Windows'], ['dark', 'Dark'], ['light', 'Light']];

  const bundled = $derived(artwork.list.filter((a) => !a.custom));
  const mine = $derived(artwork.list.filter((a) => a.custom));
  const shownCount = $derived(artwork.list.filter(isShown).length);

  function setTheme(t: Theme) {
    prefs.theme = t;
    savePrefs();
    applyTheme();
  }

  async function openReleases() {
    const url = 'https://github.com/kaysanna/azurectl/releases';
    if (inTauri) (await import('@tauri-apps/plugin-opener')).openUrl(url).catch(() => {});
    else window.open(url, '_blank', 'noopener');
  }
</script>

<section class="settings panel liquid-glass" use:glass={{ blurRadius: 9 }}>
  <div class="scroll">
    <header>
      <div class="eyebrow">AzureCTL</div>
      <h1>Settings</h1>
    </header>

    <div class="group">
      <div class="group-head">
        <div>
          <h2><Icon name="image" size={18} /> Background</h2>
          <p>Azurepro artwork behind the glass. It's built into AzureCTL and works offline.</p>
        </div>
        <label class="switch">
          <input type="checkbox" bind:checked={prefs.art} onchange={savePrefs} />
          <span class="track"><span class="knob"></span></span>
          <span class="sr">Show artwork</span>
        </label>
      </div>

      {#if prefs.art}
        <div class="row-controls">
          <label class="field">
            <span>Change picture</span>
            <select class="input" bind:value={prefs.interval} onchange={savePrefs}>
              {#each intervals as [s, label] (s)}<option value={s}>{label}</option>{/each}
            </select>
          </label>
          <button class="btn" onclick={onnext} disabled={shownCount < 2}><Icon name="next" size={15} /> Next picture</button>
          <span class="grow"></span>
          <button class="btn ghost" onclick={() => setAll(artwork.list, true)}>Show all</button>
          <button class="btn ghost" onclick={() => setAll(artwork.list, false)}>Hide all</button>
        </div>
        <p class="hint">{shownCount} of {artwork.list.length} pictures in rotation. Click a picture to show or hide it.</p>

        <div class="gallery">
          {#each bundled as a (a.path)}
            <button class="tile" class:off={!isShown(a)} onclick={() => toggleArt(a)} aria-pressed={isShown(a)} title={a.name}>
              <img src={artSrc(a)} alt="" loading="lazy" decoding="async" draggable="false" />
              <span class="check"><Icon name={isShown(a) ? 'check' : 'x'} size={13} /></span>
              <span class="label">{a.name}</span>
            </button>
          {/each}
        </div>

        <div class="mine-head">
          <h3>Your pictures</h3>
          <button class="btn" onclick={() => api.openBackgroundsFolder()} disabled={!inTauri}><Icon name="folder" size={15} /> Open folder</button>
          <button class="btn ghost" onclick={reloadArtwork}><Icon name="refresh" size={15} /> Reload</button>
        </div>
        {#if mine.length}
          <div class="gallery">
            {#each mine as a (a.path)}
              <button class="tile" class:off={!isShown(a)} onclick={() => toggleArt(a)} aria-pressed={isShown(a)} title={a.name}>
                <img src={artSrc(a)} alt="" loading="lazy" decoding="async" draggable="false" />
                <span class="check"><Icon name={isShown(a) ? 'check' : 'x'} size={13} /></span>
                <span class="label">{a.name}</span>
              </button>
            {/each}
          </div>
        {:else}
          <p class="hint">Put PNG, JPG or WebP pictures in the folder (%LOCALAPPDATA%\AzureCTL\backgrounds), then press Reload.</p>
        {/if}
      {/if}
    </div>

    <div class="group">
      <h2><Icon name="sun" size={18} /> Appearance</h2>
      <div class="segmented" role="radiogroup" aria-label="Theme">
        {#each themes as [t, label] (t)}
          <button role="radio" aria-checked={prefs.theme === t} class:on={prefs.theme === t} onclick={() => setTheme(t)}>{label}</button>
        {/each}
      </div>
    </div>

    <div class="group">
      <h2><Icon name="info" size={18} /> About</h2>
      <p>AzureCTL {version} · {upd.phase === 'ready' ? `${upd.version} is ready to install` : upd.text || 'Updates are checked each time AzureCTL starts.'}</p>
      <div class="row-controls">
        {#if upd.phase === 'ready'}
          <button class="btn primary" onclick={() => api.updateRestart()}>Restart to update</button>
        {:else}
          <button class="btn" onclick={() => api.updateCheck()} disabled={upd.phase === 'checking' || upd.phase === 'downloading'}>
            {#if upd.phase === 'checking' || upd.phase === 'downloading'}<span class="spinner"></span>{:else}<Icon name="refresh" size={15} />{/if}
            Check for updates
          </button>
        {/if}
        <button class="btn ghost" onclick={openReleases}><Icon name="external" size={15} /> Releases on GitHub</button>
      </div>
      <p class="hint">Settings are kept when AzureCTL updates. Your Azurepro folder is remembered in %LOCALAPPDATA%\AzureCTL\settings.json.</p>
    </div>
  </div>
</section>

<style>
  .settings { min-height: 0; display: flex; flex-direction: column; }
  .scroll { flex: 1; overflow: auto; padding: 18px 24px 24px; }
  header h1 { margin: 2px 0 6px; font-family: var(--font-display); font-size: 24px; font-weight: 600; }
  .group { padding: 18px 0; border-top: 1px solid var(--glass-border); }
  header + .group { border-top: 0; padding-top: 6px; }
  .group-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
  h2 { display: flex; align-items: center; gap: 9px; margin: 0 0 4px; font-size: 16px; font-weight: 600; }
  h2 :global(svg) { color: var(--accent); }
  h3 { margin: 0; font-size: 14px; font-weight: 600; }
  p { margin: 0 0 12px; color: var(--muted); font-size: 13px; }
  .hint { font-size: 12px; color: var(--faint); margin: 10px 0; }
  .row-controls { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
  .row-controls .grow { flex: 1; }
  .field { display: flex; flex-direction: column; gap: 5px; }
  .field > span { font-size: 12px; font-weight: 600; color: var(--muted); }
  .field select { width: 230px; }
  .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 10px; }
  .tile { position: relative; aspect-ratio: 16 / 10; padding: 0; border: 2px solid transparent; border-radius: 12px; overflow: hidden; background: rgba(128, 128, 128, 0.15); transition: opacity 150ms ease, border-color 150ms ease, transform 120ms ease; }
  .tile:hover { transform: translateY(-1px); }
  .tile:not(.off) { border-color: color-mix(in srgb, var(--accent) 80%, transparent); }
  .tile.off { opacity: 0.4; filter: grayscale(0.7); }
  .tile img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 25%; display: block; }
  .check { position: absolute; top: 6px; right: 6px; width: 22px; height: 22px; display: grid; place-items: center; border-radius: 50%; color: #fff; background: var(--accent); box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4); }
  .tile.off .check { background: rgba(30, 30, 40, 0.8); }
  .label { position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 8px 5px; font-size: 11.5px; font-weight: 600; color: #fff; text-align: left; background: linear-gradient(transparent, rgba(0, 0, 0, 0.7)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mine-head { display: flex; align-items: center; gap: 10px; margin: 20px 0 10px; }
  .mine-head h3 { flex: 1; }
  .switch { position: relative; display: inline-flex; cursor: pointer; flex: none; margin-top: 2px; }
  .switch input { position: absolute; opacity: 0; width: 0; height: 0; }
  .track { width: 44px; height: 24px; border-radius: 999px; background: rgba(128, 128, 128, 0.35); transition: background 150ms ease; position: relative; }
  .knob { position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform 150ms ease; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); }
  .switch input:checked + .track { background: linear-gradient(135deg, #6d5ce8, #2a9fd8); }
  .switch input:checked + .track .knob { transform: translateX(20px); }
  .switch input:focus-visible + .track { outline: 2px solid var(--accent); outline-offset: 2px; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .segmented { display: inline-flex; padding: 3px; border-radius: 12px; background: var(--field); border: 1px solid var(--glass-border); margin-top: 8px; }
  .segmented button { border: 0; background: transparent; padding: 7px 16px; border-radius: 9px; font-weight: 500; font-size: 13px; color: var(--muted); }
  .segmented button.on { color: #fff; background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 90%, transparent), color-mix(in srgb, var(--accent-2) 60%, transparent)); }
</style>
