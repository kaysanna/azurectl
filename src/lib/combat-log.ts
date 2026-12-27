// Reads the logger's combat-log.json (promilia-combat-log/1) for the log viewer.
// No imports, so the tests can load it on its own.

export type Cell = string | number | null;
type Row = Cell[];
export interface RawTable { columns: string[]; rows: Row[]; about?: string; fields?: Record<string, string> }
export interface RawLog { format?: string; tables: Record<string, RawTable>; score?: number | null; score_details?: any; battle?: any; generated?: string }

export const EVENT_KINDS = [
  ['hit', 'Hits'], ['cast', 'Skill casts'], ['buff', 'Buffs'], ['effect', 'Effects'], ['swap', 'Swaps'], ['break', 'Breaks'],
  ['energy', 'Energy'], ['hp', 'Team HP'], ['defense', 'Dodge / defense'],
] as const;
export type EventKind = (typeof EVENT_KINDS)[number][0];

export interface LogEvent {
  kind: EventKind; time: number; type: string;
  /** Hero the event belongs to ('' for the enemy). */
  hero: string; actor: string; target: string; skill: string; text: string;
  damage: number; crit: boolean; element: string; damageType: string;
  table: string; row: Row; search: string;
}

export const ELEMENTS = ['None', 'Fire', 'Wind', 'Earth', 'Wood', 'Ice', 'Aqua', 'Thunder', 'Lumiere', 'Dark'];
const DAMAGE_TYPES: Record<number, string> = { 1: 'Physical', 2: 'Magic', 3: 'True', 10: 'Overlimit' };
const PROPERTIES: Record<number, string> = { 1: 'ATK', 3: 'DEF', 4: 'Magic DEF', 5: 'Max HP', 7: 'Crit chance', 21: 'Damage dealt bonus', 22: 'Damage reduction', 230: 'Break ability' };
for (let i = 1; i < ELEMENTS.length; i++) PROPERTIES[51 + i] = `${ELEMENTS[i]} damage bonus`;
/** Stats that are plain numbers; every other one is a percentage. */
const FLAT = new Set([1, 2, 3, 4, 5, 6, 107, 201, 229, 230]);

export const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits });
export const pct = (n: number, digits = 1) => `${fmt(n * 100, digits)}%`;
export const clock = (t: number) => {
  const tenths = Math.round(Math.abs(t) * 100);
  return `${t < 0 ? '-' : ''}${Math.floor(tenths / 6000)}:${((tenths % 6000) / 100).toFixed(2).padStart(5, '0')}`;
};
/** "Luruka Ultimate (10800213)" → "Luruka Ultimate". */
export const plain = (s: Cell | undefined) => String(s ?? '').replace(/\s*\(\d+(?:, internal name)?\)$/, '').replace(/_/g, ' ');
/** Drops the unit in front when the skill already names it: "Luruka Luruka Exit Skill". */
const sourceText = (v: Cell) => plain(v).replace(/^(?:pet|summon|enemy):\d+ ?/, '').replace(/^(.+?) (?=\1\b)/, '').replace(/ ?\?$/, '');
const num = (v: Cell | undefined) => (v == null || v === '' ? NaN : Number(v));

export class Table {
  readonly at: Record<string, number> = {};
  private indexes = new Map<string, Map<string, Row[]>>();
  constructor(readonly name: string, readonly raw: RawTable) {
    raw.columns.forEach((c, i) => (this.at[c] = i));
  }
  get rows() { return this.raw.rows; }
  get(row: Row, column: string): Cell { return row[this.at[column]] ?? null; }
  num(row: Row, column: string) { return num(this.get(row, column)); }
  str(row: Row, column: string) { return String(this.get(row, column) ?? ''); }
  /** Rows whose column holds `value`; the index is built on first use. */
  by(column: string, value: Cell): Row[] {
    let index = this.indexes.get(column);
    if (!index) {
      index = new Map();
      const i = this.at[column];
      if (i !== undefined) for (const row of this.rows) {
        const key = String(row[i] ?? '');
        const list = index.get(key);
        if (list) list.push(row); else index.set(key, [row]);
      }
      this.indexes.set(column, index);
    }
    return index.get(String(value ?? '')) ?? [];
  }
  object(row: Row) { return Object.fromEntries(this.raw.columns.map((c, i) => [c, row[i] ?? null])); }
}

