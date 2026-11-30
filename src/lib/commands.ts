// The CTL actions AzureCTL offers, one section per sidebar entry. Azurepro validates every
// value; these templates only build the command words.
import { catalogName, heroName } from './catalog';

export interface Field {
  key: string;
  label: string;
  initial: string;
  choices?: string[];
  /** hero: pick an owned character; nature / innate: the Nature pickers */
  kind?: 'hero' | 'nature' | 'innate';
}

export interface Operation {
  name: string;
  template: string[];
  description: string;
  fields: Field[];
  needsSelection: boolean;
  danger?: boolean;
}

export type Category = 'hero' | 'heroes' | 'gear' | 'gear-catalog' | 'soul' | 'souls' | 'pet' | 'world';

export interface Section {
  name: string;
  subtitle: string;
  category: Category;
  icon: string;
  operations: Operation[];
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const N = (key: string, label: string, initial: string, kind?: Field['kind']): Field => ({ key, label, initial, kind });
const C = (key: string, label: string, initial: string, ...choices: string[]): Field => ({ key, label, initial, choices });
const HERO = (initial = '') => N('hero', 'Character', initial, 'hero');
function Op(name: string, template: string, description: string, ...fields: Field[]): Operation {
  return { name, template: template.split(' '), description, fields, needsSelection: template.includes('{id}') };
}
const whole = (op: Operation): Operation => ({ ...op, needsSelection: false });
const danger = (op: Operation): Operation => ({ ...op, danger: true });

export const sections: Section[] = [
  {
    name: 'Characters',
    subtitle: 'Levels, Ascension, Starbless, Tuning and skills',
    category: 'hero',
    icon: 'person',
    operations: [
      Op('Max character', 'hero max {id}', 'Maxes the selected owned character within the official progression limits.'),
      Op('Set level', 'hero set {id} level {value}', 'The current Ascension Level must support the chosen level.', N('value', 'Character level · 1–100', '100')),
      Op('Set Ascension', 'hero set {id} talent {value}', 'Uses official Ascension Levels and their character-level prerequisites.', C('value', 'Ascension Level', '12', ...range(1, 12))),
      Op('Set Tuning', 'hero set {id} grade {value}', "Sets the character's Tuning (duplicate) level, 0–6.", C('value', 'Tuning level', '6', ...range(0, 6))),
      Op('Set all skills', 'hero set {id} skills {value}', 'Fixed passives keep their authored level; progression prerequisites still apply.', C('value', 'Skill level', 'max', 'max', ...range(1, 12))),
      Op('Set one skill', 'hero set {id} skill {slot} {value}', "Use Inspect to see the selected character's real skill slots and caps.", C('slot', 'Skill slot', '1', ...range(1, 6)), N('value', 'Skill level', '12')),
      Op('Set all Starbless', 'hero set {id} runes {value}', "Applies to the current Ascension Level's authored Starbless slots.", C('value', 'Starbless', 'all', 'all', 'none')),
      Op('Set one Starbless', 'hero set {id} rune {slot} {value}', 'Sets one authored Starbless slot in the current Ascension Level.', C('slot', 'Starbless slot', '1', ...range(1, 5)), C('value', 'State', '1', '1', '0')),
      Op('Set bond', 'hero set {id} favor {value} {exp}', 'Sets character bond using official levels and EXP limits.', N('value', 'Bond level · 0–10', '10'), N('exp', 'Bond EXP', '0')),
      Op('Set EXP', 'hero set {id} exp {value}', 'Sets EXP within the current character level.', N('value', 'Character EXP', '0')),
      Op('Heal character', 'hero heal {id}', "Restores the selected character's HP and energy."),
      whole(Op('4★ T6 · 5★ T0', 'hero rarity-preset', 'All owned characters: 4-star Tuning 6; 5-star Tuning 0. Other rarities unchanged.')),
    ],
  },
  {
    name: 'Unlocking',
    subtitle: 'Browse the character catalog and unlock a character',
    category: 'heroes',
    icon: 'unlock',
    operations: [Op('Unlock character', 'hero unlock {id}', 'Adds the character if not already owned. Existing progression is retained.')],
  },
  {
    name: 'Gear',
    subtitle: 'Equipment enhancement, ★, quality and ownership',
    category: 'gear',
    icon: 'sword',
    operations: [
      Op('Max equipment', 'gear max {id}', "Uses the selected equipment's official enhancement, ★ and quality limits."),
      Op('Set level', 'gear set {id} level {value}', 'Equipment caps depend on its configuration. Inspect shows the exact limit.', N('value', 'Enhancement level', '15')),
      Op('Set ★', 'gear set {id} grade {value}', 'Uses the official ★ range for this item.', N('value', '★ rank', '3')),
      Op('Set quality', 'gear set {id} quality {value}', 'Quality follows the JP equipment tables.', C('value', 'Quality ID', '5', ...range(0, 5))),
      Op('Equip', 'gear equip {id} {hero}', "Transfers this item to the selected character's matching slot.", HERO()),
      Op('Clone equipment', 'gear clone {id}', 'Creates another owned instance of this equipment.'),
      Op('Lock equipment', 'gear lock {id} {value}', 'Sets the inventory lock.', C('value', 'Lock', '1', '1', '0')),
      Op('Unequip slot', 'gear unequip {hero} {slot}', 'Slots: 1 weapon, 2 coat, 3 pants, 4 earring, 5 ring.', HERO(), C('slot', 'Slot', 'all', 'all', ...range(1, 5))),
      danger(Op('Remove equipment', 'gear remove {id}', 'Removes an unequipped item from the active save.')),
    ],
  },
  {
    name: 'Create gear',
    subtitle: 'Choose an equipment configuration from the official catalog',
    category: 'gear-catalog',
    icon: 'plus',
    operations: [
      Op('Create equipment', 'gear create {id} {value}', 'JP equipment has fixed attributes, with no random substat pool. Choose the configuration, then its enhancement level.', N('value', 'Enhancement level', '1')),
    ],
  },
  {
    name: 'Anima',
    subtitle: 'Anima levels, Ascension, Fusion and equipment',
    category: 'soul',
    icon: 'spark',
    operations: [
      Op('Max Anima', 'soul max {id}', 'Maxes this Anima within its official limits.'),
      Op('Set level', 'soul set {id} level {value}', 'The current Ascension must support the chosen level.', N('value', 'Anima level', '100')),
      Op('Set Ascension', 'soul set {id} rank {value}', "Uses the selected Anima's official Ascension range.", N('value', 'Ascension', '6')),
      Op('Set Fusion', 'soul set {id} stars {value}', 'Anima Fusion level, within its authored limit.', N('value', 'Fusion level', '5')),
      Op('Equip Anima', 'soul equip {id} {hero}', "Checks the character's role and the Anima's compatibility.", HERO()),
      Op('Unequip Anima', 'soul unequip {hero}', "Removes the character's currently equipped Anima.", HERO()),
      whole(Op('4★ F5 · 5★ F1', 'soul rarity-preset', 'All owned Anima: 4-star Fusion 5; 5-star Fusion 1. Level, Ascension and other rarities unchanged.')),
    ],
  },
  {
    name: 'Create Anima',
    subtitle: 'Browse the official Anima catalog',
    category: 'souls',
    icon: 'plus',
    operations: [Op('Create Anima', 'soul create {id}', "Adds the selected Anima configuration to this player's inventory.")],
  },
  {
    name: 'Kibo',
    subtitle: 'Owned Kibo progression, Aptitude, Potential, Nature and Star Soul',
    category: 'pet',
    icon: 'paw',
    operations: [
      Op('Set level', 'pet set {id} level {value}', 'Kibo levels follow account-level prerequisites and the official cap.', N('value', 'Kibo level · 1–100', '100')),
      Op('Set Aptitude', 'pet set {id} grade {value}', "Uses the species' official Aptitude tiers; species without Aptitude keep none.", C('value', 'Aptitude', 'SSS', 'F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS')),
      Op('Set bond', 'pet set {id} bond {value}', "Sets the owned Kibo's bond level.", N('value', 'Bond level · 1–10', '10')),
      Op('Set Potential', 'pet set {id} aptitude {stat} {value}', 'Official Potential levels only.', { key: 'stat', label: 'Potential stat', initial: '1', choices: ['1', '3', '5', '7', '229', '230'] }, N('value', 'Potential level · 1–9', '9')),
      Op('Set Nature', 'pet set {id} gene {slot} {gene}', 'Choose a slot, a Nature and its rarity. A filled slot is replaced; an empty slot adds the Nature after the last one.', C('slot', 'Nature slot', '1', ...range(1, 7)), N('gene', 'Nature', '0', 'nature')),
      Op('Set Innate Nature', 'pet set {id} innate {innate}', "Choose one of this species' Innate Natures or its default, then its rarity. It sits in front of the seven Nature slots.", N('innate', 'Innate Nature', 'default', 'innate')),
      Op('Set Star Soul', 'pet set {id} starsoul {stage} {node}', "Inspect lists this species' authored Star Soul stages and nodes. Skills follow the selected node.", N('stage', 'Star Soul stage', '1'), N('node', 'Node', '1')),
      whole(Op('Add missing Kibos', 'pet add-missing max', 'Adds one Level 100 Kibo per missing configuration, with SSS Aptitude where applicable. Already owned Kibos keep their progression.')),
      whole(Op('Add missing · full max', 'pet add-missing --max', 'Adds all missing supported species with maximum level, Aptitude, Potential, bond and supported Star Soul. Existing Kibos are kept.')),
      whole(Op('Max all Kibos', 'pet max-all', 'Maxes supported progression for all owned Kibos within official limits. Natures, Innates and assignments are preserved.')),
      Op('Add Kibo copy', 'pet add {id} --max', "Adds a fully maxed copy of the selected Kibo's species with its own inventory ID. The original is kept."),
      danger(Op('Remove Kibo', 'pet remove {id} {heir}', 'Removes this Kibo and its progression. An optional free heir takes its character and roulette assignments. Duel slots clear; removing the active mount dismounts.', N('heir', 'Heir Kibo ID · or none', 'none'))),
    ],
  },
  {
    name: 'World',
    subtitle: 'Official World Difficulty settings',
    category: 'world',
    icon: 'globe',
    operations: [
      Op('Set World Difficulty', 'world difficulty set {map} {value}', "Changing the current map's World Difficulty reloads that scene. Leave combat and campaigns first.", C('map', 'Map', '100', '100', '101'), C('value', 'World Difficulty', '1', ...range(1, 7))),
    ],
  },
];

export const POTENTIAL_STATS: Record<string, string> = { '1': 'ATK', '3': 'DEF', '5': 'HP', '7': 'CRIT', '229': 'Mastery', '230': 'Break' };

/** Command words for an action. Throws a message for the user when something is missing. */
export function expand(op: Operation, selected: string, values: Record<string, string>): string[] {
  if (op.needsSelection && !/^[1-9]\d*$/.test(selected)) throw new Error('Select an entry or enter its numeric ID.');
  for (const f of op.fields) {
    const v = (values[f.key] ?? '').trim();
    if (!v || /\s/.test(v)) {
      const missing = { hero: 'Choose a character.', nature: 'Choose a Nature.', innate: 'Choose an Innate Nature.' };
      throw new Error(f.kind ? missing[f.kind] : 'Complete all action fields with a single value.');
    }
  }
  let cmd = op.template.map((t) => (t === '{id}' ? selected : t.startsWith('{') ? values[t.slice(1, -1)].trim() : t));
  // Adding a copy uses the selected instance's species, never its serial.
  if (cmd[0] === 'pet' && cmd[1] === 'add') cmd[2] = String(BigInt(cmd[2]) & 0xffffffffn);
  if (cmd[0] === 'pet' && cmd[1] === 'remove') {
    if (cmd[3] === 'none') cmd = cmd.slice(0, 3);
    else if (!/^[1-9]\d*$/.test(cmd[3])) throw new Error('Choose an owned heir ID, or enter none.');
  }
  return cmd;
}

export const isAddMissingKibos = (c: string[]) => c[0] === 'pet' && c[1] === 'add-missing';
export const isSetNature = (c: string[]) => c.length === 6 && c[0] === 'pet' && c[1] === 'set' && c[3] === 'gene';

/** Set Nature edits one slot, but the server's single-slot command only fills the next open one,
 *  so AzureCTL reads the Kibo's Natures and sends the whole loadout with "genes". */
export function natureLoadout(cmd: string[], inspect: string): string[] {
  const current = new Map<number, string>();
  for (const m of inspect.matchAll(/gene slot (\d+): (\d+)/g)) if (m[2] !== '0') current.set(Number(m[1]), m[2]);
  const list = [...current.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const slot = Number(cmd[4]);
  const nature = cmd[5];
  if (nature === '0') {
    if (slot > list.length) throw new Error(`Nature slot ${slot} is already empty.`);
    list.splice(slot - 1, 1);
  } else if (slot <= list.length) list[slot - 1] = nature;
  else list.push(nature);
  return ['pet', 'set', cmd[2], 'genes', list.length ? list.join(',') : 'none'];
}

export function actionError(cmd: string[], error: string) {
  if (isAddMissingKibos(cmd) && /\b(?:InvalidArguments|UnknownCommand)\b/.test(error))
    return 'Add missing Kibos requires the latest Azurepro server. Update Azurepro, run build.cmd, and restart the server if it is running.';
  return error;
}

// ── library lists ──

export interface Item {
  id: string;
  name: string;
  detail: string;
  image: string | null;
}

export function listCommand(c: Category): string[] {
  switch (c) {
    case 'heroes': return ['catalog', 'heroes'];
    case 'gear-catalog': return ['catalog', 'gear'];
    case 'souls': return ['catalog', 'souls'];
    case 'world': return ['world', 'difficulty', 'list'];
    default: return [c, 'list'];
  }
}

export function inspectCommand(c: Category, id: string): string[] {
  switch (c) {
    case 'hero': return ['hero', 'inspect', id];
    case 'gear': return ['gear', 'inspect', id];
    case 'pet': return ['pet', 'inspect', id];
    case 'heroes': return ['catalog', 'heroes', id];
    case 'gear-catalog': return ['catalog', 'gear', id];
    case 'soul': case 'souls': return ['catalog', 'souls', id];
    default: return ['world', 'difficulty', 'list'];
  }
}

export function catalogCommand(c: Category): string[] {
  return ['catalog', c === 'pet' ? 'genes' : c === 'hero' || c === 'heroes' ? 'heroes' : c === 'soul' || c === 'souls' ? 'souls' : 'gear'];
}

export function parseList(c: Category, text: string): Item[] {
  if (c === 'world') {
    return [...text.matchAll(/map (\d+): tier (\d+)/g)].map((m) => ({ id: m[1], name: 'Map ' + m[1], detail: 'World Difficulty ' + m[2], image: null }));
  }
  const cat = c === 'gear-catalog' ? 'gear' : c;
  const items: Item[] = [];
  for (const raw of text.split('\n')) {
    const parts = raw.replace(/\r$/, '').split('\t');
    if (parts.length < 2 || !/^\d+$/.test(parts[0])) continue;
    const config = parts[1].startsWith('config ') ? parts[1].slice(7) : null;
    let name: string;
    let group = '';
    let imageId = parts[0];
    switch (cat) {
      case 'hero': case 'heroes':
        name = heroName(parts[0], parts[1]); group = 'hero'; break;
      case 'pet': {
        const sp = parts[1].replace('config ', '');
        name = catalogName('pet_names', sp, 'Kibo ' + sp); group = 'pet'; imageId = sp; break;
      }
      case 'gear':
        name = catalogName('gear_names', config ?? parts[0], 'Equipment ' + parts[0]); group = 'gear'; imageId = config ?? parts[0]; break;
      case 'soul': case 'souls':
        name = catalogName('soul_names', parts[0], 'Anima ' + parts[0]); group = 'soul'; break;
      default:
        name = parts[0];
    }
    const detail = parts.slice(cat === 'hero' || cat === 'heroes' ? 2 : 1).join(' · ');
    items.push({ id: parts[0], name, detail, image: group ? `${group}/${imageId}` : null });
  }
  return items;
}
