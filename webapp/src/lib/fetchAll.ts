import { HttpError } from "../config/supabaseAdmin";

/** The database sends at most 1000 rows per request, so read page after page until a page comes back short. */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const size = 1000;
  const read = async (n: number) => {
    const { data, error } = await page(n * size, n * size + size - 1);
    if (error) throw new HttpError(500, `Could not load data: ${error.message}`);
    return data ?? [];
  };
  const out = await read(0);
  if (out.length < size) return out;
  // Longer tables are read four pages at a time: one after another, a large school's rows take many seconds.
  for (let n = 1; n < 1000; n += 4) {
    for (const rows of await Promise.all([read(n), read(n + 1), read(n + 2), read(n + 3)])) {
      out.push(...rows);
      if (rows.length < size) return out;
    }
  }
  return out;
}
