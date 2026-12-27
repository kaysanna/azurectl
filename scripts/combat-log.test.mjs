import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('../src/lib/combat-log.ts', import.meta.url), 'utf8'), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022},
}).outputText;
const {parseLog, CombatLog, groupDamage, clock} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const table = (...rows) => {
  const columns = [...new Set(rows.flatMap(Object.keys))];
  return {columns, rows: rows.map((r) => columns.map((c) => r[c] ?? null))};
};
// One real Luruka Ultimate hit (12,864) and a crit by a Kibo.
const doc = {
  tables: {
    runs: table({run: 1, active_s: 120, party: 'Luruka'}),
    actors: table(
      {actor_uuid: '1', actor: 'Luruka', kind: 'hero', config_id: 108002, owner_hero_id: 108002},
      {actor_uuid: '2', actor: 'pet:500056', kind: 'pet', config_id: 500056, owner_hero_id: 108002},
      {actor_uuid: '9', actor: 'enemy:400069', kind: 'enemy'}),
    hits: table(
      {run: 1, time_s: 15.121, attacker: 'Luruka', target: 'enemy:400069', skill: 'Luruka Ultimate (10800213)', damage: 12864, crit: 0, attacker_uuid: '1', target_uuid: '9', client_calc_id: '7', during_break: 0},
      {run: 1, time_s: 16, attacker: 'pet:500056', target: 'enemy:400069', skill: 'Gale (50005601)', damage: 100, crit: 1, attacker_uuid: '2', target_uuid: '9', during_break: 1},
      {run: 1, time_s: 17, attacker: 'Luruka', target: 'enemy:400069', skill: 'Luruka Ultimate (10800213)', damage: 0, attacker_uuid: '1', target_uuid: '9'}),
    casts: table({run: 1, time_s: 14, unit: 'enemy:400069', unit_uuid: '9', skill: 'Giganshaura skill (40006909)'}),
    hit_factors: table({calc_id: '7', base_damage: 11736.162, defense_adjusted: 941.85, attacker_level: 100, element_out: 0.97, element_in: 0, general_out: 0.008, general_in: 0, mastery: 287.6, mastery_constant: 4000, hit_location: 1, level_pressure: 1, restraint: 0, restraint_extra: 0, global_factor: 1, broken: 0, damage_type: 2, element_type: 6, crit_damage: 2.01}),
    stat_reads: table({calc_id: '7', property_id: 1, property: 'ATK', value: 3725.7659}),
    formula_state_reads: table({calc_id: '7', source: 'formula_param', param_index: 0, value: 31500}),
    property_reads: table(
      {calc_id: '7', read_id: 'a', property_id: 1, unit_role: 'attacker', base_value: 2801.3276, percent_dynamic: 0.33, observed: 3725.7659},
      {calc_id: '7', read_id: 'b', property_id: 7, unit_role: 'attacker', base_value: 1000, extra_dynamic: 1650, observed: 2650},
      {calc_id: '7', read_id: 'c', property_id: 57, unit_role: 'attacker', base_value: 7200, extra_dynamic: 2500, observed: 0.97}),
    attacker_stat_sources: table(
      {calc_id: '7', read_id: 'a', group_id: 2, net_input: 0.18, selected: 1, state: 'source_delta', skill: 'Sunlight (1900430)', caster_uuid: '1'},
      {calc_id: '7', read_id: 'a', group_id: 2, net_input: 0.5, selected: 1, state: 'rounding_residue', skill: 'Gone (1)', caster_uuid: '1'},
      {calc_id: '7', read_id: 'c', group_id: 1, net_input: 2500, selected: 1, state: 'source_delta', skill: 'Tempering (2)', caster_uuid: '1'}),
    effect_instances: table(
      {run: 1, target_uuid: '1', target: 'Luruka', element_uid: 'e1', config_id: 5, display_name: 'ATK Up', root_skill: 'Sunlight (1900430)', start_s: 10, end_s: 20, end_reason: 'packet_delete', carried_in: 0, max_stacks: 3},
      {run: 1, target_uuid: '1', target: 'Luruka', element_uid: 'e2', config_id: 6, display_name: 'Over', start_s: 1, end_s: 15.121, end_reason: 'packet_delete', carried_in: 1}),
    effect_stack_spans: table(
      {run: 1, target_uuid: '1', element_uid: 'e1', stacks: 1, start_s: 10}, {run: 1, target_uuid: '1', element_uid: 'e1', stacks: 2, start_s: 12}, {run: 1, target_uuid: '1', element_uid: 'e1', stacks: 3, start_s: 18}),
  },
};
const names = {pet: (id) => (id === '500056' ? 'Wingriff' : ''), soul: () => '', gear: () => ''};
const log = new CombatLog(parseLog(JSON.stringify(doc)), names);
const events = log.events(1);
const hit = events.find((e) => e.damage === 12864);

