<script lang="ts">
  // Every table of the log: the same ones the Excel file has.
  import VirtualRows from './VirtualRows.svelte';
  import type { Cell, CombatLog } from './combat-log';
  let { log }: { log: CombatLog } = $props();

  let picked = $state('');
  let query = $state('');
  let sort = $state<{ column: number; down: boolean } | null>(null);
  let copied = $state(false);
  const list = $derived([...log.tables.values()].filter((t) => t.rows.length));
  const table = $derived(log.tables.get(picked) ?? log.tables.get('damage') ?? list[0]);
  const rows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    let out = q ? table.rows.filter((r) => r.some((v) => v != null && String(v).toLowerCase().includes(q))) : table.rows;
    if (sort) {
      const { column, down } = sort;
      const compare = (a: Cell, b: Cell) => {
        const x = Number(a), y = Number(b);
        return Number.isNaN(x) || Number.isNaN(y) ? String(a).localeCompare(String(b)) : x - y;
      };
      const blank = (v: Cell | undefined) => v == null || v === '';
      out = [...out].sort((a, b) => (blank(a[column]) || blank(b[column]) ? Number(blank(a[column])) - Number(blank(b[column])) : compare(a[column], b[column]) * (down ? -1 : 1)));
    }
    return out;
  });
  const widths = $derived(table.raw.columns.map((c, i) => {
    let n = c.length + 2;
    for (const r of table.rows.slice(0, 200)) n = Math.max(n, String(r[i] ?? '').length);
    return Math.min(n, 44) * 7 + 18;
  }));
  const grid = $derived(`grid-template-columns:${widths.map((w) => `${w}px`).join(' ')}`);
  const width = $derived(`${widths.reduce((a, b) => a + b, 0)}px`);

  function choose(name: string) { picked = name; sort = null; query = ''; }
  const order = (i: number) => (sort = sort?.column === i ? (sort.down ? { column: i, down: false } : null) : { column: i, down: true });
  async function copy() {
    const line = (r: Cell[]) => r.map((v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t');
    await navigator.clipboard.writeText([table.raw.columns.join('\t'), ...rows.map(line)].join('\n'));
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<div class="bar">
  <select class="input" value={table.name} onchange={(e) => choose(e.currentTarget.value)} aria-label="Table" title={table.raw.about}>
    {#each list as t (t.name)}<option value={t.name}>{t.name.replace(/_/g, ' ')} ({t.rows.length.toLocaleString('en-US')})</option>{/each}
  </select>
  <input class="input grow" bind:value={query} placeholder="Search this table" aria-label="Search this table" spellcheck="false" />
  <span class="count">{rows.length.toLocaleString('en-US')} rows</span>
  <button class="btn" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button>
</div>
<VirtualRows count={rows.length} height={25} {width} resetKey={`${table.name}|${query}|${sort?.column}|${sort?.down}`}>
  {#snippet header()}
    <div class="cells head" style={grid}>
      {#each table.raw.columns as c, i (c)}<button onclick={() => order(i)} title={table.raw.fields?.[c]}>{c}{sort?.column === i ? (sort.down ? ' ▾' : ' ▴') : ''}</button>{/each}
    </div>
  {/snippet}
  {#snippet row(i)}
    <div class="cells" style={grid}>{#each table.raw.columns as c, j (c)}<span title={String(rows[i]?.[j] ?? '')}>{rows[i]?.[j] ?? ''}</span>{/each}</div>
  {/snippet}
</VirtualRows>

<style>
  .bar { display: flex; align-items: center; gap: 8px; padding: 10px 12px; }
  .bar .input, .bar .btn { height: 32px; font-size: 13px; }
  .grow { flex: 1; }
  .count { font-size: 12px; color: var(--muted); white-space: nowrap; }
  .cells { display: grid; height: 100%; font-size: 12px; align-items: center; border-bottom: 1px solid var(--log-line); user-select: text; }
  .cells:hover { background: var(--log-hover); }
  .cells span, .cells button { padding: 0 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-variant-numeric: tabular-nums; }
  .head { height: 28px; background: var(--log-head); }
  .head button { border: 0; background: none; color: var(--muted); }
  .head button:hover { color: var(--glass-page-fg); }
</style>
