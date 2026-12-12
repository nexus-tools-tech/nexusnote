/**
 * Tab-list merge helpers — keep async completions from dropping tabs.
 *
 * A stale `tabs.map(...)` snapshot taken before another file was opened must
 * never replace the live list. Apply per-id updates onto whatever is live,
 * and append ids that only exist in the incoming patch.
 */

export function rebaseTabUpdates<T extends { id: string }>(live: T[], updates: T[]): T[] {
  const updateById = new Map(updates.map((t) => [t.id, t]));
  const liveIds = new Set(live.map((t) => t.id));
  const merged = live.map((t) => updateById.get(t.id) ?? t);
  for (const t of updates) {
    if (!liveIds.has(t.id)) merged.push(t);
  }
  return merged;
}

export function mergeAppendTab<T extends { id: string }>(live: T[], tab: T): T[] {
  const idx = live.findIndex((t) => t.id === tab.id);
  if (idx === -1) return [...live, tab];
  return live.map((t) => (t.id === tab.id ? tab : t));
}

export function liveIdsMissingFrom<T extends { id: string }>(live: T[], next: T[]): string[] {
  const nextIds = new Set(next.map((t) => t.id));
  return live.filter((t) => !nextIds.has(t.id)).map((t) => t.id);
}

/**
 * Commit a tab-list write. Unless `allowDrop` (close/restore), never let a
 * stale snapshot delete live ids — merge updates onto the live list.
 */
export function commitTabList<T extends { id: string }>(
  live: T[],
  next: T[],
  opts?: { allowDrop?: boolean },
): { committed: T[]; rebased: boolean; droppedIds: string[] } {
  if (opts?.allowDrop) {
    return { committed: next, rebased: false, droppedIds: [] };
  }
  const droppedIds = liveIdsMissingFrom(live, next);
  return {
    committed: rebaseTabUpdates(live, next),
    rebased: droppedIds.length > 0,
    droppedIds,
  };
}
