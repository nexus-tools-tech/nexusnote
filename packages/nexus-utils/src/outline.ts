/**
 * Lightweight ATX heading outline from raw Markdown (cold start / no editor).
 */

export interface OutlineItem {
  id: string;
  text: string;
  level: number;
  /** Byte offset in source text (best-effort). */
  offset: number;
}

export function buildOutlineFromText(text: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const lines = text.split('\n');
  let offset = 0;
  const seen = new Map<string, number>();
  // Skip fenced code blocks (``` / ~~~): a `# comment` inside a fence is not
  // a heading. The live PM outline never contains these, so the cold-start
  // fallback must not either — otherwise the two disagree.
  let fence: '`' | '~' | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const ch = fenceMatch[1][0] as '`' | '~';
      fence = fence === ch ? null : (fence ?? ch);
      offset += line.length + 1;
      continue;
    }
    if (fence == null) {
      const m = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
      if (m) {
        const level = m[1].length;
        const title = m[2].replace(/#+\s*$/, '').trim();
        let id = title
          .toLowerCase()
          .trim()
          .replace(/\s+/g, '-')
          .replace(/[^\w\u4e00-\u9fff-]/g, '');
        const n = (seen.get(id) ?? 0) + 1;
        seen.set(id, n);
        if (n > 1) id = `${id}-${n}`;
        items.push({ id, text: title, level, offset });
      }
    }
    offset += line.length + 1;
  }
  return items;
}

export function findHeadingOffset(items: OutlineItem[], headingId: string): number | null {
  const item = items.find((x) => x.id === headingId);
  return item ? item.offset : null;
}