export interface ActiveBuff { name: string; internal: string; from: string; stacks: number; since: number; left: number | null; id: string; named: boolean }
export interface StatLine { side: 'attacker' | 'target'; id: number; name: string; base: string; value: string; sources: { name: string; from: string; value: string }[] }
export interface Step { label: string; value: string; idle: boolean }
export interface BuffShare { holder: string; name: string; uptime: number; hits: number; hitShare: number; damage: number; damageShare: number }
export interface Names { pet: (id: string) => string; soul: (id: string) => string; gear: (id: string) => string }

export function parseLog(text: string): RawLog {
  let doc: RawLog;
  try { doc = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('This file is not a readable JSON file.'); }
  if (!doc?.tables?.hits?.columns) throw new Error('This is not a combat log. Choose a combat-log.json from the Combat Logs folder.');
  return doc;
}

export class CombatLog {
  readonly tables = new Map<string, Table>();
  readonly runs: number[];
  private empty = new Table('', { columns: [], rows: [] });
  private actors = new Map<string, { label: string; hero: string; kind: string }>();
  private heroes = new Map<string, string>();
  private enemies = new Map<string, string>();
  private byRaw = new Map<string, { label: string; hero: string; kind: string }>();

  constructor(readonly doc: RawLog, readonly names: Names) {
    for (const [name, raw] of Object.entries(doc.tables)) if (raw?.columns && raw.rows) this.tables.set(name, new Table(name, raw));
    const runs = this.t('runs');
    this.runs = runs.rows.map((r) => runs.num(r, 'run')).filter(Number.isFinite);
    if (!this.runs.length) this.runs = [1];
    this.nameActors();
  }

  /** The battle to show first: the one with the most hits. */
  mainRun() {
    const counts = new Map(this.runs.map((r) => [r, 0]));
    const t = this.t('hits');
    for (const r of t.rows) if (t.num(r, 'damage')) { const run = t.num(r, 'run'); counts.set(run, (counts.get(run) ?? 0) + 1); }
    return this.runs.reduce((best, r) => (counts.get(r)! > counts.get(best)! ? r : best), this.runs[0]);
  }
  runLabel(run: number) {
    const t = this.t('runs'), row = t.by('run', run)[0] ?? [];
    const party = t.str(row, 'party').split('; ').filter(Boolean).join(', '), damage = t.num(row, 'hero_damage');
    return [`Battle ${run}`, party, damage ? `${fmt(damage)} dmg` : ''].filter(Boolean).join(' · ');
  }

  t(name: string) { return this.tables.get(name) ?? this.empty; }

  private nameActors() {
    const party = this.t('party_builds');
    for (const r of party.rows) this.heroes.set(party.str(r, 'hero_id'), party.str(r, 'hero'));
    const casts = this.t('casts');
    for (const r of casts.rows) {
      const unit = casts.str(r, 'unit');
      if (!unit.startsWith('enemy:') || this.enemies.has(unit)) continue;
      const m = /^(.+) skill$/.exec(plain(casts.get(r, 'skill')));
      if (m) this.enemies.set(unit, m[1]);
    }
    const actors = this.t('actors');
    for (const r of actors.rows) if (actors.str(r, 'kind') === 'hero') this.heroes.set(actors.str(r, 'config_id'), actors.str(r, 'actor'));
    for (const r of actors.rows) {
      const kind = actors.str(r, 'kind');
      const hero = this.heroes.get(actors.str(r, 'owner_hero_id')) ?? '';
      const unit = { kind, hero: kind === 'enemy' ? '' : hero, label: this.label(actors.str(r, 'actor'), hero) };
      this.actors.set(actors.str(r, 'actor_uuid'), unit);
      this.byRaw.set(actors.str(r, 'actor'), unit);
    }
  }

