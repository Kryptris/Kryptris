import { Fragment, type ReactNode } from 'react';

const SLOT = /\{(\w+)\}/gu;

/**
 * A catalogue sentence with React nodes in its {name} slots (ADR 0013), so that a link or an
 * emphasis keeps its place in every language. Outside the production build a slot without a node,
 * or a node without a slot, throws.
 */
export function richText(template: string, slots: Readonly<Record<string, ReactNode>>): ReactNode {
  const parts: ReactNode[] = [];
  const used = new Set<string>();
  let last = 0;
  for (const match of template.matchAll(SLOT)) {
    const name = match[1] ?? '';
    if (!Object.hasOwn(slots, name)) {
      if (import.meta.env.DEV) throw new Error(`richText: no node for the slot {${name}}`);
      continue;
    }
    parts.push(
      template.slice(last, match.index),
      <Fragment key={`${name}@${String(match.index)}`}>{slots[name]}</Fragment>,
    );
    used.add(name);
    last = match.index + match[0].length;
  }
  parts.push(template.slice(last));
  const unused = Object.keys(slots).filter((name) => !used.has(name));
  if (import.meta.env.DEV && unused.length > 0) {
    throw new Error(`richText: no slot for ${unused.map((name) => `{${name}}`).join(', ')}`);
  }
  return parts;
}
