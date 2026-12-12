/**
 * Unclosed fenced-code repair.
 *
 * A document whose last fenced block never closes makes the Markdown parser
 * swallow everything below the opening fence into a single code node: the
 * page then renders only the first viewport and the rest looks " unloadable ".
 * Milkdown/remark follow CommonMark here, so nexus-engine closes the dangling
 * fence before handing the body to Crepe (append-only, never deletes).
 */

const FENCE_RE = /^(?<indent> {0,3})(?<fence>`{3,}|~{3,})(?<info>.*)$/;

export function closeUnclosedFences(body: string): string {
  if (!body.includes('```') && !body.includes('~~~')) return body;
  const lines = body.split('\n');
  let openChar = '';
  let openLen = 0;
  for (const line of lines) {
    const m = FENCE_RE.exec(line);
    if (!m) continue;
    const fence = m.groups!.fence!;
    const info = m.groups!.info ?? '';
    const ch = fence[0]!;
    if (openChar === '') {
      openChar = ch;
      openLen = fence.length;
    } else if (ch === openChar && fence.length >= openLen && info.trim() === '') {
      // CommonMark closing fence: same char, at least as long, no info string.
      openChar = '';
      openLen = 0;
    }
    // Anything else (other char, shorter run, info text) is fence *content*.
  }
  if (openChar === '') return body;
  const closer = openChar.repeat(Math.max(3, openLen));
  return body.endsWith('\n') ? `${body}${closer}\n` : `${body}\n${closer}\n`;
}