  /** The logger's unit name ("pet:500056") as a player would say it. */
  private label(raw: string, hero = '') {
    const [kind, id] = raw.split(':');
    if (id === undefined) return raw.replace(/ summon \(skill \d+\)$/, "'s summon");
    if (kind === 'pet') return this.names.pet(id) || `Kibo ${id}`;
    if (kind === 'enemy') return this.enemies.get(raw) ?? `Enemy ${id}`;
    if (kind === 'summon') return hero ? `${hero}'s summon` : `Summon ${id}`;
    return raw;
  }
  unit(uuid: string, raw: string) {
    const known = this.actors.get(uuid) ?? this.byRaw.get(raw);
    if (known) return known;
    const isHero = !!raw && !raw.includes(':');
    return { label: this.label(raw), hero: isHero ? raw : '', kind: isHero ? 'hero' : raw.split(':')[0] };
  }

  private runRows(name: string, run: number) {
    const t = this.t(name);
    return t.at.run === undefined ? t.rows : t.rows.filter((r) => t.num(r, 'run') === run);
  }

  factors(hit: Row): Row | undefined {
    const id = this.t('hits').get(hit, 'client_calc_id');
    return id == null || id === '' ? undefined : this.t('hit_factors').by('calc_id', id)[0];
  }

  /** Turns a hit into its average over crits (or, for Overlimit, over Mastery procs). */
  private luckFactor(hit: Row): number | null {
    const row = this.factors(hit);
    if (!row) return null;
    const t = this.t('hit_factors'), chance = (v: number) => Math.min(1, Math.max(0, v / 10000));
    const yes = (c: string) => /^(1|true)$/.test(t.str(row, c));
    if (t.num(row, 'damage_type') === 10) {
      const proc = t.num(row, 'mastery_proc_threshold');
      return Number.isFinite(proc) ? (yes('mastery_proc') ? 0.5 : 1) * (1 + chance(proc)) : null;
    }
    const multiplier = t.num(row, 'crit_damage') - t.num(row, 'crit_damage_defense');
    const threshold = t.num(row, 'crit_threshold') - t.num(row, 'crit_defense');
    if (!(multiplier >= 1) || !Number.isFinite(threshold)) return null;
    const crit = t.at.is_crit === undefined ? this.t('hits').num(hit, 'crit') === 1 : yes('is_crit');
    return (crit ? 1 / multiplier : 1) * (1 + chance(threshold) * (multiplier - 1));
  }

  /** Arena score with crits at their average, by the logger's rule. Null when the log cannot give one. */
  normalizedScore(run: number, useStored = true): number | null {
    const details = this.doc.score_details;
    const stored = Number(details?.normalized?.value);
    if (useStored && stored > 0 && (details.run ?? run) === run) return stored;
    const hits = this.t('hits'), seen = new Set<string>();
    const deadline = (details?.run ?? run) === run ? Number(details?.deadline_ms) : NaN;
    let total = 0, known = 0;
    for (const r of this.runRows('hits', run)) {
      const damage = hits.num(r, 'damage'), id = hits.str(r, 'dmg_inc');
      if (!(damage > 0) || hits.str(r, 'target') !== 'enemy:400069' || (deadline > 0 && !(hits.num(r, 'time_ms') < deadline))) continue;
      if (id && (hits.num(r, 'counted') === 0 || seen.has(id))) continue;
      if (id) seen.add(id);
      const factor = this.luckFactor(r);
      if (factor != null) known++;
      total += damage * (factor ?? 1);
    }
    return known ? Math.floor(Math.round(total) / 5000) : null;
  }

