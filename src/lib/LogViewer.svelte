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
  let open = $state.raw(new Set<number>());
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
    return { damage, seconds, dps: t.num(row, 'dps') || damage / seconds, score: t.num(row, 'encounter_score') || t.num(row, 'score') || 0, party: t.str(row, 'party').split('; ').filter(Boolean).join(', ') };
  });
  const filtering = $derived(!!(hero || skill || element || damageType || target || query.trim()));
  const picked = $derived(matching.filter((e) => e.kind === 'hit' && e.hero && e.damage > 0));
  const pickedDamage = $derived(picked.reduce((s, e) => s + e.damage, 0));
  const resetKey = $derived(`${path}|${run}|${hero}|${skill}|${element}|${damageType}|${target}|${query}|${Object.values(kinds).join()}`);
  $effect(() => { resetKey; open = new Set(); });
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
  function choose(n: number) { run = n; clearFilters(); events = log!.events(n); }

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
  function toggle(i: number) {
    const next = new Set(open);
    if (!next.delete(i)) next.add(i);
    open = next;
  }
  function onkey(e: KeyboardEvent) {
    if (!active) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'f' && tab === 'log') { e.preventDefault(); searchEl?.focus(); searchEl?.select(); }
    else if (e.key === 'F5') { e.preventDefault(); refresh(); }
  }
</script>

<svelte:window onkeydown={onkey} />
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
          {#if summary}<b class="wide-only">{summary.party || title}</b>{#if summary.score}<span>Score {fmt(summary.score)}</span>{/if}<span class="wide-only">{fmt(summary.damage)} dmg</span><span>{fmt(summary.dps)} DPS</span><span>{fmt(summary.seconds, 1)}s</span>{/if}
        </div>
      </header>
      {#if tab === 'log'}
        {#if visible.length}
          <VirtualRows count={visible.length} height={28} {open} {resetKey}>
            {#snippet row(i)}
              {@const e = visible[i]}
              {#if e}
                {@const m = e.kind === 'hit' ? log!.multiplier(e.row) : null}
                <button class="event k-{e.kind}" class:open={open.has(i)} aria-expanded={open.has(i)} onclick={() => toggle(i)}>
                  <span class="time">{clock(e.time)}</span><span class="type">{e.type}</span>
                  <span class="desc">{e.actor}{#if e.hero && e.hero !== e.actor && !e.actor.startsWith(e.hero)}{' '}<small>({e.hero})</small>{/if} / {e.text}{m == null ? '' : ` [${pct(m, 2)}]`}{#if e.kind === 'hit'}{' - Dmg: '}<b class:crit={e.crit}>{fmt(e.damage)}</b>{#if e.crit}{' '}<small class="crit">CRIT</small>{/if}{/if}</span>
                  {#if e.element}<span class="tag">{e.element}</span>{/if}
                  <span class="arrow">▶</span>
                </button>
              {/if}
            {/snippet}
            {#snippet body(i)}{#if visible[i]}<LogHit log={log!} event={visible[i]} {run} {shown} />{/if}{/snippet}
          </VirtualRows>
        {:else}<div class="placeholder">No events for these filters.</div>{/if}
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
  .time { flex: none; width: 56px; font-variant-numeric: tabular-nums; }
  .type { flex: none; width: 92px; font-weight: 600; text-align: center; color: var(--glass-page-fg); }
  .desc { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .desc b { color: var(--glass-page-fg); font-variant-numeric: tabular-nums; }
  .desc small { font-size: 11px; opacity: 0.8; }
  .desc .crit { color: var(--warn); }
  :global(html[data-theme='light']) .desc .crit { color: #a35a00; }
  .k-cast .type { color: #7db7ee; }
  .k-break .type { color: #ef9a6a; }
  :global(html[data-theme='light']) .k-cast .type { color: #1f6fb2; }
  :global(html[data-theme='light']) .k-break .type { color: #b34a12; }
  .tag { flex: none; font-size: 11px; }
  .arrow { flex: none; font-size: 9px; transition: transform 120ms ease; }
  .open .arrow { transform: rotate(90deg); }
  .view .placeholder { margin: auto; }
</style>
