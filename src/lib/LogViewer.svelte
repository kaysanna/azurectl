<script lang="ts">
  // Combat logs: pick a battle or open any combat-log.json, then read it hit by hit.
  import { onMount } from 'svelte';
  import { glass } from './glass';
  import Icon from './Icon.svelte';
  import VirtualRows from './VirtualRows.svelte';
  import LogHit from './LogHit.svelte';
  import LogAnalytics from './LogAnalytics.svelte';
  import LogTables from './LogTables.svelte';
  import LogTeam from './LogTeam.svelte';
  import { api, inTauri, type LogFile } from './api';
  import { catalogName } from './catalog';
  import { CombatLog, EVENT_KINDS, parseLog, clock, fmt, pct, type EventKind, type LogEvent } from './combat-log';

  let { root, active }: { root: string; active: boolean } = $props();

  let files = $state.raw<LogFile[]>([]);
  let listing = $state(false);
  let path = $state('');
  let title = $state('');
  let loading = $state(false);
  let error = $state('');
  let log = $state.raw<CombatLog | null>(null);
  let events = $state.raw<LogEvent[]>([]);
  let run = $state(1);
  let tab = $state<'log' | 'analytics' | 'team' | 'tables'>('log');
  let request = 0;

  let kinds = $state<Record<EventKind, boolean>>({ hit: true, cast: true, buff: false, effect: false, swap: false, break: false, energy: false, hp: false, defense: false });
  let hero = $state(''), skill = $state(''), element = $state(''), damageType = $state(''), target = $state(''), query = $state('');
  /** The event shown beside the list. */
  let selected = $state.raw<LogEvent | null>(null);
  let pins = $state.raw<LogEvent[]>([]);
  let split: HTMLDivElement | undefined = $state();
  /** Share of the split that the list takes, in percent. */
  let share = $state(Number(localStorage.getItem('logSplit')) || 48);
  let list: { reveal: (i: number) => void } | undefined = $state();
  let shown = $state<Record<string, boolean>>({ damage: true });
  let picker: HTMLInputElement | undefined = $state();
  let searchEl: HTMLInputElement | undefined = $state();

  const lookup = { pet: (id: string) => catalogName('pet_names', id, ''), soul: (id: string) => catalogName('soul_names', id, ''), gear: (id: string) => catalogName('gear_names', id, '') };
  const tabs = [['log', 'Log'], ['analytics', 'Analytics'], ['team', 'Team'], ['tables', 'Tables']] as const;
  const unique = (list: string[]) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));

  const heroes = $derived(unique(events.map((e) => e.hero)));
  const skills = $derived(unique(events.filter((e) => (e.kind === 'hit' || e.kind === 'cast') && (!hero || e.hero === hero)).map((e) => e.skill)));
  const hits = $derived(events.filter((e) => e.kind === 'hit'));
  const elements = $derived(unique(hits.map((e) => e.element)));
  const damageTypes = $derived(unique(hits.map((e) => e.damageType)));
  const targets = $derived(unique(hits.map((e) => e.target)));
  // Element, damage type and target only describe hits, so they narrow the list to hits.
  const matching = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return events.filter((e) => (!hero || e.hero === hero) && (!skill || e.skill === skill) && (!element || e.element === element)
      && (!damageType || e.damageType === damageType) && (!target || e.target === target) && (!q || e.search.includes(q)));
  });
  const visible = $derived(matching.filter((e) => kinds[e.kind]));
  const summary = $derived.by(() => {
    if (!log) return null;
    const t = log.t('runs'), row = t.by('run', run)[0] ?? [];
    const dealt = hits.filter((e) => e.hero && e.damage > 0);
    const damage = t.num(row, 'hero_damage') || dealt.reduce((s, e) => s + e.damage, 0);
    const seconds = t.num(row, 'active_s') || Math.max(1, ...dealt.map((e) => e.time));
    return { damage, seconds, dps: t.num(row, 'dps') || damage / seconds, score: t.num(row, 'encounter_score') || t.num(row, 'score') || 0, normalized: log.normalizedScore(run), party: t.str(row, 'party').split('; ').filter(Boolean).join(', ') };
  });
  const filtering = $derived(!!(hero || skill || element || damageType || target || query.trim()));
  const picked = $derived(matching.filter((e) => e.kind === 'hit' && e.hero && e.damage > 0));
  const pickedDamage = $derived(picked.reduce((s, e) => s + e.damage, 0));
  const resetKey = $derived(`${path}|${run}|${hero}|${skill}|${element}|${damageType}|${target}|${query}|${Object.values(kinds).join()}`);
  const two = $derived(!!selected || pins.length > 0);
  const at = $derived(selected ? visible.indexOf(selected) : -1);
  $effect(() => { if (skill && !skills.includes(skill)) skill = ''; });

  const days = $derived.by(() => {
    const m = new Map<string, LogFile[]>();
    for (const f of files) { const k = f.group; const l = m.get(k); if (l) l.push(f); else m.set(k, [f]); }
    return [...m];
  });

  async function refresh() {
    listing = true;
    try { files = await api.listLogs(root); } catch (e) { error = String(e); } finally { listing = false; }
  }
  onMount(refresh);

  function clearFilters() { hero = skill = element = damageType = target = query = ''; }
  function choose(n: number) { run = n; clearFilters(); selected = null; pins = []; events = log!.events(n); }

  async function load(name: string, id: string, read: () => Promise<ArrayBuffer>) {
    const mine = ++request;
    loading = true;
    error = '';
    try {
      const text = new TextDecoder().decode(await read());
      await new Promise((r) => setTimeout(r)); // let the spinner draw before the parse
      if (mine !== request) return;
      const next = new CombatLog(parseLog(text), lookup);
      const main = next.mainRun();
      const list = next.events(main);
      log = next;
      run = main;
      clearFilters();
      selected = null;
      pins = [];
      events = list;
      title = name;
      path = id;
    } catch (e) {
      if (mine === request) error = String((e as Error).message ?? e);
    } finally {
      if (mine === request) loading = false;
    }
  }
  const nameOf = (p: string) => { const s = p.split(/[\\/]/); return /^combat-log\.json$/i.test(s.at(-1)!) ? s.at(-2) ?? p : s.at(-1)!; };
  const openPath = (p: string) => load(nameOf(p), p, () => api.readLog(p));

  async function openAny() {
    if (!inTauri) return picker?.click();
    const { open: pick } = await import('@tauri-apps/plugin-dialog');
    const file = await pick({ title: 'Open a combat log', filters: [{ name: 'Combat log', extensions: ['json'] }] });
    if (typeof file === 'string') openPath(file);
  }
  async function chooseFolder() {
    if (!inTauri) return;
    const { open: pick } = await import('@tauri-apps/plugin-dialog');
    const dir = await pick({ directory: true, title: 'Choose a Combat Logs folder' });
    if (typeof dir !== 'string') return;
    await api.setLogsFolder(dir).catch((e) => (error = String(e)));
    refresh();
  }
  function step(by: number) {
    // A pinned event can be filtered out of the list: go on from its time.
    let from = at;
    if (from < 0) { const next = visible.findIndex((e) => e.time >= selected!.time); from = next < 0 ? visible.length : by > 0 ? next - 1 : next; }
    const i = Math.min(visible.length - 1, Math.max(0, from + by));
    if (!visible[i]) return;
    selected = visible[i];
    list?.reveal(i);
  }
  function pin(e: LogEvent) {
    pins = pins.includes(e) ? pins.filter((p) => p !== e) : [...pins, e].sort((a, b) => a.time - b.time);
  }
  function showPinned(e: LogEvent) {
    selected = e;
    const i = visible.indexOf(e);
    if (i >= 0) list?.reveal(i);
  }
  function resize(to: number) {
    share = Math.min(75, Math.max(25, to));
    localStorage.setItem('logSplit', String(Math.round(share)));
  }
  function drag(e: PointerEvent) {
    const bar = e.currentTarget as HTMLElement, box = split!.getBoundingClientRect();
    const stacked = getComputedStyle(split!).flexDirection === 'column';
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => resize((stacked ? (m.clientY - box.top) / box.height : (m.clientX - box.left) / box.width) * 100);
    const stop = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('lostpointercapture', stop); };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', stop);
  }
  function onkey(e: KeyboardEvent) {
    if (!active) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'f' && tab === 'log') { e.preventDefault(); searchEl?.focus(); searchEl?.select(); }
    else if (e.key === 'F5') { e.preventDefault(); refresh(); }
    else if (tab === 'log' && selected && !(e.target as HTMLElement).closest('input, select')) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'Escape') selected = null;
      else if (e.key.toLowerCase() === 'p' && !e.ctrlKey) pin(selected);
    }
  }
