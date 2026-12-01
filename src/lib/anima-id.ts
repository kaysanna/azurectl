/** Azurepro keeps legacy IDs and stores a copy serial in the upper 16 bits. */
export function animaConfigId(id: string): string {
  if (!/^\d+$/.test(id)) throw new Error('Invalid Anima inventory ID.');
  const guid = BigInt(id);
  if (guid < 1n || guid > 0xffffffffn || (guid & 0xffffn) === 0n) throw new Error('Invalid Anima inventory ID.');
  return String(guid & 0xffffn);
}
