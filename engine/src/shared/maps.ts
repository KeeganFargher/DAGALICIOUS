// For lookups whose keys were validated at a boundary: absence is a programming error, not a
// condition to handle, so surface it loudly instead of threading `undefined` downstream.
export function mustGet<K, V>(map: ReadonlyMap<K, V>, key: K, context: string): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`${context}: missing entry for ${String(key)}`);
  }
  return value;
}
