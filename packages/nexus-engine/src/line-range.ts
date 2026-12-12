/** Best-effort 1-based line range for a snippet within full Markdown text. */
export function lineRangeInMarkdown(
  md: string,
  snippet: string,
): { startLine: number; endLine: number } {
  if (!snippet) return { startLine: 1, endLine: 1 };
  const idx = md.indexOf(snippet);
  if (idx < 0) return { startLine: 1, endLine: 1 };
  const before = md.slice(0, idx);
  const startLine = before.split('\n').length;
  const endLine = startLine + snippet.split('\n').length - 1;
  return { startLine, endLine };
}
