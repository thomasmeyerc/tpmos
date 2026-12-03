/**
 * A hand-made order for a list that can also gain and lose entries (like the pinned Focus
 * items). Entries named in `order` come first, in that order; the rest follow, sorted by
 * `fallback`, so a newly pinned item still lands somewhere sensible.
 */
export function applyOrder<T extends { id: string }>(items: T[], order: readonly string[], fallback: (a: T, b: T) => number): T[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return fallback(a, b);
  });
}

/** The list with `id` moved to position `to` (clamped to the list). */
export function moveTo(ids: readonly string[], id: string, to: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return [...ids];
  const out = ids.filter((x) => x !== id);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, id);
  return out;
}
