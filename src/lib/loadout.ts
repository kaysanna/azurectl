// Optimizer exports are data, never raw CTL commands or inventory GUIDs.
export interface Loadout {
  format: 'azur-loadout/1'; battle_id: string; run_id: string;
  heroes: {
    hero: { id: number; level: number; talent: number; blessing: number };
    anima: { id: number; level: number; rank: number; stars: number };
    gear: { slot: number; id: number; level: number; grade: number; quality: number }[];
    kibo: { id: number; level: number; bond: number; innate: number; genes: number[] };
  }[];
}
function object(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Invalid loadout object.');
  if (Object.keys(v).some(k => !keys.includes(k))) throw new Error('The export contains unsupported fields.');
  return v as Record<string, unknown>;
}
function integer(v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw new Error('A loadout value is missing or outside the supported range.');
  return v;
}
function fields(v: unknown, spec: Record<string, [number, number]>) {
  const o = object(v, Object.keys(spec));
  return Object.fromEntries(Object.entries(spec).map(([k, [min, max]]) => [k, integer(o[k], min, max)]));
}
export function parseLoadout(text: string): Loadout {
  if (new TextEncoder().encode(text).length > 65536) throw new Error('Choose an optimizer JSON file smaller than 64 KB.');
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('This file is not valid JSON.'); }
  const d = object(raw, ['format', 'battle_id', 'run_id', 'heroes']);
  if (d.format !== 'azur-loadout/1') throw new Error('Expected an azur-loadout/1 optimizer export.');
  for (const key of ['battle_id', 'run_id'])
    if (d[key] !== undefined && (typeof d[key] !== 'string' || (d[key] as string).length > 128)) throw new Error('Invalid export metadata.');
  if (!Array.isArray(d.heroes) || d.heroes.length < 1 || d.heroes.length > 3) throw new Error('An export must contain one to three characters.');
  const heroes = d.heroes.map(v => {
    const h = object(v, ['hero', 'anima', 'gear', 'kibo']);
    const hero = fields(h.hero, {id:[1, 0xffffffff], level:[1,100], talent:[1,12], blessing:[0,6]});
    const anima = fields(h.anima, {id:[1,65535], level:[1,100], rank:[1,255], stars:[1,5]});
    if (!Array.isArray(h.gear) || h.gear.length !== 5) throw new Error('Each character needs exactly five equipment slots.');
    const gear = h.gear.map(g => fields(g, {slot:[1,5], id:[1,0xffffffff], level:[1,100], grade:[0,255], quality:[0,5]}));
    if (new Set(gear.map(g => g.slot)).size !== 5) throw new Error('Equipment slots must be unique (1–5).');
    const k = object(h.kibo, ['id', 'level', 'bond', 'innate', 'genes']);
    const kibo = fields({id:k.id, level:k.level, bond:k.bond, innate:k.innate}, {id:[1,0xffffffff], level:[1,100], bond:[1,10], innate:[0,0xffffffff]});
    if (!Array.isArray(k.genes) || k.genes.length > 7) throw new Error('Kibos support up to seven fruit Natures.');
    const genes = k.genes.map(g => integer(g, 1, 0xffffffff));
    if (new Set(genes).size !== genes.length) throw new Error('Duplicate Natures are not allowed.');
    return {hero, anima, gear, kibo:{...kibo, genes}};
  });
  if (new Set(heroes.map(h => h.hero.id)).size !== heroes.length) throw new Error('Each character may appear only once.');
  const result = {format:'azur-loadout/1', battle_id:d.battle_id ?? '', run_id:d.run_id ?? '', heroes} as Loadout;
  if (new TextEncoder().encode(JSON.stringify(result)).length > 6000) throw new Error('This loadout is too large.');
  return result;
}
export function loadoutCommand(doc: Loadout, mode: 'preview' | 'apply'): string[] {
  const bytes = new TextEncoder().encode(JSON.stringify(doc));
  const data = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return ['loadout', mode, ...Array.from({length:Math.ceil(data.length/800)}, (_,i) => 'x'+data.slice(i*800, (i+1)*800))];
}
