<script lang="ts">
  import '$lib/liquid-glass.css';
  import '$lib/app.css';
  import { onMount } from 'svelte';
  import { glass } from '$lib/glass';
  import { api, inTauri, type Connection, type UpdateStatus } from '$lib/api';
  import {
    sections, expand, natureLoadout, isSetNature, isAddMissingKibos, actionError, listCommand, inspectCommand,
    catalogCommand, parseList, POTENTIAL_STATS, type Item, type Operation, type Category,
  } from '$lib/commands';
  import { natures, innatesFor, speciesOf, rarities, baseName, tier, type Nature } from '$lib/catalog';
  import Backdrop from '$lib/Backdrop.svelte';
  import Thumb from '$lib/Thumb.svelte';
  import Icon from '$lib/Icon.svelte';
  import NaturePicker from '$lib/NaturePicker.svelte';
  import Settings from '$lib/Settings.svelte';
  import LoadoutImport from '$lib/LoadoutImport.svelte';
  import LogViewer from '$lib/LogViewer.svelte';
  import { prefs, applyTheme, reloadArtwork } from '$lib/prefs.svelte';

  // ── connection ──
  let version = $state('');
  let rootInput = $state('');
  let conn = $state<Connection | null>(null);
  let player = $state(0);
  let live = $state(false);
  let connecting = $state(false);

  // ── library ──
  let page = $state(0);
  let query = $state('');
  let items = $state<Item[]>([]);
  let loading = $state(false);
  let listError = $state('');
  let counts = $state<Record<string, number>>({});
  let heroes = $state<Item[]>([]);
  const cache = new Map<string, Promise<Item[]>>();
  let epoch = 0;
  let request = 0;

  // ── editor ──
  let selectedId = $state('');
  let opIndex = $state(0);
  let values = $state<Record<string, string>>({});
  let nature = $state<Nature | null>(null);
  let innate = $state<Nature | null>(null);
  let busy = $state(false);
  let result = $state<{ ok: boolean; text: string } | null>(null);
  let status = $state('Choose your Azurepro folder to connect.');

  // ── overlays ──
  let textModal = $state<{ title: string; body: string } | null>(null);
  let picker = $state<'nature' | 'innate' | null>(null);
  let confirmBox = $state<{ title: string; lines: string[]; action: string; resolve: (ok: boolean) => void } | null>(null);
  let showActivity = $state(false);
  let showImport = $state(false);
  let activity = $state<{ time: string; uid: number; command: string; ok: boolean; output: string; via: string }[]>([]);
  let upd = $state<UpdateStatus>({ phase: 'idle', text: '', version: null, progress: 0 });
  let view = $state<'workspace' | 'logs' | 'settings'>('workspace');
  let logsOpened = $state(false);
  let backdrop: { next: () => void } | undefined = $state();
  let searchEl: HTMLInputElement | undefined = $state();

  const EYEBROW: Record<Category, string> = {
    hero: 'Your characters', heroes: 'Character catalog', gear: 'Your equipment', 'gear-catalog': 'Equipment catalog',
    soul: 'Your Anima', souls: 'Anima catalog', pet: 'Your Kibos', world: 'Maps',
  };
  const section = $derived(sections[page]);
  const op = $derived<Operation | undefined>(section.operations[opIndex]);
  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((x) => `${x.name} ${x.id} ${x.detail}`.toLowerCase().includes(q)) : items;
  });
  const selectedItem = $derived(items.find((x) => x.id === selectedId));
  const species = $derived(section.category === 'pet' ? speciesOf(selectedId) : null);
  const innateOptions = $derived(innatesFor(species));
  const accountName = $derived(conn?.accounts.find((a) => a.id === player)?.account ?? '');

  // Field values that come from pickers.
  const fieldValues = $derived.by(() => {
    const v = { ...values };
    if (op?.fields.some((f) => f.kind === 'nature')) v.gene = nature ? String(nature.id) : '';
    if (op?.fields.some((f) => f.kind === 'innate')) v.innate = innate ? (innate.id === 0 ? 'default' : String(innate.id)) : '';
    return v;
  });
  const preview = $derived.by(() => {
    if (!op) return { cmd: null as string[] | null, error: 'Choose an action.' };
    try {
      return { cmd: expand(op, selectedId.trim(), fieldValues), error: '' };
    } catch (e) {
      return { cmd: null, error: (e as Error).message };
    }
  });
  const canApply = $derived(!!conn && player > 0 && !busy && !connecting && !!preview.cmd);

  // ── helpers ──
  const key = (cat: Category) => `${conn?.server}|${player}|${cat}`;

  function getList(cat: Category): Promise<Item[]> {
    const k = key(cat);
    let p = cache.get(k);
    if (!p) {
      const server = conn!.server;
      const uid = player;
      p = api.run(server, uid, listCommand(cat)).then((r) => {
        if (!r.ok) throw new Error(r.error || r.output || 'Could not read the list.');
        const list = parseList(cat, r.output);
        if (cache.get(k) === p) {
          counts[cat] = list.length;
          if (cat === 'hero') heroes = list;
        }
        return list;
      });
      p.catch(() => cache.get(k) === p && cache.delete(k));
      cache.set(k, p);
    }
    return p;
  }

  function invalidate(cat?: Category) {
    if (cat) {
      cache.delete(key(cat));
      delete counts[cat];
    } else {
      for (const k of [...cache.keys()]) if (k.startsWith(`${conn?.server}|${player}|`)) cache.delete(k);
      counts = {};
      epoch++;
    }
  }

  async function loadLibrary() {
    const mine = ++request;
    listError = '';
    if (!conn || !player) {
      items = [];
      return;
    }
    const cat = section.category;
    const k = key(cat);
    const settled = counts[cat] !== undefined && cache.has(k);
    if (!settled) {
      loading = true;
      items = [];
    }
    try {
      const list = await getList(cat);
      if (mine !== request) return;
      items = list;
      if (selectedId && !list.some((x) => x.id === selectedId) && op?.needsSelection) selectedId = '';
      setReadyStatus();
    } catch (e) {
      if (mine === request) listError = String((e as Error).message ?? e);
    } finally {
      if (mine === request) loading = false;
    }
  }

  async function warm() {
    const mine = epoch;
    const server = conn?.server;
    const uid = player;
    for (const s of ['hero', ...sections.map((x) => x.category)] as Category[]) {
      if (mine !== epoch || conn?.server !== server || player !== uid) return;
      await getList(s).catch(() => {});
    }
  }

  function setReadyStatus() {
    if (!conn) return;
    status = `${items.length} ${items.length === 1 ? 'entry' : 'entries'} · ` + (live ? 'Live server: edits apply instantly' : 'Server offline: edits save to active.bin');
  }

  async function connect() {
    if (connecting || busy) return;
    connecting = true;
    result = null;
    status = 'Connecting to Azurepro…';
    cache.clear();
    counts = {};
    heroes = [];
    epoch++;
    try {
      const c = await api.connect(rootInput.trim());
      const previous = player;
      conn = c;
      live = c.live;
      player = c.accounts.some((a) => a.id === previous) ? previous : c.accounts[0].id;
      status = c.settings_saved ? 'Connected' : 'Connected · folder preference could not be saved';
    } catch (e) {
      conn = null;
      items = [];
      result = { ok: false, text: String(e) };
      status = 'Not connected';
    } finally {
      connecting = false;
    }
    if (conn) {
      await loadLibrary();
      warm();
    }
  }

  async function chooseFolder() {
    if (!inTauri) return;
    const { open } = await import('@tauri-apps/plugin-dialog');
    const dir = await open({ directory: true, title: 'Choose Azurepro (the folder containing build.cmd and server)' });
    if (typeof dir === 'string') {
      rootInput = dir;
      connect();
    }
  }

  async function changePlayer() {
    epoch++;
    selectedId = '';
    result = null;
    await loadLibrary();
    warm();
  }

  function changePage(i: number) {
    if (busy) return;
    view = 'workspace';
    if (i === page) return;
    page = i;
    query = '';
    selectedId = '';
    result = null;
    selectOp(0);
    loadLibrary();
  }

  function selectOp(i: number) {
    opIndex = i;
    const o = sections[page].operations[i];
    const v: Record<string, string> = {};
    for (const f of o?.fields ?? []) v[f.key] = f.initial;
    for (const f of o?.fields ?? []) if (f.kind === 'hero') v[f.key] = values[f.key] ?? '';
    values = v;
    nature = null;
    result = null;
  }

  function pick(item: Item) {
    selectedId = item.id;
    result = null;
    if (section.category === 'world' && op?.fields.some((f) => f.key === 'map')) values.map = item.id;
  }

  // A different Kibo species changes which Innate Natures apply; the same Kibo keeps the choice.
  let innateSpecies: number | null = null;
  $effect(() => {
    if (species !== innateSpecies) {
      innateSpecies = species;
      innate = innateOptions[0] ?? null;
    }
  });

  function ask(title: string, lines: string[], action: string) {
    return new Promise<boolean>((resolve) => (confirmBox = { title, lines, action, resolve }));
  }
  function answer(ok: boolean) {
    confirmBox?.resolve(ok);
    confirmBox = null;
  }

  function record(cmd: string[], ok: boolean, output: string, via: string) {
    const time = new Date().toLocaleTimeString();
    activity = [{ time, uid: player, command: cmd.join(' '), ok, output, via }, ...activity].slice(0, 100);
  }

  async function apply() {
    if (!canApply || !conn || !op || !preview.cmd) return;
    let cmd = preview.cmd;
    if (cmd[0] === 'gear' && cmd[1] === 'remove') {
      if (!(await ask('Remove equipment?', [`Equipment ${cmd[2]} will be removed from the current save.`], 'Remove'))) return;
    }
    if (cmd[0] === 'pet' && cmd[1] === 'remove') {
      const lines = [
        `Kibo ${cmd[2]} and its progression will be removed from the current save.`,
        cmd.length === 4 ? `Heir ${cmd[3]} takes its character and roulette assignments.` : 'Its character and roulette assignments will be cleared.',
        'Duel slots clear. If it is your active mount, you will dismount.',
      ];
      if (!(await ask('Remove Kibo?', lines, 'Remove Kibo'))) return;
    }
    busy = true;
    result = null;
    status = `Applying ${op.name.toLowerCase()}…`;
    const server = conn.server;
    const uid = player;
    const addMissing = isAddMissingKibos(cmd);
    try {
      if (isSetNature(cmd)) {
        const current = await api.run(server, uid, ['pet', 'inspect', cmd[2]]);
        if (!current.ok) throw new Error(current.error || current.output);
        cmd = natureLoadout(cmd, current.output);
      }
      const r = await api.run(server, uid, cmd);
      record(cmd, r.ok, r.ok ? r.output : r.error, r.via);
      if (!r.ok) throw new Error(actionError(cmd, r.error || r.output));
      result = { ok: true, text: r.output || 'Updated the active save.' };
      status = r.via === 'live' ? 'Applied live' : 'Saved to active.bin';
    } catch (e) {
      result = { ok: false, text: String((e as Error).message ?? e) };
      status = result.text.split('\n')[0];
    } finally {
      if (addMissing) invalidate('pet');
      else invalidate();
      busy = false;
    }
    await loadLibrary();
    if (!addMissing) warm();
  }

  async function runRead(title: string, args: string[], busyText: string) {
    if (!conn || busy) return;
    busy = true;
    status = busyText;
    try {
      const r = await api.run(conn.server, player, args);
      if (!r.ok) throw new Error(r.error || r.output);
      textModal = { title, body: r.output || '(no output)' };
      setReadyStatus();
    } catch (e) {
      result = { ok: false, text: String((e as Error).message ?? e) };
      status = 'Read failed';
    } finally {
      busy = false;
    }
  }

  const inspect = () =>
    runRead(selectedItem?.name ?? (section.category === 'world' ? 'World Difficulty' : `${section.name} · ${selectedId}`), inspectCommand(section.category, selectedId), 'Reading selected entry…');
  const showCatalog = () => runRead('Official catalog', catalogCommand(section.category), 'Reading official catalog…');

  function chooseRarity(pool: Nature[], current: Nature, name: string, set: (n: Nature) => void) {
    const next = rarities(current, pool).find((g) => tier(g.name) === name);
    if (next) set(next);
  }

  async function win(action: 'minimize' | 'toggleMaximize' | 'close') {
    if (!inTauri) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    getCurrentWindow()[action]();
  }

  function onkey(e: KeyboardEvent) {
    if (view !== 'workspace') return;
    if (showImport) {
      if (e.key === 'Escape' && !busy) showImport = false;
      return;
    }
    if (textModal || picker || confirmBox || showActivity) {
      if (e.key === 'Escape') {
        if (confirmBox) answer(false);
        textModal = null;
        showActivity = false;
      }
      return;
    }
    if (e.ctrlKey && e.key === 'Enter') {
      e.preventDefault();
      apply();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      searchEl?.focus();
    } else if (e.key === 'F5') {
      e.preventDefault();
      connect();
    }
  }

  onMount(() => {
    let unlisten: (() => void) | undefined;
    applyTheme();
    reloadArtwork();
    const media = matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => prefs.theme === 'system' && applyTheme();
    media.addEventListener('change', onScheme);
    (async () => {
      const info = await api.launchInfo();
      version = info.version;
      rootInput = info.root ?? '';
      upd = await api.updateStatus();
      unlisten = await api.onUpdate((s) => (upd = s));
      if (rootInput) connect();
    })();
    // Live state follows the server starting and stopping.
    const timer = setInterval(async () => {
      if (!conn) return;
      const now = await api.liveStatus(conn.server).catch(() => false);
      if (now !== live) {
        live = now;
        if (!busy) setReadyStatus();
      }
    }, 2000);
    return () => {
      clearInterval(timer);
      unlisten?.();
      media.removeEventListener('change', onScheme);
    };
  });