test('hits are named for players and empty packets are left out', () => {
  assert.equal(events.filter((e) => e.kind === 'hit').length, 2);
  assert.deepEqual([hit.actor, hit.text, hit.element, hit.damageType, hit.target], ['Luruka', 'Ultimate', 'Aqua', 'Magic', 'Giganshaura']);
  const kibo = events.find((e) => e.damage === 100);
  assert.deepEqual([kibo.actor, kibo.hero, kibo.crit], ['Wingriff', 'Luruka', true]);
});

test('the shown factors multiply to the logged damage', () => {
  assert.equal(log.multiplier(hit.row), 3.15);
  assert.equal(Math.round(log.steps(hit.row).product), 12864);
});

test('stats use one scale and list only real sources', () => {
  const stats = Object.fromEntries(log.stats(hit.row).map((s) => [s.name, s]));
  assert.deepEqual([stats.ATK.value, stats.ATK.base, stats.ATK.sources.map((s) => s.value)], ['3,725.8', '2,801.3', ['+18%']]);
  assert.equal(stats['Crit chance'].value, '26.5%');
  assert.deepEqual([stats['Aqua damage bonus'].base, stats['Aqua damage bonus'].value, stats['Aqua damage bonus'].sources[0].value], ['72%', '97%', '+25%']);
});

test('buffs are the ones up at the moment of the hit, with their stacks then', () => {
  const up = log.activeBuffs('1', hit.time, 1);
  assert.deepEqual(up.map((b) => [b.name, b.stacks]), [['ATK Up', 2]]);
  assert.equal(events.filter((e) => e.type === 'Buff add').length, 1);
  const [share] = log.buffShares(1, events, true).filter((b) => b.name === 'ATK Up');
  assert.equal(share.damageShare, 1);
});

test('damage groups by character or unit', () => {
  assert.deepEqual(groupDamage(log, events, 'hero').map((g) => [g.key, g.damage]), [['Luruka', 12964]]);
  assert.deepEqual(groupDamage(log, events, 'actor').map((g) => [g.key, g.broken]), [['Luruka', 0], ['Wingriff', 100]]);
});

test('other files are refused and old logs without the newer tables still open', () => {
  assert.throws(() => parseLog('{"a":1}'), /not a combat log/);
  assert.throws(() => parseLog('nope'), /not a readable/);
  const old = new CombatLog(parseLog(JSON.stringify({tables: {hits: doc.tables.hits}})), names);
  assert.equal(old.events(1).length, 2);
  assert.equal(old.steps(old.events(1)[0].row), null);
});

test('clock carries into the next minute', () => {
  assert.equal(clock(59.999), '1:00.00');
  assert.equal(clock(-0.5), '-0:00.50');
});

test('two summons with one name are one row, each hit matched to its own summon', () => {
  const two = structuredClone(doc);
  const actor = (uuid) => ({actor_uuid: uuid, actor: 'summon:480068', kind: 'summon', config_id: 480068, owner_hero_id: 108002});
  const hit = (uuid, time_s) => ({run: 1, time_s, attacker: 'summon:480068', target: 'enemy:400069', skill: 'Dash (1)', damage: 10, attacker_uuid: uuid, target_uuid: '9'});
  const buff = (uuid, start_s, end_s) => ({run: 1, target_uuid: uuid, target: 'summon:480068', element_uid: uuid, config_id: 5, display_name: 'Light of Mercy', start_s, end_s, end_reason: 'packet_delete'});
  two.tables.actors = table({actor_uuid: '1', actor: 'Luruka', kind: 'hero', config_id: 108002, owner_hero_id: 108002}, actor('3'), actor('4'));
  two.tables.hits = table(hit('3', 5), hit('4', 6), hit('4', 7));
  two.tables.effect_instances = table(buff('3', 0, 10), buff('4', 6.5, 12));
  const summons = new CombatLog(two, names);
  const rows = summons.buffShares(1, summons.events(1), true);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].holder, rows[0].hits, rows[0].damage, rows[0].uptime], ["Luruka's summon", 2, 20, 0.1]);
});

test('the normalized score averages crits, and the stored one wins', () => {
  const arena = structuredClone(doc);
  const row = (id, damage) => ({run: 1, time_ms: 5, target: 'enemy:400069', damage, client_calc_id: id, dmg_inc: id, counted: 1});
  arena.tables.hits = table(row('a', 20000), row('b', 10000), row('b', 10000), {...row('c', 9000), counted: 0}, {...row('d', 9000), time_ms: 99});
  const factors = (calc_id, is_crit) => ({calc_id, damage_type: 1, is_crit, crit_damage: 2, crit_damage_defense: 0, crit_threshold: 5000, crit_defense: 0});
  arena.tables.hit_factors = table(factors('a', 1), factors('b', 0), factors('c', 0), factors('d', 0));
  arena.score_details = {run: 1, deadline_ms: 50};
  assert.equal(new CombatLog(arena, names).normalizedScore(1), 6);
  arena.score_details.normalized = {value: 7};
  assert.equal(new CombatLog(arena, names).normalizedScore(1), 7);
  assert.equal(new CombatLog({tables: {hits: arena.tables.hits}}, names).normalizedScore(1), null);
});
