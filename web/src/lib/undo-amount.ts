/** What a category should hold once a change from before to after is undone. */
export function undoneAmount(before: number, after: number, current: number): number {
  const target = current - (after - before);
  return after >= before
    ? Math.max(target, Math.min(before, current))
    : Math.min(target, Math.max(before, current));
}