</script>

<svelte:window onkeydown={onkey} />

<div class="app liquid-glass-backdrop">
  <Backdrop bind:this={backdrop} />

  <div class="titlebar" data-tauri-drag-region>
    <div class="brand" data-tauri-drag-region>
      <span class="brand-mark">A</span>
      AzureCTL
      <small>Azur Promilia</small>
    </div>
    <span class="conn liquid-glass-chip" class:live={conn && live} class:offline={conn && !live}>
      <span class="dot"></span>
      {conn ? (live ? 'Live server' : 'Offline save') : 'Not connected'}
    </span>
    {#if accountName}<span class="conn liquid-glass-chip">{accountName} · UID {player}</span>{/if}
    <div class="spacer" data-tauri-drag-region></div>
    {#if upd.phase === 'ready'}
      <button class="update-pill liquid-glass-chip ready" onclick={() => api.updateRestart()}>Restart to update {upd.version ?? ''}</button>
    {:else if upd.phase === 'checking' || upd.phase === 'downloading' || upd.phase === 'installing'}
      <span class="update-pill liquid-glass-chip"><span class="spinner"></span>{upd.text}</span>
    {:else if upd.phase === 'failed'}
      <button class="update-pill liquid-glass-chip" title="Details: %LOCALAPPDATA%\AzureCTL\update-error.txt" onclick={() => api.updateCheck()}>{upd.text}</button>
    {/if}
    <div class="win-controls">
      <button class="win-btn" aria-label="Minimize" onclick={() => win('minimize')}><svg viewBox="0 0 12 12"><path d="M1 6h10" /></svg></button>
      <button class="win-btn" aria-label="Maximize" onclick={() => win('toggleMaximize')}><svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" /></svg></button>
      <button class="win-btn close" aria-label="Close" onclick={() => win('close')}><svg viewBox="0 0 12 12"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" /></svg></button>
    </div>
  </div>

  <div class="body">
    <aside class="sidebar liquid-glass" use:glass={{ blurRadius: 9 }}>
      <nav class="nav" aria-label="Sections">
        <div class="nav-label">Workspace</div>
        {#each sections as s, i (s.name)}
          <button class:on={view === 'workspace' && i === page} disabled={busy} onclick={() => changePage(i)} aria-current={view === 'workspace' && i === page ? 'page' : undefined}>
            <Icon name={s.icon} />
            {s.name}
            {#if counts[s.category] !== undefined}<span class="count">{counts[s.category]}</span>{/if}
          </button>
        {/each}
        <button disabled={!conn || !player || busy || connecting} onclick={() => (showImport = true)}><Icon name="folder" /> Import loadout</button>
        <button class:on={view === 'logs'} onclick={() => { view = 'logs'; logsOpened = true; }} aria-current={view === 'logs' ? 'page' : undefined}><Icon name="book" /> Combat logs</button>
      </nav>
      <div class="grow"></div>
      <div class="side-foot">
        <nav class="nav">
          <button onclick={() => (showActivity = true)}><Icon name="list" /> Activity{activity.length ? ` · ${activity.length}` : ''}</button>
          <button disabled={upd.phase === 'checking' || upd.phase === 'downloading'} onclick={() => (upd.phase === 'ready' ? api.updateRestart() : api.updateCheck())}>
            <Icon name="refresh" /> {upd.phase === 'ready' ? 'Restart to update' : 'Check for updates'}
          </button>
          <button class:on={view === 'settings'} onclick={() => (view = 'settings')} aria-current={view === 'settings' ? 'page' : undefined}><Icon name="gear" /> Settings</button>
        </nav>
        <span class="version">v{version}{upd.phase === 'current' ? ' · up to date' : ''}</span>
      </div>
    </aside>

    <!-- Stays mounted, so an open log survives a look at another section. -->
    {#if logsOpened}
      <main class="main settings-main" hidden={view !== 'logs'}><LogViewer root={conn?.server ?? rootInput} active={view === 'logs'} /></main>
    {/if}
    {#if view === 'settings'}
      <main class="main settings-main">
        <Settings {version} {upd} onnext={() => backdrop?.next()} />
      </main>
    {:else if view === 'workspace'}
    <main class="main">
      <section class="connect panel liquid-glass" use:glass={{ blurRadius: 9 }}>
        <label class="search folder">
          <Icon name="folder" size={16} />
          <input bind:value={rootInput} placeholder="Azurepro folder (contains build.cmd and server)" spellcheck="false" onkeydown={(e) => e.key === 'Enter' && connect()} aria-label="Azurepro folder" />
        </label>
        <button class="btn" onclick={chooseFolder} disabled={connecting || busy}>Choose folder</button>
        <select class="input" bind:value={player} onchange={changePlayer} disabled={!conn || busy || connecting} aria-label="Player account">
          {#if !conn}<option value={0}>No account</option>{/if}
          {#each conn?.accounts ?? [] as a (a.id)}<option value={a.id}>{a.account} · UID {a.id}</option>{/each}
        </select>
        <button class="btn" onclick={connect} disabled={connecting || busy || !rootInput.trim()} title="Reload (F5)">
          {#if connecting}<span class="spinner"></span>{:else}<Icon name="refresh" size={16} />{/if}
          {conn ? 'Refresh' : 'Connect'}
        </button>
      </section>

      <div class="workspace">
        <section class="library panel liquid-glass" use:glass={{ blurRadius: 9 }}>
          <header>
            <div class="eyebrow">{EYEBROW[section.category]}</div>
            <h1>{section.name}</h1>
            <p class="sub">{section.subtitle}</p>
            <label class="search">
              <Icon name="search" size={16} />
              <input bind:this={searchEl} bind:value={query} placeholder="Search {section.name.toLowerCase()} or an ID" spellcheck="false" aria-label="Search library" />
              {#if query}<button class="icon-btn" style="width:24px;height:24px" onclick={() => (query = '')} aria-label="Clear search"><Icon name="x" size={14} /></button>{/if}
            </label>
          </header>
          <div class="items" role="listbox" aria-label="{section.name} library">
            {#if !conn}
              <div class="placeholder"><Icon name="folder" size={28} />Choose your Azurepro folder to load your account.</div>
            {:else if loading}
              {#each Array(8) as _, i (i)}<div class="skeleton"></div>{/each}
            {:else if listError}
              <div class="placeholder"><Icon name="alert" size={28} />{listError}<button class="btn" onclick={loadLibrary}>Try again</button></div>
            {:else if !filtered.length}
              <div class="placeholder">{query ? `Nothing matches “${query}”.` : 'This list is empty.'}</div>
            {:else}
              {#each filtered as item (item.id)}
                <button class="item" class:on={item.id === selectedId} role="option" aria-selected={item.id === selectedId} onclick={() => pick(item)}>
                  {#if item.image}<Thumb image={item.image} name={item.name} />{/if}
                  <span class="text">
                    <span class="name">{item.name}</span>
                    <span class="detail">{item.detail || ' '}</span>
                  </span>
                  <span class="id">{item.id}</span>
                </button>
              {/each}
            {/if}
          </div>
        </section>

        <section class="editor panel liquid-glass" use:glass={{ blurRadius: 9 }}>
          <div class="scroll">
            <div class="selected">
              {#if op && !op.needsSelection && section.category !== 'world'}
                <Thumb image={null} name={section.name} size={56} />
                <div class="text">
                  <h2>{section.category === 'pet' ? 'Kibo collection' : `All ${section.name.toLowerCase()}`}</h2>
                  <p>{accountName ? `${accountName} · UID ${player}` : 'Choose a player account'}</p>
                </div>
              {:else}
                <Thumb image={selectedItem?.image ?? null} name={selectedItem?.name ?? section.name} size={56} />
                <div class="text">
                  <h2>{selectedItem?.name ?? (selectedId ? `${section.name} · ${selectedId}` : section.category === 'world' ? 'World Difficulty' : `Pick ${section.category === 'hero' || section.category === 'heroes' ? 'a character' : 'an entry'}`)}</h2>
                  <p>{selectedItem?.detail ?? (selectedId ? 'Manual ID · checked by Azurepro' : 'from the list, or enter an ID')}</p>
                </div>
                {#if section.category !== 'world'}
                  <input class="input idfield" bind:value={selectedId} placeholder="Character or inventory ID" spellcheck="false" aria-label="Selected ID" disabled={busy} />
                {/if}
              {/if}
            </div>

            <div class="section-label">Action</div>
            <div class="actions" role="radiogroup" aria-label="Action">
              {#each section.operations as o, i (o.name)}
                <button class="action" class:on={i === opIndex} class:danger={o.danger} role="radio" aria-checked={i === opIndex} disabled={busy} onclick={() => selectOp(i)}>{o.name}</button>
              {/each}
            </div>

            {#if op}
              {#if op.fields.length}
                <div class="fields">
                  {#each op.fields as f (f.key)}
                    {#if f.kind === 'nature'}
                      <label class="field">
                        <span>{f.label}</span>
                        <button class="btn picker-btn" disabled={busy} onclick={() => (picker = 'nature')}>
                          <span>{nature ? (nature.id ? nature.name : nature.name) : 'Choose a Nature'}</span><Icon name="down" size={14} />
                        </button>
                      </label>
                      <label class="field">
                        <span>Rarity</span>
                        {#if nature && rarities(nature, natures).length > 1}
                          <select class="input" value={tier(nature.name)} onchange={(e) => chooseRarity(natures, nature!, e.currentTarget.value, (n) => (nature = n))} disabled={busy}>
                            {#each rarities(nature, natures) as r (r.id)}<option value={tier(r.name)}>{tier(r.name)}</option>{/each}
                          </select>
                        {:else}
                          <select class="input" disabled><option>{nature ? tier(nature.name) || '—' : '—'}</option></select>
                        {/if}
                      </label>
                    {:else if f.kind === 'innate'}
                      <label class="field">
                        <span>{f.label}</span>
                        <button class="btn picker-btn" disabled={busy || !innateOptions.length} onclick={() => (picker = 'innate')}>
                          <span>{innateOptions.length ? innate?.name ?? 'Choose an Innate Nature' : selectedId ? 'No Innate Nature for this Kibo' : 'Select a Kibo first'}</span><Icon name="down" size={14} />
                        </button>
                      </label>
                      <label class="field">
                        <span>Rarity</span>
                        {#if innate && rarities(innate, innateOptions).length > 1}
                          <select class="input" value={tier(baseName(innate))} onchange={(e) => chooseRarity(innateOptions, innate!, e.currentTarget.value, (n) => (innate = n))} disabled={busy}>
                            {#each rarities(innate, innateOptions) as r (r.id)}<option value={tier(r.name)}>{tier(r.name)}</option>{/each}
                          </select>
                        {:else}
                          <select class="input" disabled><option>{innate ? tier(baseName(innate)) || 'Fixed' : '—'}</option></select>
                        {/if}
                      </label>
                    {:else if f.kind === 'hero'}
                      <label class="field">
                        <span>{f.label}</span>
                        {#if heroes.length}
                          <select class="input" bind:value={values[f.key]} disabled={busy}>
                            <option value="">Choose a character</option>
                            {#each heroes as h (h.id)}<option value={h.id}>{h.name} · {h.id}</option>{/each}
                          </select>
                        {:else}
                          <input class="input" bind:value={values[f.key]} placeholder="Character ID" spellcheck="false" disabled={busy} />
                        {/if}
                      </label>
                    {:else if f.choices}
                      <label class="field">
                        <span>{f.label}</span>
                        <select class="input" bind:value={values[f.key]} disabled={busy}>
                          {#each f.choices as c (c)}<option value={c}>{f.key === 'stat' ? `${POTENTIAL_STATS[c]} · ${c}` : c}</option>{/each}
                        </select>
                      </label>
                    {:else}
                      <label class="field">
                        <span>{f.label}</span>
                        <input class="input" bind:value={values[f.key]} spellcheck="false" disabled={busy} onkeydown={(e) => e.key === 'Enter' && apply()} />
                      </label>
                    {/if}
                  {/each}
                </div>
              {/if}
              <p class="note">{op.description}</p>
              {#if preview.cmd}<p class="command" title="Command sent to Azurepro">{player} {preview.cmd.join(' ')}</p>{/if}
            {/if}

            {#if result}
              <div class="result" class:ok={result.ok} class:bad={!result.ok} role="status">
                <Icon name={result.ok ? 'check' : 'alert'} size={16} />
                <pre>{result.text}</pre>
              </div>
            {/if}
          </div>
          <footer>
            <span class="status" title={status}>{busy ? '' : !preview.cmd && conn && op ? preview.error : status}</span>
            <button class="btn" onclick={inspect} disabled={!conn || busy || (section.category !== 'world' && !selectedId)} title="Show this entry's details and official limits">
              <Icon name="info" size={16} /> Inspect
            </button>
            {#if section.category !== 'world'}
              <button class="btn" onclick={showCatalog} disabled={!conn || busy} title="Show the official catalog"><Icon name="book" size={16} /> Catalog</button>
            {/if}
            <button class="btn {op?.danger ? 'danger' : 'primary'}" onclick={apply} disabled={!canApply} title="Apply (Ctrl+Enter)">
              {#if busy}<span class="spinner"></span>{/if}
              {op?.name ?? 'Apply'}
            </button>
          </footer>
        </section>
      </div>
    </main>
    {/if}
  </div>

  {#if picker === 'nature'}
    <NaturePicker pool={natures} noun="Nature" current={nature ?? natures[0]} onclose={() => (picker = null)} onpick={(n) => { nature = n; picker = null; }} />
  {:else if picker === 'innate' && innateOptions.length}
    <NaturePicker pool={innateOptions} noun="Innate Nature" current={innate ?? innateOptions[0]} onclose={() => (picker = null)} onpick={(n) => { innate = n; picker = null; }} />
  {/if}

  {#if showImport && conn}
    <LoadoutImport root={conn.server} uid={player} onclose={() => (showImport = false)} onbusy={(value) => (busy = value)} onapplied={(ok, output, via) => {
      record(['loadout', 'apply'], ok, output, via);
      result = {ok, text:output};
      invalidate();
      if (ok) status = via === 'live' ? 'Loadout applied live' : 'Loadout saved to active.bin';
      void loadLibrary();
    }} />
  {/if}

  {#if textModal}
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div class="liquid-glass-scrim" onclick={(e) => e.target === e.currentTarget && (textModal = null)}>
      <div class="modal text-modal liquid-glass liquid-glass--modal" use:glass={{ blurRadius: 9 }} role="dialog" aria-modal="true" aria-label={textModal.title}>
        <header>
          <h2>{textModal.title}</h2>
          <div>
            <button class="btn ghost" onclick={() => navigator.clipboard.writeText(textModal!.body)}>Copy</button>
            <button class="icon-btn" onclick={() => (textModal = null)} aria-label="Close"><Icon name="x" /></button>
          </div>
        </header>
        <pre>{textModal.body}</pre>
      </div>
    </div>
  {/if}

  {#if showActivity}
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div class="liquid-glass-scrim" onclick={(e) => e.target === e.currentTarget && (showActivity = false)}>
      <div class="modal text-modal liquid-glass liquid-glass--modal" use:glass={{ blurRadius: 9 }} role="dialog" aria-modal="true" aria-label="Activity">
        <header>
          <h2>Activity</h2>
          <button class="icon-btn" onclick={() => (showActivity = false)} aria-label="Close"><Icon name="x" /></button>
        </header>
        <div class="activity">
          {#each activity as a, i (i)}
            <div class="entry" class:bad={!a.ok}>
              <div class="meta"><Icon name={a.ok ? 'check' : 'alert'} size={13} />{a.time} · UID {a.uid} · {a.via === 'live' ? 'live server' : a.via === 'reader' ? 'offline reader' : 'ctl.ps1'}</div>
              <code>{a.command}</code>
              {#if a.output}<pre>{a.output}</pre>{/if}
            </div>
          {:else}
            <p class="placeholder">No commands have been run yet.</p>
          {/each}
        </div>
      </div>
    </div>
  {/if}

  {#if confirmBox}
    <div class="liquid-glass-scrim">
      <div class="modal confirm liquid-glass liquid-glass--modal" use:glass={{ blurRadius: 9 }} role="alertdialog" aria-modal="true" aria-label={confirmBox.title}>
        <h2><Icon name="alert" size={20} />{confirmBox.title}</h2>
        {#each confirmBox.lines as l (l)}<p>{l}</p>{/each}
        <footer>
          <button class="btn" onclick={() => answer(false)}>Cancel</button>
          <button class="btn danger" onclick={() => answer(true)}>{confirmBox.action}</button>
        </footer>
      </div>
    </div>
  {/if}
</div>
