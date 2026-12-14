/**
 * True when `secret`, as a string or as its UTF-8 bytes, is reachable from `root` through own
 * data properties and through array, Map and Set entries. Closures and timer handles are not
 * followed.
 */
export function holdsSecret(root: unknown, secret: string): boolean {
  const needle = Buffer.from(secret, 'utf8');
  const seen = new Set<object>();
  const pending: unknown[] = [root];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string') {
      if (value.includes(secret)) return true;
      continue;
    }
    if (typeof value !== 'object' || value === null || seen.has(value)) continue;
    seen.add(value);
    if (value.constructor?.name === 'Timeout') continue;
    if (ArrayBuffer.isView(value)) {
      const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      if (bytes.includes(needle)) return true;
      continue;
    }
    if (value instanceof Map) pending.push(...value.keys(), ...value.values());
    if (value instanceof Set) pending.push(...value);
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
      pending.push(descriptor.value);
    }
  }
  return false;
}
