import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022},
}).outputText;
const natureUrl = url(compile('../src/lib/nature-loadout.ts'));
const animaUrl = url(compile('../src/lib/anima-id.ts'));
const {natureLoadout} = await import(natureUrl);
const {animaConfigId} = await import(animaUrl);
const {parseLoadout, loadoutCommand} = await import(url(compile('../src/lib/loadout.ts')));
const loadoutText = readFileSync(new URL('fixtures/optimizer-loadout.json', import.meta.url), 'utf8');

test('optimizer sample preserves all three builds and uses bounded declarative chunks', () => {
  const doc = parseLoadout(loadoutText);
  assert.equal(doc.heroes.length, 3);
  assert.equal(doc.heroes[2].kibo.id, 500056);
  assert.deepEqual(doc.heroes[0].kibo.genes, [533006,533038,533011,533080,533077,533098,533002]);
  for (const mode of ['preview','apply']) {
    const command = loadoutCommand(doc, mode);
    assert.ok(command.length <= 12);
    assert.deepEqual(command.slice(0,2), ['loadout',mode]);
    assert.ok(command.slice(2).every(c => c.length <= 801 && /^x[A-Za-z0-9_-]+$/.test(c)));
    assert.deepEqual(JSON.parse(Buffer.from(command.slice(2).map(c=>c.slice(1)).join(''),'base64url')), doc);
  }
});

test('optimizer import rejects unknown commands, malformed slots and unsupported values', () => {
  for (const mutate of [
    d => d.format='other', d => d.command='hero max 1',
    d => d.heroes[0].hero.level=101, d => d.heroes[0].hero.blessing=7,
    d => d.heroes[0].gear.pop(), d => d.heroes[0].gear[1].slot=1,
    d => d.heroes[0].kibo.genes.push(1), d => d.heroes[0].kibo.genes[1]=d.heroes[0].kibo.genes[0],
    d => d.heroes[1].hero.id=d.heroes[0].hero.id,
    d => d.heroes[0].kibo.innate='$(exit)',
  ]) {
    const d = JSON.parse(loadoutText); mutate(d);
    assert.throws(()=>parseLoadout(JSON.stringify(d)));
  }
  assert.throws(()=>parseLoadout('{invalid'));
  assert.throws(()=>parseLoadout(' '.repeat(65537)));
});
// Catalog names are a separate data dependency; exercise the real command/list
// routing while making the requested configuration ID visible in the name.
const catalogUrl = url('export const catalogName=(_,id)=>`config ${id}`; export const heroName=(id)=>id;');
let commands = compile('../src/lib/commands.ts');
for (const [path, target] of [['./catalog', catalogUrl], ['./anima-id', animaUrl], ['./nature-loadout', natureUrl]])
  commands = commands.replaceAll(`'${path}'`, `'${target}'`).replaceAll(`"${path}"`, `"${target}"`);
const {parseList, inspectCommand} = await import(url(commands));
const header = id => `Kibo ${id}, config 500056, level 100, evolution rank 1, bond 1\r\n`;
const command = (id='500056', slot='2', gene='533012') => ['pet', 'set', id, 'gene', slot, gene];

test('new Kibo with no Nature rows receives its first Nature', () => {
  assert.deepEqual(natureLoadout(command(), header('500056')), ['pet','set','500056','genes','533012']);
});
test('re-added copy with a new inventory ID receives its first Nature', () => {
  const id = String((1n<<32n) | 500056n);
  assert.deepEqual(natureLoadout(command(id), header(id)), ['pet','set',id,'genes','533012']);
});
test('explicit empty slots from the updated server are accepted', () => {
  const slots = Array.from({length:7},(_,i)=>`  gene slot ${i+1}: 0`).join('\n');
  assert.equal(natureLoadout(command(), header('500056')+slots)[4], '533012');
});
test('replacing a Nature preserves the other occupied slots', () => {
  assert.equal(natureLoadout(command(), header('500056')+'  gene slot 1: 533001\n  gene slot 2: 533004')[4], '533001,533012');
});
test('clearing the last Nature sends none and empty clearing is rejected', () => {
  assert.equal(natureLoadout(command('500056','1','0'), header('500056')+'  gene slot 1: 533001')[4], 'none');
  assert.throws(()=>natureLoadout(command('500056','1','0'), header('500056')), /already empty/);
});
test('failed or unexpected Inspect output cannot overwrite a loadout', () => {
  for (const body of ['', 'PetNotOwned', 'gene slot 1: 533001', header('500057')])
    assert.throws(()=>natureLoadout(command(),body), /Could not read/);
});
test('malformed, repeated or impossible slots fail closed', () => {
  for (const body of ['gene slot 1: bad', 'gene slot 8: 533001', 'gene slot 1: 0\ngene slot 1: 533001'])
    assert.throws(()=>natureLoadout(command(),header('500056')+body), /Could not read/);
});
test('invalid slot and Nature inputs fail before mutation', () => {
  for (const [slot,gene] of [['0','533001'],['8','533001'],['2','-1'],['2','4294967296']])
    assert.throws(()=>natureLoadout(command('500056',slot,gene), header('500056')));
});
test('Anima copies retain configuration names and images but distinct inventory IDs', () => {
  const items = parseList('soul', '10239\tconfig 10239\tlevel 1\n75775\tconfig 10239\tlevel 100');
  assert.deepEqual(items.map(i=>[i.id,i.name,i.image]), [['10239','config 10239','soul/10239'],['75775','config 10239','soul/10239']]);
  assert.deepEqual(inspectCommand('soul','75775'), ['catalog','souls','10239']);
});
test('legacy Anima list without a config column remains supported', () => {
  assert.equal(parseList('soul','10239\tlevel 100')[0].image,'soul/10239');
  assert.equal(animaConfigId(String(0xffff0000+10239)),'10239');
  for (const id of ['0','-1','65536','4294967296','invalid']) assert.throws(()=>animaConfigId(id));
});