  /** The skill's own multiplier, when base damage is ATK × multiplier. */
  multiplier(hit: Row): number | null {
    const f = this.factors(hit);
    if (!f) return null;
    const id = this.t('hits').get(hit, 'client_calc_id');
    const params = this.t('formula_state_reads'), stats = this.t('stat_reads');
    const p = params.by('calc_id', id).find((r) => params.str(r, 'source') === 'formula_param' && params.num(r, 'param_index') === 0);
    const atk = stats.by('calc_id', id).find((r) => stats.num(r, 'property_id') === 1);
    if (!p || !atk) return null;
    const m = params.num(p, 'value') / 10000, base = this.t('hit_factors').num(f, 'base_damage');
    return base > 0 && Math.abs(stats.num(atk, 'value') * m - base) / base < 0.001 ? m : null;
  }

  events(run: number): LogEvent[] {
    const out: LogEvent[] = [];
    const add = (table: Table, row: Row, e: Partial<LogEvent> & Pick<LogEvent, 'kind' | 'time' | 'type' | 'actor' | 'text'>) => {
      if (!Number.isFinite(e.time)) return;
      const ev = { hero: '', target: '', skill: '', damage: 0, crit: false, element: '', damageType: '', search: '', ...e, table: table.name, row };
      ev.search = `${ev.type} ${ev.actor} ${ev.hero} ${ev.text} ${ev.damage || ''} ${ev.damage ? fmt(ev.damage) : ''} ${ev.element} ${ev.damageType}`.toLowerCase();
      out.push(ev);
    };
    const hits = this.t('hits'), factors = this.t('hit_factors');
    for (const r of this.runRows('hits', run)) {
      const damage = hits.num(r, 'damage') || 0;
      const calc = hits.get(r, 'client_calc_id');
      if (!damage && (calc == null || calc === '')) continue;
      const a = this.unit(hits.str(r, 'attacker_uuid'), hits.str(r, 'attacker'));
      const f = this.factors(r);
      const element = f ? ELEMENTS[factors.num(f, 'element_type')] ?? '' : '';
      const type = f ? factors.num(f, 'damage_type') : NaN;
      const skill = plain(hits.get(r, 'skill'));
      const heal = damage < 0;
      add(hits, r, {
        kind: 'hit', type: heal ? 'Heal' : 'Hit', time: hits.num(r, 'time_s'), actor: a.label, hero: a.hero, skill, damage,
        target: this.unit(hits.str(r, 'target_uuid'), hits.str(r, 'target')).label, crit: hits.num(r, 'crit') === 1,
        element: element === 'None' ? '' : element, damageType: f ? DAMAGE_TYPES[type] ?? `Type ${type}` : '', text: this.shortSkill(skill, a.label),
      });
    }
    const casts = this.t('casts');
    for (const r of this.runRows('casts', run)) {
      const a = this.unit(casts.str(r, 'unit_uuid'), casts.str(r, 'unit'));
      const skill = plain(casts.get(r, 'skill'));
      add(casts, r, { kind: 'cast', type: 'Skill cast', time: casts.num(r, 'time_s'), actor: a.label, hero: a.hero, skill, text: this.shortSkill(skill, a.label) });
    }
    const fx = this.t('effect_instances');
    for (const r of this.runRows('effect_instances', run)) {
      const b = this.buffName(r);
      let holder = this.unit(fx.str(r, 'target_uuid'), fx.str(r, 'target'));
      // Bullets and areas are not in the actor table; name them after the unit that made them.
      if (!holder.label || /^t\d+$/.test(holder.kind)) {
        const maker = this.actors.get(fx.str(r, 'source_uuid')) ?? this.actors.get(fx.str(r, 'caster_uuid'));
        holder = { ...holder, hero: maker?.hero ?? '', label: maker ? `${maker.label}'s skill object` : 'Skill object' };
      }
      const kind: EventKind = b.named ? 'buff' : 'effect', word = b.named ? 'Buff' : 'Effect';
      const stacks = fx.num(r, 'max_stacks') > 1 ? ` x${fx.num(r, 'max_stacks')}` : '';
      const base = { kind, actor: holder.label, hero: holder.hero, skill: b.from, text: `${b.name}${stacks}` };
      if (fx.num(r, 'carried_in') !== 1) add(fx, r, { ...base, type: `${word} add`, time: fx.num(r, 'start_s') });
      if (fx.str(r, 'end_reason') !== 'run_boundary') add(fx, r, { ...base, type: `${word} remove`, time: fx.num(r, 'end_s') });
    }
    const swaps = this.t('swaps');
    for (const r of this.runRows('swaps', run)) {
      const to = swaps.str(r, 'to');
      add(swaps, r, { kind: 'swap', type: 'Swap', time: swaps.num(r, 'time_s'), actor: to, hero: to, text: 'takes the field' });
    }
    const windows = this.t('break_windows');
    for (const r of this.runRows('break_windows', run)) {
      const target = this.unit(windows.str(r, 'target_uuid'), windows.str(r, 'target')).label;
      const by = this.label(windows.str(r, 'source'));
      const base = { kind: 'break' as const, actor: target, target };
      add(windows, r, { ...base, type: 'Break', time: windows.num(r, 'start_s'), text: `broken${by ? ` by ${by}` : ''}, ${fmt(windows.num(r, 'length_s'), 1)}s, ${fmt(windows.num(r, 'damage') || 0)} damage` });
      add(windows, r, { ...base, type: 'Break end', time: windows.num(r, 'end_s'), text: 'recovers' });
    }
    const energy = this.t('energy_events');
    for (const r of this.runRows('energy_events', run)) {
      const a = this.unit('', energy.str(r, 'member'));
      const change = energy.num(r, 'change');
      const balance = energy.get(r, 'balance_after');
      const source = sourceText(energy.get(r, 'source'));
      add(energy, r, { kind: 'energy', type: 'Energy', time: energy.num(r, 'time_s'), actor: a.label, hero: a.hero, text: `${change > 0 ? '+' : ''}${fmt(change, 3)}${balance == null ? '' : ` → ${fmt(Number(balance), 2)}`}${source ? ` · ${source}` : ''}` });
    }
    const hp = this.t('hp_events');
    for (const r of this.runRows('hp_events', run)) {
      const a = this.unit('', hp.str(r, 'member'));
      const change = hp.num(r, 'change');
      const source = sourceText(hp.get(r, 'source'));
      add(hp, r, { kind: 'hp', type: change < 0 ? 'HP lost' : 'HP gained', time: hp.num(r, 'time_s'), actor: a.label, hero: a.hero, text: `${change > 0 ? '+' : ''}${fmt(change)}${hp.get(r, 'hp_after') == null ? '' : ` → ${fmt(hp.num(r, 'hp_after'))} (${fmt(hp.num(r, 'hp_pct_after'), 1)}%)`}${source ? ` · ${source}` : ''}` });
    }
    const guard = this.t('defense_events').rows.length ? 'defense_events' : 'dodges';
    const d = this.t(guard);
    for (const r of this.runRows(guard, run)) {
      const a = this.unit('', d.str(r, 'unit'));
      const what = (d.str(r, 'outcome') || `${d.str(r, 'kind')} dodge`).replace(/_/g, ' ');
      const from = plain(d.get(r, 'enemy_skill')) || this.label(d.str(r, 'other'));
      add(d, r, { kind: 'defense', type: 'Defense', time: d.num(r, 'time_s'), actor: a.label, hero: a.hero, text: `${what}${from ? ` · ${from}` : ''}` });
    }
    return out.map((e, i) => [e, i] as const).sort((a, b) => a[0].time - b[0].time || a[1] - b[1]).map(([e]) => e);
  }