</script>

<svelte:window onkeydown={onkey} />

{#snippet line(e: LogEvent, onclick: () => void)}
  {@const m = e.kind === 'hit' ? log!.multiplier(e.row) : null}
  <button class="event k-{e.kind}" class:open={e === selected} aria-pressed={e === selected} {onclick}>
    <span class="time">{clock(e.time)}</span><span class="type">{e.type}</span>
    <span class="desc"><span class="what">{e.actor}{#if e.hero && e.hero !== e.actor && !e.actor.startsWith(e.hero)}{' '}<small>({e.hero})</small>{/if} / {e.text}{m == null ? '' : ` [${pct(m, 2)}]`}</span>{#if e.kind === 'hit'}<span class="dmg"><span class="label">{'- Dmg: '}</span><b class:crit={e.crit}>{fmt(e.damage)}</b>{#if e.crit}{' '}<small class="crit">CRIT</small>{/if}</span>{/if}</span>
    {#if e.element}<span class="tag">{e.element}</span>{/if}
    {#if pins.includes(e)}<span class="pinned" title="Pinned"><Icon name="pin" size={12} /></span>{/if}
    <span class="arrow">▶</span>
  </button>
{/snippet}

<input type="file" accept=".json" hidden bind:this={picker} onchange={(e) => { const f = e.currentTarget.files?.[0]; if (f) load(f.name, f.name, () => f.arrayBuffer()); e.currentTarget.value = ''; }} />

<div class="logs">
  <aside class="panel liquid-glass" use:glass={{ blurRadius: 9 }}>
    <button class="btn primary" onclick={openAny} disabled={loading}><Icon name="folder" size={16} /> Open a log</button>
    <select class="input" value={path} disabled={loading || (!files.length && !path)} aria-label="Saved battles" onchange={(e) => e.currentTarget.value && openPath(e.currentTarget.value)}>
      <option value="">{listing ? 'Looking for battles…' : files.length ? `Saved battles (${files.length})` : 'No saved battles found'}</option>
      {#if path && !files.some((f) => f.path === path)}<option value={path}>{title}</option>{/if}
      {#each days as [day, list] (day)}<optgroup label={day}>{#each list as f (f.path)}<option value={f.path}>{f.name}</option>{/each}</optgroup>{/each}
    </select>
    <div class="pair">
      <button class="btn" onclick={chooseFolder} disabled={!inTauri}>Folder</button>
      <button class="btn" onclick={refresh} disabled={listing}>Refresh</button>
    </div>

    {#if log}
      {#if log.runs.length > 1}
        <select class="input" value={run} onchange={(e) => choose(Number(e.currentTarget.value))} aria-label="Battle in this file">{#each log.runs as r (r)}<option value={r}>{log.runLabel(r)}</option>{/each}</select>
      {/if}
      {#if tab === 'log' || tab === 'analytics'}
        <div class="section-label">Filters</div>
        {#if tab === 'log'}
          <div class="kinds">
            {#each EVENT_KINDS as [k, label] (k)}<button class:on={kinds[k]} aria-pressed={kinds[k]} onclick={() => (kinds[k] = !kinds[k])}>{label}</button>{/each}
          </div>
        {/if}
        <input class="input" bind:this={searchEl} bind:value={query} placeholder="Search (Ctrl+F)" aria-label="Search events" spellcheck="false" />
        <select class="input" bind:value={hero} aria-label="Character"><option value="">All characters</option>{#each heroes as x (x)}<option>{x}</option>{/each}</select>
        <select class="input" bind:value={skill} aria-label="Skill"><option value="">All skills</option>{#each skills as x (x)}<option>{x}</option>{/each}</select>
        <select class="input" bind:value={element} aria-label="Element"><option value="">All elements</option>{#each elements as x (x)}<option>{x}</option>{/each}</select>
        <select class="input" bind:value={damageType} aria-label="Damage type"><option value="">All damage types</option>{#each damageTypes as x (x)}<option>{x}</option>{/each}</select>
        <select class="input" bind:value={target} aria-label="Target"><option value="">All targets</option>{#each targets as x (x)}<option>{x}</option>{/each}</select>
        {#if filtering}
          <button class="btn" onclick={clearFilters}>Clear filters</button>
          <p class="picked">{#if tab === 'log'}{fmt(visible.length)} events<br />{/if}{fmt(pickedDamage)} damage<br />{fmt(picked.length)} hits · {summary?.damage ? pct(pickedDamage / summary.damage) : '-'} of the team</p>
        {/if}
      {/if}
    {/if}
  </aside>

  <section class="view panel liquid-glass" use:glass={{ blurRadius: 9 }}>
    {#if error}<div class="error" role="alert"><Icon name="alert" size={16} />{error}<button class="icon-btn" onclick={() => (error = '')} aria-label="Close"><Icon name="x" size={14} /></button></div>{/if}
    {#if loading}
      <div class="placeholder"><span class="spinner"></span>Opening the log…</div>
    {:else if !log}
      <div class="placeholder"><Icon name="list" size={30} />Pick a saved battle on the left, or open any combat-log.json.<button class="btn" onclick={openAny}>Open a log</button></div>
    {:else}
      <header class="top">
        <div class="tabs" role="tablist">{#each tabs as [k, label] (k)}<button role="tab" aria-selected={tab === k} class:on={tab === k} onclick={() => (tab = k)}>{label}</button>{/each}</div>
        <div class="stats" title={title}>
          {#if summary}<b class="wide-only">{summary.party || title}</b>{#if summary.score}<span title={summary.normalized == null ? 'Actual score' : `Crits at their average. Actual score ${fmt(summary.score)}`}>Score {fmt(summary.normalized ?? summary.score)}{#if summary.normalized != null}<span class="wide-only">{' '}({fmt(summary.score)} actual)</span>{/if}</span>{/if}<span class="wide-only">{fmt(summary.damage)} dmg</span><span>{fmt(summary.dps)} DPS</span><span>{fmt(summary.seconds, 1)}s</span>{/if}
        </div>
      </header>
      {#if tab === 'log'}
        <div class="split" class:two bind:this={split}>
        <div class="left" style:flex-basis={two ? `${share}%` : null}>
        {#if visible.length}
          <VirtualRows bind:this={list} count={visible.length} height={28} {resetKey}>
            {#snippet row(i)}
              {@const e = visible[i]}
              {#if e}
                {@render line(e, () => (selected = e === selected ? null : e))}
              {/if}
            {/snippet}
          </VirtualRows>
        {:else}<div class="placeholder">No events for these filters.</div>{/if}
        </div>
        {#if two}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
          <div class="divider" role="separator" tabindex="0" aria-label="Resize the two halves" aria-valuenow={Math.round(share)} aria-valuemin="25" aria-valuemax="75"
            title="Drag to resize, double-click to reset" onpointerdown={drag} ondblclick={() => resize(48)}
            onkeydown={(e) => { if (e.key === 'ArrowLeft') resize(share - 2); else if (e.key === 'ArrowRight') resize(share + 2); }}></div>
          <section class="detail" aria-label="Event details">
            {#if pins.length}
              <div class="pins">
                <header><span>Pinned ({pins.length})</span><button class="icon-btn" onclick={() => (pins = [])} aria-label="Unpin all" title="Unpin all"><Icon name="x" size={14} /></button></header>
                {#each pins as e (e)}
                  <div class="pin">{@render line(e, () => showPinned(e))}<button class="icon-btn" onclick={() => pin(e)} aria-label="Unpin" title="Unpin"><Icon name="x" size={12} /></button></div>
                {/each}
              </div>
            {/if}
            {#if selected}
              <header>
                <button class="icon-btn up" onclick={() => step(-1)} disabled={at === 0 || !visible.length} aria-label="Previous event" title="Previous (↑)"><Icon name="down" size={14} /></button>
                <button class="icon-btn" onclick={() => step(1)} disabled={at === visible.length - 1} aria-label="Next event" title="Next (↓)"><Icon name="down" size={14} /></button>
                <span>{clock(selected.time)} · {selected.actor} / {selected.text}{#if selected.kind === 'hit'}{' '}<b>{fmt(selected.damage)}</b>{/if}</span>
                <button class="icon-btn" class:on={pins.includes(selected)} aria-pressed={pins.includes(selected)} onclick={() => pin(selected!)} aria-label="Pin" title="Pin (P)"><Icon name="pin" size={14} /></button>
                <button class="icon-btn" onclick={() => (selected = null)} aria-label="Close details" title="Close (Esc)"><Icon name="x" size={14} /></button>
              </header>
              <div class="scroll"><LogHit {log} event={selected} {run} {shown} /></div>
            {/if}
          </section>
        {/if}
        </div>
      {:else if tab === 'analytics'}<LogAnalytics {log} {run} events={matching} all={events} seconds={summary?.seconds ?? 1} />
      {:else if tab === 'team'}<LogTeam {log} {run} />
      {:else}<LogTables {log} />{/if}
    {/if}
  </section>
</div>

<style>
  .logs {
    --log-line: color-mix(in srgb, var(--glass-page-fg) 10%, transparent);
    --log-hover: color-mix(in srgb, var(--glass-page-fg) 8%, transparent);
    --log-deep: #191919; --log-row: #232323; --log-head: #2b2b2b;
    display: grid; grid-template-columns: 218px minmax(0, 1fr); gap: 14px; min-height: 0;
  }
  :global(html[data-theme='light']) .logs { --log-deep: #fafafa; --log-row: #f0f0f2; --log-head: #e4e4e8; }
  aside { display: flex; flex-direction: column; gap: 7px; padding: 12px; min-height: 0; overflow-y: auto; }
  aside > * { flex: none; }
  aside .input { width: 100%; height: 32px; font-size: 13px; }
  aside .btn { height: 34px; padding: 0 10px; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
  aside .section-label { margin: 8px 0 0; }
  .kinds { display: flex; flex-wrap: wrap; gap: 5px; }
  .kinds button { flex: 1 1 auto; padding: 4px 8px; font-size: 12px; color: var(--muted); background: var(--field); border: 1px solid var(--glass-border); border-radius: 6px; }
  .kinds button:hover { background: var(--field-hover); }
  .kinds button.on { color: var(--glass-page-fg); background: color-mix(in srgb, var(--accent) 32%, transparent); border-color: color-mix(in srgb, var(--accent) 60%, transparent); }
  .picked { margin: 2px 0 0; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }

  .view.panel { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: var(--log-deep); }
  .top { display: flex; align-items: center; gap: 12px; flex: none; padding: 0 14px 0 6px; background: var(--log-row); border-bottom: 1px solid var(--log-line); }
  .tabs { display: flex; }
  .tabs button { padding: 11px 13px 9px; font-size: 12px; font-weight: 500; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); background: none; border: 0; border-bottom: 2px solid transparent; }
  .tabs button:hover { color: var(--glass-page-fg); }
  .tabs button.on { color: var(--glass-page-fg); border-bottom-color: var(--accent); }
  .stats { display: flex; gap: 12px; margin-left: auto; min-width: 0; overflow: hidden; font-size: 12px; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .stats b { overflow: hidden; text-overflow: ellipsis; font-weight: 600; color: var(--glass-page-fg); }
  @media (max-width: 1180px) { .wide-only { display: none; } }
  .error { display: flex; align-items: center; gap: 8px; padding: 8px 14px; font-size: 13px; background: color-mix(in srgb, var(--danger) 18%, transparent); }
  .error button { margin-left: auto; }

  .event { display: flex; align-items: center; gap: 10px; width: 100%; height: 100%; padding: 0 12px; font-size: 12px; text-align: left; color: var(--muted); background: var(--log-row); border: 0; border-bottom: 1px solid var(--log-line); }
  .event:hover, .event.open { background: var(--log-head); }
  .event.open { box-shadow: inset 3px 0 0 var(--accent); }
  .split { flex: 1; display: flex; min-width: 0; min-height: 0; }
  .divider { flex: none; width: 7px; cursor: col-resize; background: var(--log-head); border: 0 solid var(--log-line); touch-action: none; }
  @media (max-width: 1180px) {
    .split.two { flex-direction: column; }
    .divider { width: auto; height: 7px; cursor: row-resize; }
  }
  .left { flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; }
  .two .left { flex: 0 0 48%; }
  .divider:hover, .divider:focus-visible, .divider:active { background: var(--accent); outline: none; }
  .pins { flex: none; max-height: 40%; overflow-y: auto; border-bottom: 1px solid var(--log-line); }
  .pins header { position: sticky; top: 0; z-index: 1; }
  .pin { display: flex; height: 28px; background: var(--log-row); }
  .pin .event { flex: 1; min-width: 0; }
  .pin .icon-btn { width: 28px; height: 28px; padding: 0; }
  .pin .pinned { display: none; }
  .pinned { flex: none; display: flex; color: var(--accent); }
  .detail .icon-btn.on { color: var(--accent); }
  .detail { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .detail header { display: flex; align-items: center; gap: 4px; flex: none; height: 34px; padding: 0 8px; font-size: 12px; color: var(--muted); background: var(--log-head); }
  .detail header span { flex: 1; min-width: 0; padding: 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .detail header b { color: var(--glass-page-fg); }
  .detail header .up :global(svg) { transform: rotate(180deg); }
  .detail .scroll { flex: 1; min-height: 0; overflow: auto; }
  .two .type { width: 74px; text-align: left; }
  .two .time { width: 48px; }
  .two .dmg { margin-left: auto; }
  .two .event { gap: 6px; }
  .two .tag, .two .arrow, .two .label { display: none; }
  .time { flex: none; width: 56px; font-variant-numeric: tabular-nums; }
  .type { flex: none; width: 92px; font-weight: 600; text-align: center; color: var(--glass-page-fg); }
  .desc { flex: 1; display: flex; gap: 4px; min-width: 0; white-space: nowrap; }
  .what { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .dmg { flex: none; }
  .desc b { color: var(--glass-page-fg); font-variant-numeric: tabular-nums; }
  .desc small { font-size: 11px; opacity: 0.8; }
  .desc .crit { color: var(--warn); }
  :global(html[data-theme='light']) .desc .crit { color: #a35a00; }
  .k-cast .type { color: #7db7ee; }
  .k-break .type { color: #ef9a6a; }
  :global(html[data-theme='light']) .k-cast .type { color: #1f6fb2; }
  :global(html[data-theme='light']) .k-break .type { color: #b34a12; }
  .tag { flex: none; font-size: 11px; }
  .arrow { flex: none; font-size: 9px; }
  .open .arrow { color: var(--accent); }
  .view .placeholder { margin: auto; }
</style>
