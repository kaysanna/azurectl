<script lang="ts">
  // Everything known about one event of the log.
  import { fmt, pct, clock, plain, type CombatLog, type LogEvent, type ActiveBuff } from './combat-log';
  let { log, event, run, shown }: { log: CombatLog; event: LogEvent; run: number; shown: Record<string, boolean> } = $props();

  const table = $derived(log.t(event.table));
  const hit = $derived(event.kind === 'hit');
  const get = (c: string) => table.get(event.row, c);
  const calc = $derived(hit ? log.steps(event.row) : null);
  const factors = $derived(hit ? log.factors(event.row) : undefined);
  const stats = $derived(hit ? log.stats(event.row) : []);
  const mine = $derived(hit ? log.activeBuffs(String(get('attacker_uuid')), event.time, run) : []);
  const theirs = $derived(hit ? log.activeBuffs(String(get('target_uuid')), event.time, run) : []);
  const raw = $derived(Object.entries(table.object(event.row)).filter(([, v]) => v !== null && v !== ''));

  const info = $derived.by(() => {
    const out: [string, string][] = [['Time', `${clock(event.time)} (${fmt(event.time, 3)}s)`], [hit ? 'Attacker' : 'Unit', event.actor]];
    if (event.hero && event.hero !== event.actor) out.push(['Character', event.hero]);
    if (event.skill) out.push([event.kind === 'buff' || event.kind === 'effect' ? 'From' : 'Skill', event.skill]);
    if (!hit) return out;
    out.push(['Target', event.target]);
    if (event.element) out.push(['Element', event.element]);
    if (event.damageType) out.push(['Damage type', event.damageType]);
    const roll = get('crit_roll');
    if (factors && event.damageType !== 'Overlimit') {
      const f = log.t('hit_factors');
      const chance = Math.max(0, Math.min(1, (f.num(factors, 'crit_threshold') - (f.num(factors, 'crit_defense') || 0)) / 10000));
      out.push(['Critical', `${event.crit ? 'Yes' : 'No'}${Number.isFinite(chance) ? ` (${pct(chance)} chance)` : ''}`]);
    } else if (!factors && roll != null) out.push(['Critical', event.crit ? 'Yes' : 'No']);
    if (get('break') != null) out.push(['Break damage', fmt(Number(get('break')))]);
    out.push(['Target broken', Number(get('during_break')) === 1 ? 'Yes' : 'No']);
    if (get('target_hp') != null) out.push(['Target HP after', `${fmt(Number(get('target_hp')))}${get('target_hp_pct') == null ? '' : ` (${fmt(Number(get('target_hp_pct')), 1)}%)`}`]);
    if (get('hp_change') != null && Math.abs(Number(get('hp_change'))) !== Math.abs(event.damage)) out.push(['HP removed', fmt(Math.abs(Number(get('hp_change'))))]);
    return out;
  });
  const duration = (s: number | null) => (s == null ? '-' : `${s.toFixed(1)}s`);
</script>

{#snippet toggle(key: string, label: string, count: number | null = null)}
  <button class="toggle" onclick={() => (shown[key] = !shown[key])} aria-expanded={!!shown[key]}>[{shown[key] ? '-' : '+'}] {label}{count == null ? '' : ` (${count})`}</button>
{/snippet}
{#snippet buffs(key: string, label: string, list: ActiveBuff[])}
  {#each [[`${key}buffs`, `${label} buffs`, list.filter((b) => b.named)], [`${key}effects`, `${label} effects`, list.filter((b) => !b.named)]] as [k, title, rows] (k)}
    {#if (rows as ActiveBuff[]).length}
      {@render toggle(k as string, title as string, (rows as ActiveBuff[]).length)}
      {#if shown[k as string]}
        <table>
          <thead><tr><th>Name</th><th>From</th><th class="n">Stacks</th><th class="n">Up for</th><th class="n">Ends in</th><th class="n">ID</th></tr></thead>
          <tbody>{#each rows as ActiveBuff[] as b}<tr><td title={b.internal}>{b.name}</td><td>{b.from}</td><td class="n">{b.stacks}</td><td class="n">{duration(b.since)}</td><td class="n">{duration(b.left)}</td><td class="n">{b.id}</td></tr>{/each}</tbody>
        </table>
      {/if}
    {/if}
  {/each}
{/snippet}
{#snippet statTable(side: 'attacker' | 'target', label: string)}
  {@const rows = stats.filter((s) => s.side === side)}
  {#if rows.length}
    {@render toggle(`${side}stats`, `${label} stats`, rows.length)}
    {#if shown[`${side}stats`]}
      <table>
        <thead><tr><th>Stat</th><th>From</th><th class="n">Amount</th><th class="n">Total</th></tr></thead>
        <tbody>
          {#each rows as s}
            <tr class="stat"><td>{s.name}</td><td class="dim">{s.base ? 'Build' : ''}</td><td class="n dim">{s.base}</td><td class="n"><strong>{s.value}</strong></td></tr>
            {#each s.sources as x}<tr><td></td><td>{x.name}{x.from && !x.name.startsWith(x.from) ? ` · ${x.from}` : ''}</td><td class="n">{x.value}</td><td></td></tr>{/each}
          {/each}
        </tbody>
      </table>
    {/if}
  {/if}
{/snippet}

<div class="detail">
  <h4>{hit ? 'Hit information' : `${event.type} details`}</h4>
  <table class="kv"><tbody>{#each info as [k, v]}<tr><th>{k}</th><td>{v}</td></tr>{/each}</tbody></table>
  {#if calc}
    {@render toggle('damage', 'Damage calculation')}
    {#if shown.damage}
      <table class="kv"><tbody>
        {#each calc.steps as s}<tr class:idle={s.idle}><th>{s.label}</th><td>{s.value}</td></tr>{/each}
        <tr><th>Final damage</th><td><strong>{fmt(event.damage)}</strong>{Math.abs(calc.product - event.damage) > Math.max(1, event.damage * 1e-4) ? ` (formula gives ${fmt(calc.product)})` : ''}</td></tr>
      </tbody></table>
    {/if}
  {/if}
  {#if hit}
    <h4>Attacker: {event.actor}</h4>
    {@render statTable('attacker', 'Attacker')}
    {@render buffs('a', 'Attacker', mine)}
    <h4>Target: {event.target}</h4>
    {@render statTable('target', 'Target')}
    {@render buffs('t', 'Target', theirs)}
  {/if}
  {@render toggle('raw', 'All fields', raw.length)}
  {#if shown.raw}<table class="kv"><tbody>{#each raw as [k, v]}<tr title={table.raw.fields?.[k]}><th>{k}</th><td>{k === 'skill' ? plain(v) : v}</td></tr>{/each}</tbody></table>{/if}
</div>

<style>
  .detail { padding: 10px 16px 14px; background: var(--log-deep); user-select: text; }
  h4 { margin: 12px 0 4px; padding-bottom: 3px; font-size: 13px; font-weight: 600; color: var(--muted); border-bottom: 1px solid var(--log-line); }
  h4:first-child { margin-top: 0; }
  .toggle { display: block; margin-top: 7px; padding: 0; border: 0; background: none; color: var(--muted); font-size: 13px; }
  .toggle:hover { color: var(--glass-page-fg); }
  table { width: 100%; margin: 4px 0 6px; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 3px 8px; text-align: left; border-bottom: 1px solid var(--log-line); overflow-wrap: anywhere; }
  th { font-weight: 400; color: var(--muted); }
  .kv th { width: 35%; }
  .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .idle, .dim { opacity: 0.5; }
</style>
