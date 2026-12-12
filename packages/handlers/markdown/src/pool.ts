/**
 * Tab-pool membership (pure, unit-tested).
 *
 * Keeps up to `cap` Markdown tabs mounted so tab switches preserve undo
 * history, caret and scroll offset. Eviction destroys the least-recently
 * visited background tab — content is already synced to the store via
 * onDocChange (+ unmount flush), so eviction is lossless.
 */

export function updatePoolMembership(
  visited: string[],
  activeId: string | null,
  openIds: string[],
  cap: number,
): string[] {
  const open = new Set(openIds);
  let next = visited.filter((v) => open.has(v));
  if (activeId && open.has(activeId)) {
    // True LRU: re-activating an already-pooled tab must move it to the most
    // recent end, otherwise the tab you keep coming back to sits at the front
    // and is the first one evicted past the cap — every return visit then
    // costs a full Crepe rebuild (remark parse + DOM) instead of a CSS flip.
    const at = next.indexOf(activeId);
    if (at === -1) next = [...next, activeId];
    else if (at !== next.length - 1) {
      next = [...next.slice(0, at), ...next.slice(at + 1), activeId];
    }
  }
  while (next.length > cap) {
    const victim = next.find((v) => v !== activeId);
    if (!victim) break;
    next = next.filter((v) => v !== victim);
  }
  return next;
}
