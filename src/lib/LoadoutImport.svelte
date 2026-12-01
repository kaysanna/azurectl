<script lang="ts">
  import { api } from './api';
  import { glass } from './glass';
  import { catalogName, heroName, natures, innatesFor } from './catalog';
  import { parseLoadout, loadoutCommand, type Loadout } from './loadout';
  import Icon from './Icon.svelte';
  let { root, uid, onclose, onbusy, onapplied }: {
    root:string; uid:number; onclose:()=>void; onbusy:(value:boolean)=>void;
    onapplied:(ok:boolean, output:string, via:string)=>void;
  } = $props();
  let doc = $state<Loadout | null>(null);
  let filename = $state('');
  let output = $state('Choose an optimizer JSON export to preview the complete loadout.');
  let busy = $state(false);
  let validated = $state('');
  let applied = $state(false);
  let failed = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  const target = $derived(`${root}|${uid}`);
  const canApply = $derived(!!doc && validated === target && !busy && !applied);
  async function choose(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file || busy) return;
    doc = null; validated = ''; applied = false; failed = false; filename = file.name;
    busy = true; onbusy(true);
    const selected = target;
    try {
      if (file.size > 65536) throw new Error('Choose a JSON file smaller than 64 KB.');
      const parsed = parseLoadout(await file.text());
      doc = parsed;
      output = 'Validating official configurations and progression limits…';
      const r = await api.run(root, uid, loadoutCommand(parsed, 'preview'));
      if (!r.ok) {
        const error = r.error || r.output;
        throw new Error(/UnknownCommand|InvalidCtlArguments/.test(error) ? 'This server does not support loadout imports yet. Update and rebuild Azurepro, then preview again.' : error || 'Server preview failed.');
      }
      output = r.output; validated = selected;
    } catch (e) { failed = true; output = (e as Error).message; }
    finally { busy = false; onbusy(false); }
  }
  async function apply() {
    if (!canApply || !doc) return;
    busy = true; onbusy(true); validated = ''; failed = false;
    // A single CTL transaction, never a loop of separately saved commands.
    try {
      const r = await api.run(root, uid, loadoutCommand(doc, 'apply'));
      output = r.ok ? r.output : (r.error || r.output);
      failed = !r.ok; applied = r.ok;
      onapplied(r.ok, output, r.via);
    } catch (e) {
      failed = true; output = (e as Error).message;
      onapplied(false, output, 'unknown');
    } finally { busy = false; onbusy(false); }
  }
</script>

<div class="liquid-glass-scrim">
  <div class="modal text-modal liquid-glass liquid-glass--modal" use:glass={{blurRadius:9}} role="dialog" aria-modal="true" aria-label="Import loadout">
    <header class="import-header">
      <h2>Import loadout</h2>
      <button class="icon-btn" disabled={busy} onclick={onclose} aria-label="Close"><Icon name="x" /></button>
    </header>
    <div class="import-body" class:has-loadout={!!doc}>
      <p class="sub">Apply an azur-loadout/1 optimizer export to UID {uid}.</p>
      <span class="eyebrow">Optimizer JSON</span>
      <input bind:this={fileInput} hidden type="file" accept=".json,application/json" disabled={busy} onchange={choose} />
      <button class="btn file-picker" disabled={busy} onclick={() => { if (fileInput) { fileInput.value = ''; fileInput.click(); } }} title={filename || 'Choose an optimizer JSON export'}>
        <Icon name="folder" /> {filename ? 'Change JSON file' : 'Choose JSON file'}
      </button>
      {#if doc}
        <p>{filename} · {doc.heroes.length} characters</p>
        {#each doc.heroes as h (h.hero.id)}
          <section class="loadout-row">
            <h3>{heroName(String(h.hero.id), String(h.hero.id))}</h3>
            <p class="sub">Level {h.hero.level} · Ascension {h.hero.talent} · Tuning {h.hero.blessing}</p>
            <p>{catalogName('soul_names', String(h.anima.id), `Anima ${h.anima.id}`)} · Lv {h.anima.level} · Ascension {h.anima.rank} · R{h.anima.stars}</p>
            <p>{catalogName('pet_names', String(h.kibo.id), `Kibo ${h.kibo.id}`)} · Lv {h.kibo.level} · Bond {h.kibo.bond} · {h.kibo.genes.length} Natures</p>
            <details>
              <summary>Equipment and Natures</summary>
              {#each h.gear as gear (gear.slot)}
                <p class="sub">Slot {gear.slot}: {catalogName('gear_names', String(gear.id), `Equipment ${gear.id}`)} · Lv {gear.level} · Grade {gear.grade} · Quality {gear.quality}</p>
              {/each}
              <p class="sub">Innate: {innatesFor(h.kibo.id).find(n => n.id === h.kibo.innate)?.name ?? h.kibo.innate}</p>
              {#each h.kibo.genes as gene, slot (slot)}<p class="sub">Nature {slot+1}: {natures.find(n => n.id === gene)?.name ?? gene}</p>{/each}
            </details>
          </section>
        {/each}
      {/if}
      <p class="sub">Includes all five equipment slots and each character’s Kibo binding. Potential is S in all six stats; Star Soul uses the highest authored node allowed by the imported level. Party order stays unchanged.</p>
      <p class="sub">Matching assigned or unused items are reused. Other characters’ equipment and Kibos are kept. Overall Kibo grades are preserved; new Kibos use their normal starting grade. Unspecified skills are kept within the imported progression limits.</p>
      <pre class="import-status" class:error={failed}>{output}</pre>
    </div>
    <footer class="import-footer">
      <button class="btn" disabled={busy} onclick={onclose}>Close</button>
      <button class="btn primary" disabled={!canApply} onclick={apply}>{busy ? 'Working…' : applied ? 'Applied' : 'Apply loadout'}</button>
    </footer>
  </div>
</div>

<style>
  .import-header { justify-content:center; position:relative; padding-inline:36px; }
  .import-header .icon-btn { position:absolute; right:0; top:50%; transform:translateY(-50%); }
  .import-body { overflow:auto; min-height:0; flex:1; display:flex; flex-direction:column; justify-content:center; gap:12px; text-align:center; }
  .import-body.has-loadout { justify-content:flex-start; }
  .file-picker { align-self:center; flex:none; min-height:40px; padding-inline:20px; }
  .import-body > .sub { max-width:680px; margin-inline:auto; }
  .loadout-row { padding-block:10px; }
  h3, p { margin:0; }
  .loadout-row p { margin-top:5px; }
  summary { cursor:pointer; color:var(--muted); margin-top:8px; }
  .sub { color:var(--muted); font-size:13px; }
  pre.import-status { flex:none; white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; text-align:center; }
  pre.error { color:var(--danger); }
  .import-footer { display:flex; justify-content:center; gap:10px; padding-top:16px; }
</style>
