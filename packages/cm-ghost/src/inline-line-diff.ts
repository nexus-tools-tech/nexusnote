/**
 * Line-level (and single-line word-level) diff for inline AI rewrite preview.
 */

export type DiffMark =
  | { type: 'del'; from: number; to: number }
  | { type: 'add'; at: number; text: string };

interface LineSpan {
  text: string;
  from: number;
  to: number;
}

function splitLines(text: string, base: number): LineSpan[] {
  if (text.length === 0) return [{ text: '', from: base, to: base }];
  const lines: LineSpan[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      lines.push({ text: text.slice(start, i), from: base + start, to: base + i });
      start = i + 1;
    }
  }
  lines.push({ text: text.slice(start), from: base + start, to: base + text.length });
  return lines;
}

function lcsTable(a: string[], b: string[]): number[][] {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? (dp[i + 1]![j + 1] ?? 0) + 1 : Math.max(dp[i + 1]![j] ?? 0, dp[i]![j + 1] ?? 0);
    }
  }
  return dp;
}

function wordDiff(original: string, proposed: string, base: number): DiffMark[] {
  const a = original.split(/(\s+)/);
  const b = proposed.split(/(\s+)/);
  const dp = lcsTable(a, b);
  const marks: DiffMark[] = [];
  let i = 0;
  let j = 0;
  let origOff = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      origOff += a[i]!.length;
      i += 1;
      j += 1;
      continue;
    }
    if (j < b.length && (i === a.length || (dp[i]![j + 1] ?? 0) >= (dp[i + 1]?.[j] ?? 0))) {
      const token = b[j]!;
      if (token.length > 0 && !/^\s+$/.test(token)) {
        marks.push({ type: 'add', at: base + origOff, text: token });
      }
      j += 1;
      continue;
    }
    const token = a[i]!;
    if (token.length > 0 && !/^\s+$/.test(token)) {
      marks.push({ type: 'del', from: base + origOff, to: base + origOff + token.length });
    }
    origOff += token.length;
    i += 1;
  }
  return mergeAdjacentAdds(marks);
}

function mergeAdjacentAdds(marks: DiffMark[]): DiffMark[] {
  const out: DiffMark[] = [];
  for (const mark of marks) {
    const prev = out[out.length - 1];
    if (mark.type === 'add' && prev?.type === 'add' && prev.at === mark.at) {
      prev.text = `${prev.text}${mark.text}`;
      continue;
    }
    out.push({ ...mark });
  }
  return out;
}

export function computeInlineDiffMarks(
  original: string,
  proposed: string,
  from: number,
): DiffMark[] {
  if (!proposed && original) {
    return [{ type: 'del', from, to: from + original.length }];
  }
  if (!original && proposed) {
    return [{ type: 'add', at: from, text: proposed }];
  }
  if (original === proposed) return [];

  const origHasNl = original.includes('\n');
  const propHasNl = proposed.includes('\n');
  if (!origHasNl && !propHasNl) {
    return wordDiff(original, proposed, from);
  }

  const aLines = splitLines(original, from);
  const bLines = splitLines(proposed, from);
  const dp = lcsTable(
    aLines.map((l) => l.text),
    bLines.map((l) => l.text),
  );
  const marks: DiffMark[] = [];
  let i = 0;
  let j = 0;
  while (i < aLines.length || j < bLines.length) {
    if (i < aLines.length && j < bLines.length && aLines[i]!.text === bLines[j]!.text) {
      i += 1;
      j += 1;
      continue;
    }
    const preferInsert =
      j < bLines.length && (i === aLines.length || (dp[i]![j + 1] ?? 0) >= (dp[i + 1]?.[j] ?? 0));
    if (preferInsert) {
      const at = i < aLines.length ? aLines[i]!.from : from + original.length;
      const text = bLines[j]!.text;
      if (text.length > 0 || j < bLines.length - 1) {
        marks.push({ type: 'add', at, text: j < bLines.length - 1 ? `${text}\n` : text });
      }
      j += 1;
      continue;
    }
    const line = aLines[i]!;
    const end = i < aLines.length - 1 ? line.to + 1 : line.to;
    if (end > line.from) marks.push({ type: 'del', from: line.from, to: end });
    i += 1;
  }
  return mergeAdjacentAdds(marks);
}
