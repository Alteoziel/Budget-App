/** Detect PostgREST/schema errors when the ignored column is not migrated yet. */
export function isIgnoredColumnMissing(message: string | undefined | null): boolean {
  if (!message) return false;
  return /ignored|schema cache|column/i.test(message);
}
