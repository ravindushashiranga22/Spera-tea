/** Escapes user input for use inside a RegExp (prevents ReDoS / regex injection in searches). */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive "contains" filter on several fields, or undefined when there is no search term. */
export function searchFilter(search: string | undefined, fields: readonly string[]) {
  if (!search) return undefined;
  const pattern = new RegExp(escapeRegex(search), 'i');
  return { $or: fields.map((f) => ({ [f]: pattern })) };
}

/** `-createdAt` → `{ createdAt: -1, _id: -1 }` (with `_id` as a stable tie-breaker). */
export function sortSpec(sort: string): Record<string, 1 | -1> {
  const desc = sort.startsWith('-');
  const field = desc ? sort.slice(1) : sort;
  return { [field]: desc ? -1 : 1, _id: desc ? -1 : 1 };
}

export function page<T>(items: T[], total: number, q: { page: number; pageSize: number }) {
  return { items, total, page: q.page, pageSize: q.pageSize };
}
