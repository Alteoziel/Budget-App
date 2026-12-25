/** PostgREST silently cuts every read off at this many rows (Supabase default). */
export const PAGE_SIZE = 1000;

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Like `await Promise.all(items.map(fn))`, with at most `limit` running at once. */
export async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

type PageResult = {
  data: unknown[] | null;
  error: { message: string } | null;
  count?: number | null;
};

/** The part of a Supabase select this helper needs. */
type PageableQuery = {
  order: (column: string) => {
    range: (from: number, to: number) => PromiseLike<PageResult>;
  };
};

/**
 * Read every matching row, not just the first 1,000.
 *
 * `build` must return a fresh select each time and pass its argument through as
 * the select options, so every page reports the total count. After the first,
 * pages are fetched together.
 */
export async function fetchAllRows<T>(
  build: (options: { count: "exact" }) => PageableQuery,
  attempt = 1,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const first = await build({ count: "exact" }).order("id").range(0, PAGE_SIZE - 1);
  if (first.error) return { data: [], error: first.error };
  const rows = (first.data ?? []) as T[];
  const total = first.count ?? rows.length;
  // Step by what actually came back, in case the project's row limit is lower.
  if (rows.length === 0 || rows.length >= total) return { data: rows, error: null };

  const step = rows.length;
  const starts: number[] = [];
  for (let from = step; from < total; from += step) starts.push(from);
  const pages = await mapWithLimit(starts, 6, async (from) =>
    build({ count: "exact" }).order("id").range(from, from + step - 1),
  );
  for (const page of pages) {
    if (page.error) return { data: [], error: page.error };
    // Rows were added or removed while reading, so pages may overlap or miss
    // some. Money totals depend on this: start over rather than guess.
    if (page.count !== total && attempt < 4) return fetchAllRows(build, attempt + 1);
    rows.push(...((page.data ?? []) as T[]));
  }
  return { data: rows, error: null };
}
