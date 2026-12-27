<script lang="ts">
  import Thumb from './Thumb.svelte';
  import { fmt, type CombatLog } from './combat-log';
  let { log, run }: { log: CombatLog; run: number } = $props();

  const list = (name: string, hero: string) => {
    const t = log.t(name);
    return t.by('hero_id', hero).filter((r) => t.num(r, 'run') === run).map((r) => t.object(r) as Record<string, any>);
  };
  const names = (s: unknown) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const APTITUDES: Record<number, string> = { 1: 'ATK', 3: 'DEF', 5: 'HP', 7: 'Crit', 229: 'Mastery', 230: 'Break' };
  function potentials(s: unknown): string {
    try { return JSON.parse(String(s)).map((p: any) => `${APTITUDES[p.attribute_id] ?? p.attribute_id} ${p.level}`).join(' · '); } catch { return ''; }
  }
  function entries(s: unknown): string {
    try { return JSON.parse(String(s)).map((e: any) => `Lv ${e.level}`).join(' · '); } catch { return ''; }
  }
  const party = $derived.by(() => {
    const t = log.t('party_builds');
    return t.rows.filter((r) => t.num(r, 'run') === run).map((r) => {
      const p = t.object(r) as Record<string, any>, id = String(p.hero_id);
      return { p, id, gear: list('gear_builds', id), kibo: list('pet_builds', id)[0], anima: list('anima_builds', id)[0], skills: list('build_skills', id).filter((s) => s.actor_kind === 'hero') };
    });
  });
</script>

<div class="scroll">
  {#each party as h (h.id)}
    <section>
      <header><Thumb image={`hero/${h.id}`} name={h.p.hero} size={44} /><div><h3>{h.p.hero}</h3><p>Lv {h.p.level} · Ascension {h.p.rank} · Tuning {h.p.grade}</p></div></header>
      {#if h.anima}<div class="line"><b>Anima</b><span>{h.anima.anima_name || log.names.soul(String(h.anima.anima_id)) || h.anima.anima_id} · Lv {h.anima.level} · R{h.anima.stars}</span></div>{/if}
      {#if h.kibo}
        <div class="line"><b>Kibo</b><span>{log.names.pet(String(h.kibo.pet_id)) || h.kibo.pet_id} · Lv {h.kibo.level} · Star Soul {h.kibo.star_soul}</span></div>
        {#if h.kibo.innate_names}<div class="line"><b>Innate</b><span>{names(h.kibo.innate_names).join(', ')}</span></div>{/if}
        {#if h.kibo.nature_names}<div class="line"><b>Natures</b><span>{names(h.kibo.nature_names).join(', ')}</span></div>{/if}
        {#if potentials(h.kibo.potentials)}<div class="line"><b>Aptitudes</b><span>{potentials(h.kibo.potentials)}</span></div>{/if}
      {/if}
      {#each h.gear as g (g.slot)}
        <div class="line"><b>Gear {g.slot}</b><span>{g.gear_name || log.names.gear(String(g.gear_id)) || g.gear_id} · +{g.level} · {g.grade}★{g.set_name ? ` · ${g.set_name}` : ''}{#if g.active_entries_text}<small>{g.active_entries_text}</small>{:else if entries(g.active_entries)}<small>Entries {entries(g.active_entries)}</small>{/if}</span></div>
      {/each}
    </section>
  {:else}<p class="none">This log has no team data.</p>{/each}
</div>

<style>
  .scroll { flex: 1; min-height: 0; overflow: auto; padding: 14px 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 14px; align-content: start; user-select: text; }
  section { padding: 14px; background: var(--log-deep); border: 1px solid var(--log-line); border-radius: 10px; }
  header { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
  h3 { margin: 0; font-size: 16px; font-weight: 600; }
  p { margin: 0; font-size: 12px; color: var(--muted); }
  .line { display: grid; grid-template-columns: 74px 1fr; gap: 8px; padding: 5px 0; font-size: 12.5px; border-top: 1px solid var(--log-line); }
  .line b { font-weight: 400; color: var(--muted); }
  small { display: block; color: var(--muted); }
  .none { padding: 40px; text-align: center; }
</style>