  private shortSkill(skill: string, actor: string) {
    return actor && skill.startsWith(`${actor} `) ? skill.slice(actor.length + 1) : skill || 'Unknown skill';
  }

  /** Named buffs carry the game's own text; the rest are called after the skill that made them. */
  private buffName(r: Row) {
    const fx = this.t('effect_instances');
    const shown = fx.str(r, 'display_name'), from = plain(fx.get(r, 'root_skill'));
    return { name: shown || from || `Effect ${fx.str(r, 'config_id')}`, named: !!shown, from, internal: fx.str(r, 'name') };
  }

  activeBuffs(uuid: string, time: number, run: number): ActiveBuff[] {
    const fx = this.t('effect_instances'), spans = this.t('effect_stack_spans');
    const out: ActiveBuff[] = [];
    for (const r of fx.by('target_uuid', uuid)) {
      const start = fx.num(r, 'start_s'), end = fx.num(r, 'end_s');
      if (fx.num(r, 'run') !== run || start > time || end <= time) continue;
      let stacks = 0;
      for (const s of spans.by('element_uid', fx.get(r, 'element_uid'))) {
        if (spans.num(s, 'run') === run && spans.str(s, 'target_uuid') === uuid && spans.num(s, 'start_s') <= time) stacks = spans.num(s, 'stacks');
      }
      const { name, internal, from, named } = this.buffName(r);
      const ends = Number.isFinite(end) && fx.str(r, 'end_reason') !== 'run_boundary';
      out.push({ name, internal, from, named, stacks: stacks || 1, since: time - start, left: ends ? end - time : null, id: fx.str(r, 'config_id') });
    }
    return out.sort((a, b) => Number(b.named) - Number(a.named) || a.name.localeCompare(b.name));
  }

