// Official JP names, Natures and Innate Natures (Azur English patch terms), embedded at build time.
import names from '../../names.json';
import genes from '../../genes.json';
import innates from '../../innates.json';

type NameTable = Record<string, string>;
const tables = names as unknown as Record<string, NameTable>;

export function catalogName(kind: 'hero_names' | 'pet_names' | 'gear_names' | 'soul_names', id: string, fallback: string) {
  return tables[kind]?.[id] ?? fallback;
}

function titleCase(s: string) {
  return s.replace(/_/g, ' ').toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

export function heroName(id: string, raw: string) {
  if (id === '104001') return 'Minamoto Chiyo';
  if (id === '101010') return 'Tushan Xiaoyu';
  return catalogName('hero_names', id, titleCase(raw));
}

export interface Nature {
  id: number;
  name: string;
  effect: string;
  fruitId: number;
  rarity: number;
}

export const CLEAR_NATURE: Nature = {
  id: 0,
  name: 'Clear Nature slot',
  effect: "Removes this slot's Nature. Later Natures move up one slot.",
  fruitId: 0,
  rarity: 0,
};

export const natures: Nature[] = [
  CLEAR_NATURE,
  ...(genes as { genes: Nature[] }).genes
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id),
];

export const DEFAULT_PREFIX = 'Species default · ';
const innateData = innates as unknown as {
  species: Record<string, { default: number; listed: number[]; varies?: boolean }>;
  innates: Record<string, { name: string; effect: string; rarity: number }>;
};

function innateOption(id: number): Nature {
  const i = innateData.innates[String(id)];
  return { id, name: i.name, effect: i.effect, fruitId: 0, rarity: i.rarity };
}

/** Kibo GUIDs keep the species configuration in their low 32 bits. */
export function speciesOf(guid: string): number | null {
  if (!/^\d+$/.test(guid)) return null;
  const v = BigInt(guid);
  if (v === 0n) return null;
  return Number(v & 0xffffffffn);
}

/** "Species default" first, then the species' own Innate Natures by tier. Empty when it has none. */
export function innatesFor(species: number | null): Nature[] {
  const row = species == null ? undefined : innateData.species[String(species)];
  if (!row) return [];
  const fallback = innateOption(row.default);
  return [
    row.varies
      ? { id: 0, name: 'Species default', effect: 'Depends on the game version your server runs.', fruitId: 0, rarity: 0 }
      : { ...fallback, id: 0, name: DEFAULT_PREFIX + fallback.name },
    ...row.listed.map(innateOption).sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name)),
  ];
}

// "Agile - Superior": the family is "Agile", the tier "Superior".
const split = (n: string) => n.lastIndexOf(' - ');
export const family = (n: string) => (split(n) >= 0 ? n.slice(0, split(n)) : n);
export const tier = (n: string) => (split(n) >= 0 ? n.slice(split(n) + 3) : '');

/** The real Nature behind a choice: the species default stands for its own Innate. */
export function baseName(n: Nature) {
  return n.id === 0 && n.name.startsWith(DEFAULT_PREFIX) ? n.name.slice(DEFAULT_PREFIX.length) : n.name;
}

/** The same Nature at each rarity it exists in, lowest first. */
export function rarities(choice: Nature, pool: Nature[]): Nature[] {
  const name = baseName(choice);
  if (!tier(name)) return [];
  return pool
    .filter((g) => g.id !== 0 && tier(g.name) && family(g.name) === family(name))
    .sort((a, b) => a.rarity - b.rarity);
}

export function searchNatures(pool: Nature[], q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return pool;
  return pool.filter((g) => `${g.name} ${g.id} ${g.effect} ${g.fruitId}`.toLowerCase().includes(s));
}
