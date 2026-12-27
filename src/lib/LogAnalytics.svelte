<script lang="ts">
  import { fmt, pct, groupDamage, type CombatLog, type LogEvent, type GroupKey } from './combat-log';
  let { log, run, events, all, seconds }: { log: CombatLog; run: number; events: LogEvent[]; all: LogEvent[]; seconds: number } = $props();

  let by = $state<GroupKey>('hero');
  let buffKind = $state<'named' | 'other'>('named');
  let holder = $state('');
  let buffQuery = $state('');
  const groups: [GroupKey, string][] = [['hero', 'Character'], ['actor', 'Unit'], ['skill', 'Skill'], ['element', 'Element'], ['damageType', 'Damage type']];

  const rows = $derived(groupDamage(log, events.filter((e) => e.hero), by));
  const top = $derived(rows[0]?.share || 1);
  const shares = $derived(log.buffShares(run, all, buffKind === 'named'));
  const holders = $derived([...new Set(shares.map((s) => s.holder))]);
  const buffs = $derived(shares.filter((s) => (!holder || s.holder === holder) && s.name.toLowerCase().includes(buffQuery.trim().toLowerCase())));
</script>

<div class="scroll">
  <section>
    <header><h3>Damage share</h3>
      <select class="input" bind:value={by} aria-label="Group damage by">{#each groups as [k, l] (k)}<option value={k}>{l}</option>{/each}</select>
    </header>
    <table>
      <thead><tr><th>{groups.find((g) => g[0] === by)?.[1]}</th><th class="wide">Share</th><th class="n">Damage</th><th class="n">DPS</th><th class="n">Hits</th><th class="n">Average</th><th class="n">Highest</th><th class="n">Crit</th><th class="n">On broken</th></tr></thead>
      <tbody>
        {#each rows as r (r.owner + r.key)}
          <tr>
            <td>{r.key}{#if r.owner}<small> · {r.owner}</small>{/if}</td>
            <td><span class="bar"><i style="width:{(r.share / top) * 100}%"></i></span><span class="value">{pct(r.share)}</span></td>
            <td class="n">{fmt(r.damage)}</td><td class="n">{fmt(r.damage / seconds)}</td><td class="n">{fmt(r.hits)}</td><td class="n">{fmt(r.damage / r.hits)}</td>
            <td class="n">{fmt(r.max)}</td><td class="n">{pct(r.crits / r.hits)}</td><td class="n">{pct(r.broken / r.damage)}</td>
          </tr>
        {:else}<tr><td colspan="9" class="none">No damage for these filters.</td></tr>{/each}
      </tbody>
    </table>
  </section>

  <section>
    <header><h3>Buffs on hits</h3>
      <select class="input" bind:value={buffKind} aria-label="Buffs or effects"><option value="named">Buffs</option><option value="other">Effects</option></select>
      <select class="input" bind:value={holder} aria-label="Unit with the buff"><option value="">All units</option>{#each holders as h (h)}<option value={h}>{h}</option>{/each}</select>
      <input class="input" bind:value={buffQuery} placeholder="Search" aria-label="Search buffs" spellcheck="false" />
    </header>
    <table>
      <thead><tr><th>Buff</th><th>On</th><th class="wide" title="Share of that unit's damage dealt (or, for the enemy, taken) while the buff was up">Damage with it</th><th class="n">Damage</th><th class="n">Hits</th><th class="n">% of hits</th><th class="n">Uptime</th></tr></thead>
      <tbody>
        {#each buffs as b (b.holder + '|' + b.name)}
          <tr>
            <td>{b.name}</td><td>{b.holder}</td>
            <td><span class="bar"><i style="width:{b.damageShare * 100}%"></i></span><span class="value">{pct(b.damageShare)}</span></td>
            <td class="n">{fmt(b.damage)}</td><td class="n">{fmt(b.hits)}</td><td class="n">{pct(b.hitShare)}</td><td class="n">{pct(b.uptime)}</td>
          </tr>
        {:else}<tr><td colspan="7" class="none">Nothing to show.</td></tr>{/each}
      </tbody>
    </table>
  </section>
</div>

<style>
  .scroll { flex: 1; min-height: 0; overflow: auto; padding: 14px 16px; }
  section { margin-bottom: 22px; }
  header { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  h3 { margin: 0 auto 0 0; font-size: 15px; font-weight: 600; }
  .input { height: 30px; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; user-select: text; }
  th, td { padding: 5px 8px; text-align: left; border-bottom: 1px solid var(--log-line); }
  th { font-weight: 400; color: var(--muted); }
  small { color: var(--muted); font-size: 11px; }
  tbody tr:hover { background: var(--log-hover); }
  .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .wide { width: 24%; min-width: 130px; }
  .bar { display: inline-block; width: calc(100% - 52px); height: 8px; vertical-align: middle; }
  .bar i { display: block; height: 100%; min-width: 2px; border-radius: 0 4px 4px 0; background: var(--accent); }
  .value { display: inline-block; width: 50px; text-align: right; font-variant-numeric: tabular-nums; }
  .none { padding: 20px; text-align: center; color: var(--muted); }
</style>