  /** Every stat the hit read, with what raised or lowered it. */
  stats(hit: Row): StatLine[] {
    const calc = this.t('hits').get(hit, 'client_calc_id');
    if (calc == null || calc === '') return [];
    const attacker = this.t('hits').str(hit, 'client_attacker_uuid') || this.t('hits').str(hit, 'attacker_uuid');
    const reads = this.t('property_reads'), named = this.t('stat_reads');
    const label = new Map(named.by('calc_id', calc).map((r) => [named.num(r, 'property_id'), named.str(r, 'property')]));
    const sources = ['attacker_stat_sources', 'target_stat_sources', 'other_stat_sources', 'force_stat_sources'].map((n) => this.t(n));
    const lines = new Map<string, StatLine>();
    const show = (id: number, v: number) => (FLAT.has(id) ? fmt(v, 1) : pct(v, 2));
    const nameOf = (id: number) => PROPERTIES[id] ?? label.get(id) ?? `Property ${id}`;
    for (const r of reads.by('calc_id', calc)) {
      const id = reads.num(r, 'property_id'), observed = reads.num(r, 'observed');
      const base = reads.num(r, 'base_value') || 0;
      const parts = (base + (reads.num(r, 'base_dynamic') || 0) + (reads.num(r, 'extra_dynamic') || 0)) * (1 + (reads.num(r, 'percent_dynamic') || 0));
      // The client stores most stats ×10000; the read itself says which scale it used.
      const scaled = Math.abs(parts) > Math.abs(observed) * 100 || (!FLAT.has(id) && Math.abs(observed) > 20);
      const unscale = (v: number) => (scaled ? v / 10000 : v);
      const role = reads.str(r, 'unit_role') || (reads.str(r, 'unit_uuid') === attacker ? 'attacker' : 'target');
      const side = role === 'target' ? 'target' : 'attacker';
      const from: StatLine['sources'] = [];
      for (const t of sources) for (const s of t.by('read_id', reads.get(r, 'read_id'))) {
        if (t.str(s, 'calc_id') !== String(calc) || t.str(s, 'state') === 'rounding_residue' || t.num(s, 'selected') === 0) continue;
        const net = t.num(s, 'net_input');
        if (!net) continue;
        const percent = t.num(s, 'group_id') === 2;
        const value = percent ? pct(net, 2) : FLAT.has(id) ? fmt(unscale(net), 1) : pct(net / 10000, 2);
        const caster = t.str(s, 'caster_uuid');
        from.push({ name: plain(t.get(s, 'skill')) || `Effect ${t.str(s, 'element_config_id')}`, from: this.actors.get(caster)?.label ?? '', value: net > 0 ? `+${value}` : value });
      }
      const value = !FLAT.has(id) && Math.abs(observed) > 20 ? observed / 10000 : observed;
      // Constants nobody changed and the client does not name.
      if (!from.length && (!value || (!PROPERTIES[id] && /^$|^Property/.test(label.get(id) ?? '')))) continue;
      const key = `${side}|${id}`;
      const old = lines.get(key);
      if (old && old.sources.length >= from.length) continue;
      lines.set(key, { side, id, name: nameOf(id), base: show(id, unscale(base)), value: show(id, value), sources: from });
    }
    // Logs from before the source capture only have the plain reads.
    if (!lines.size) for (const r of named.by('calc_id', calc)) {
      const id = named.num(r, 'property_id'), raw = named.num(r, 'value');
      const value = !FLAT.has(id) && Math.abs(raw) > 20 ? raw / 10000 : raw;
      if (value) lines.set(`${id}|${named.str(r, 'unit_uuid')}`, { side: named.str(r, 'unit_uuid') === attacker ? 'attacker' : 'target', id, name: nameOf(id), base: '', value: show(id, value), sources: [] });
    }
    return [...lines.values()].sort((a, b) => a.id - b.id);
  }

