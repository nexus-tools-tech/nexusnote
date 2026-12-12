/**
 * 1-based line range → string offsets helper.
 * Used to convert AI selection line metadata into char offsets without
 * guessing via indexOf (which fails on repeated text).
 */

export function lineRangeOffsets(
  text: string,
  startLine: number,
  endLine: number,
): { from: number; to: number } {
  const lines = text.split('\n');
  const clamp = (n: number) => Math.max(1, Math.min(Math.round(n), lines.length));
  const s = clamp(Math.min(startLine, endLine));
  const e = clamp(Math.max(startLine, endLine));
  let from = 0;
  for (let i = 0; i < s - 1; i++) from += (lines[i]?.length ?? 0) + 1;
  let to = from;
  for (let i = s - 1; i < e; i++) {
    to += lines[i]?.length ?? 0;
    if (i < e - 1) to += 1;
  }
  return { from, to };
}