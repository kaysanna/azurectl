const readError = "Could not read this Kibo's Natures; nothing was changed.";

/** A successful inspect of the selected Kibo may legitimately contain no Natures. */
export function natureLoadout(cmd: string[], inspect: string): string[] {
  if (cmd.length !== 6 || !/^\d+$/.test(cmd[2])) throw new Error(readError);
  const header = inspect.match(/^Kibo (\d+), config \d+, level \d+, evolution rank \d+, bond \d+\r?$/m);
  if (!header || BigInt(header[1]) !== BigInt(cmd[2])) throw new Error(readError);
  const current = new Map<number, string>();
  const seen = new Set<number>();
  for (const line of inspect.split(/\r?\n/)) {
    if (!line.includes('gene slot')) continue;
    const match = line.match(/^\s*gene slot (\d+): (\d+)\s*$/);
    if (!match) throw new Error(readError);
    const slot = Number(match[1]);
    const gene = BigInt(match[2]);
    if (slot < 1 || slot > 7 || seen.has(slot) || gene > 0xffffffffn) throw new Error(readError);
    seen.add(slot);
    if (gene !== 0n) current.set(slot, String(gene));
  }
  const list = [...current.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const slot = Number(cmd[4]);
  const nature = cmd[5];
  if (!Number.isInteger(slot) || slot < 1 || slot > 7 || !/^\d+$/.test(nature) || BigInt(nature) > 0xffffffffn)
    throw new Error('Choose a valid Nature and a slot from 1 to 7.');
  if (BigInt(nature) === 0n) {
    if (slot > list.length) throw new Error(`Nature slot ${slot} is already empty.`);
    list.splice(slot - 1, 1);
  } else if (slot <= list.length) list[slot - 1] = String(BigInt(nature));
  else list.push(String(BigInt(nature)));
  return ['pet', 'set', cmd[2], 'genes', list.length ? list.join(',') : 'none'];
}