  /** The client's damage formula, one factor per line. */
  steps(hit: Row): { steps: Step[]; product: number } | null {
    const row = this.factors(hit);
    if (!row) return null;
    const t = this.t('hit_factors');
    const n = (c: string, fallback = 0) => { const v = t.num(row, c); return Number.isFinite(v) ? v : fallback; };
    const base = n('base_damage', NaN);
    if (!Number.isFinite(base) || !Number.isFinite(t.num(row, 'defense_adjusted'))) return null;
    const overlimit = n('damage_type') === 10, crit = this.t('hits').num(hit, 'crit') === 1, broken = n('broken') === 1;
    const levels = 5 * (n('attacker_level') + 100);
    const multiplier = this.multiplier(hit);
    const list: [string, number][] = [
      [`Defense (${fmt(n('defense_adjusted'), 1)} DEF)`, levels / (levels + n('defense_adjusted'))],
      ['Element bonus', Math.max(0, 1 + n('element_out') - n('element_in'))],
      ['Damage bonus', Math.max(0, 1 + n('general_out') - n('general_in'))],
      ['Mastery', overlimit ? Math.max(1, 1 + n('mastery') / n('mastery_constant', 4000)) : 1 + n('mastery') / n('mastery_constant', 4000)],
      overlimit ? ['Overlimit double', n('mastery_proc') === 1 ? 2 : 1] : ['Crit damage', crit ? Math.max(1, n('crit_damage') - n('crit_damage_defense')) : 1],
      ['Hit location', overlimit ? 1 : n('hit_location', 1)],
      ['Level difference', n('level_pressure', 1)],
      ['Element advantage', 1 + n('restraint') + n('restraint_extra')],
      ['Global', n('global_factor', 1)],
      ['Broken target', broken ? 1 + n('break_bonus') : 1],
      ['Broken target direct bonus', broken ? 1 + n('break_direct_bonus') : 1],
    ];
    const product = list.reduce((p, [, v]) => p * v, base);
    return {
      product,
      steps: [
        ...(multiplier == null ? [] : [{ label: 'Skill multiplier', value: pct(multiplier, 2), idle: false }]),
        { label: multiplier == null ? 'Base damage' : 'Base damage (ATK × multiplier)', value: fmt(base, 1), idle: false },
        ...list.map(([label, v]) => ({ label, value: `× ${fmt(v, 4)}`, idle: Math.abs(v - 1) < 1e-6 })),
      ],
    };
  }

  /** How much of a unit's damage landed while each buff was on it (or, for enemy debuffs, on the target). */
  buffShares(run: number, events: LogEvent[], named: boolean): BuffShare[] {
    const hits = this.t('hits'), fx = this.t('effect_instances');
    const all = events.filter((e) => e.kind === 'hit' && e.hero && e.damage > 0);
    const runs = this.t('runs');
    const length = runs.num(runs.by('run', run)[0] ?? [], 'active_s') || Math.max(1, ...all.map((e) => e.time));
    // Summons come and go under one name, so units are grouped by name and each hit is matched to its own unit.
    const holders = new Map<string, Map<string, LogEvent[]>>();
    for (const e of all) for (const id of [hits.str(e.row, 'attacker_uuid'), hits.str(e.row, 'target_uuid')]) {
      const label = this.actors.get(id)?.label ?? '';
      const units = holders.get(label) ?? new Map<string, LogEvent[]>();
      holders.set(label, units);
      const list = units.get(id);
      if (list) list.push(e); else units.set(id, [e]);
    }
    const out: BuffShare[] = [];
    for (const [holder, units] of holders) {
      let count = 0, total = 0;
      const groups = new Map<string, { spans: [number, number][]; hits: number; damage: number }>();
      for (const [uuid, list] of units) {
        count += list.length;
        total += list.reduce((s, e) => s + e.damage, 0);
        const mine = new Map<string, [number, number][]>();
        for (const r of fx.by('target_uuid', uuid)) {
          const b = this.buffName(r);
          if (fx.num(r, 'run') !== run || b.named !== named) continue;
          const end = fx.num(r, 'end_s');
          const span: [number, number] = [fx.num(r, 'start_s'), Number.isFinite(end) ? end : Infinity];
          const l = mine.get(b.name); if (l) l.push(span); else mine.set(b.name, [span]);
        }
        for (const [name, spans] of mine) {
          const g = groups.get(name) ?? { spans: [], hits: 0, damage: 0 };
          groups.set(name, g);
          g.spans.push(...spans);
          for (const e of list) if (spans.some(([a, b]) => a <= e.time && e.time < b)) { g.hits++; g.damage += e.damage; }
        }
      }
      for (const [name, g] of groups) {
        if (!g.hits) continue;
        let up = 0, until = 0;
        for (const [a, b] of g.spans.sort((x, y) => x[0] - y[0])) { const s = Math.max(a, until), e = Math.min(b, length); if (e > s) { up += e - s; until = e; } }
        out.push({ holder, name, uptime: up / length, hits: g.hits, hitShare: g.hits / count, damage: g.damage, damageShare: g.damage / total });
      }
    }
    return out.sort((a, b) => b.damage - a.damage);
  }
}

export type GroupKey = 'hero' | 'actor' | 'skill' | 'element' | 'damageType';
export interface Group { key: string; owner: string; damage: number; hits: number; crits: number; max: number; share: number; broken: number }

export function groupDamage(log: CombatLog, hits: LogEvent[], key: GroupKey): Group[] {
  const t = log.t('hits');
  const groups = new Map<string, Group>();
  let total = 0;
  for (const e of hits) {
    if (e.kind !== 'hit' || e.damage <= 0) continue;
    const name = e[key] || 'None', id = key === 'skill' ? `${e.actor}|${name}` : name;
    let g = groups.get(id);
    if (!g) groups.set(id, (g = { key: name, owner: key === 'skill' ? e.actor : key === 'actor' && e.hero !== e.actor ? e.hero : '', damage: 0, hits: 0, crits: 0, max: 0, share: 0, broken: 0 }));
    g.damage += e.damage; g.hits++; g.crits += e.crit ? 1 : 0; g.max = Math.max(g.max, e.damage);
    if (t.num(e.row, 'during_break') === 1) g.broken += e.damage;
    total += e.damage;
  }
  for (const g of groups.values()) g.share = g.damage / total;
  return [...groups.values()].sort((a, b) => b.damage - a.damage);
}
