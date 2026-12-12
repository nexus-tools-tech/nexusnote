/**
 * Cursor block classification for inline infill (ported from Photonix infill_block).
 */

export type BlockKind =
  | 'WordMid'
  | 'Sentence'
  | 'ParagraphEnd'
  | 'EmptyGap'
  | 'Heading'
  | 'ListItem'
  | 'TokenList'
  | 'Quote'
  | 'TableRow'
  | 'Fence'
  | 'Frontmatter';

export type CompletionLengthTier = 'short' | 'medium' | 'long';

const BASE_MAX_TOKENS: Record<BlockKind, number> = {
  WordMid: 32,
  Sentence: 96,
  ParagraphEnd: 280,
  EmptyGap: 480,
  Heading: 48,
  ListItem: 96,
  TokenList: 48,
  Quote: 160,
  TableRow: 64,
  // Fenced lyrics/code arrive as one coherent chunk; 200 tokens decapitates
  // a full song (observed). 400 still bounds runaway output.
  Fence: 400,
  Frontmatter: 96,
};

const TIER_MULTIPLIER: Record<CompletionLengthTier, number> = {
  short: 0.6,
  medium: 1.0,
  long: 1.6,
};

export function completionLengthFromSetting(value: string | undefined): CompletionLengthTier {
  if (value === 'short' || value === 'long') return value;
  return 'medium';
}

export function maxTokensFor(block: BlockKind, tier: CompletionLengthTier): number {
  const n = Math.max(16, Math.round(BASE_MAX_TOKENS[block] * TIER_MULTIPLIER[tier]));
  if (block === 'EmptyGap') return Math.max(n, 320);
  return n;
}

function isListLine(s: string): boolean {
  const t = s.trimStart();
  if (/^[-*+]\s+\[[xX ]\]\s/.test(t)) return true;
  if (t.startsWith('- ') || t.startsWith('* ') || t.startsWith('+ ')) return true;
  const dot = t.indexOf('. ');
  if (dot <= 0) return false;
  const num = t.slice(0, dot);
  return /^\d+$/.test(num);
}

export function classifyBlock(
  linePrefix: string,
  fullLine: string,
  cursorAtEol: boolean,
  inFence: boolean,
  inFrontmatter: boolean,
): BlockKind {
  if (inFrontmatter) return 'Frontmatter';
  if (inFence) return 'Fence';
  const trimmed = fullLine.trim();
  if (trimmed.startsWith('#')) return 'Heading';
  if (trimmed.startsWith('>') || linePrefix.trimStart().startsWith('>')) return 'Quote';
  if (trimmed.startsWith('|') && trimmed.includes('|', 1)) return 'TableRow';
  if (isListLine(linePrefix) || isListLine(fullLine)) return 'ListItem';
  if (isBacktickTokenLine(fullLine) || isBacktickTokenLine(linePrefix)) return 'TokenList';
  if (trimmed.length === 0) return 'EmptyGap';
  if (!cursorAtEol) {
    const last = linePrefix.charAt(linePrefix.length - 1);
    if (last && /[\p{L}\p{N}_]/u.test(last)) return 'WordMid';
    return 'Sentence';
  }
  return 'ParagraphEnd';
}

/** Scan PREFIX (or any slice) for an unclosed fence. */
export function inFenceInText(text: string): boolean {
  return fenceStateAt(text, text.length).inFence;
}

/**
 * Max lines scanned backward from the cursor when detecting an open fence.
 * PREFIX is only 1500 chars; this bound still covers huge fences without
 * walking a multi-megabyte document on every Ctrl+Space.
 */
export const FENCE_SCAN_MAX_LINES = 4000;

/**
 * Fence open/language at `cursor`, scanning from the document start (or the
 * last {@link FENCE_SCAN_MAX_LINES} lines) so a fence opened before the PREFIX
 * window is still detected. Same scan as {@link openFenceLanguage}.
 */
export function fenceStateAt(
  doc: string,
  cursor: number,
): { inFence: boolean; language: string | null } {
  const end = Math.max(0, Math.min(cursor, doc.length));
  let scanFrom = 0;
  let newlines = 0;
  for (let i = end - 1; i >= 0; i--) {
    if (doc.charCodeAt(i) !== 10) continue;
    newlines += 1;
    if (newlines >= FENCE_SCAN_MAX_LINES) {
      scanFrom = i + 1;
      break;
    }
  }
  let open = false;
  let language: string | null = null;
  let lineStart = scanFrom;
  for (let i = scanFrom; i <= end; i++) {
    if (i < end && doc.charCodeAt(i) !== 10) continue;
    const line = doc.slice(lineStart, i);
    const t = line.trim();
    if (t.startsWith('```') || t.startsWith('~~~')) {
      open = !open;
      if (open) {
        const info = t.replace(/^[`~]{3,}\s*/, '').trim();
        language = info.split(/\s+/)[0] || null;
      } else {
        language = null;
      }
    }
    lineStart = i + 1;
  }
  return { inFence: open, language: open ? language : null };
}

export function inFrontmatterAtDocument(cursorLine: number, lineAt: (i: number) => string): boolean {
  if (cursorLine <= 0) return false;
  if (lineAt(0).trim() !== '---') return false;
  for (let i = 1; i < cursorLine; i++) {
    if (lineAt(i).trim() === '---') return false;
  }
  return true;
}

export function headingPathBeforeCursor(cursorLine: number, lineAt: (i: number) => string): string {
  const stack: Array<{ level: number; title: string }> = [];
  for (let i = 0; i < cursorLine; i++) {
    const trimmed = lineAt(i).trim();
    const level = headingLevel(trimmed);
    if (level == null) continue;
    while (stack.length > 0 && stack[stack.length - 1]!.level >= level) stack.pop();
    const title = trimmed.replace(/^#+/, '').trim();
    stack.push({ level, title });
  }
  return stack.map((s) => `- ${s.title}`).join('\n');
}

function headingLevel(line: string): number | null {
  if (!line.startsWith('#')) return null;
  let hashes = 0;
  for (const ch of line) {
    if (ch === '#') hashes += 1;
    else break;
  }
  if (hashes < 1 || hashes > 6) return null;
  const rest = line.slice(hashes).trim();
  if (!rest) return null;
  return hashes;
}

export function lineMarker(linePrefix: string): string | null {
  const t = linePrefix.trimStart();
  const orderedTask = t.match(/^(\d+[.)])\s+\[[xX ]\]\s/);
  if (orderedTask) return `${orderedTask[1]} [ ] `;
  const taskMatch = t.match(/^([-*+])\s+\[[xX ]\]\s/);
  if (taskMatch) return `${taskMatch[1]} [ ] `;
  if (t.startsWith('> ')) return '> ';
  if (t.startsWith('- ')) return '- ';
  if (t.startsWith('* ')) return '* ';
  if (t.startsWith('+ ')) return '+ ';
  const dot = t.indexOf('. ');
  if (dot > 0) {
    const num = t.slice(0, dot + 1);
    if (/^\d+\.$/.test(num)) return `${num} `;
  }
  return null;
}

export function openFenceLanguage(prefix: string): string | null {
  return fenceStateAt(prefix, prefix.length).language;
}

/** A line of inline-code tags like `` `sparse` `minimal` `delicate` `` (closing tick optional). */
export function isBacktickTokenLine(s: string): boolean {
  const t = s.trim();
  if (!t.startsWith('`')) return false;
  if (/[。！？]/.test(t)) return false;
  const ticks = (t.match(/`/g) ?? []).length;
  if (ticks >= 4) return true;
  return /`[A-Za-z0-9][^`]*`/.test(t);
}

/** EmptyGap / ParagraphEnd sitting after a keyword list is still a token list. */
export function refineBlockKind(kind: BlockKind, previousLine: string): BlockKind {
  if (kind === 'EmptyGap' || kind === 'ParagraphEnd' || kind === 'Sentence') {
    if (isBacktickTokenLine(previousLine)) return 'TokenList';
  }
  return kind;
}

/** Close a dangling backtick on the last non-empty PREFIX line. */
export function unclosedBacktickCloser(prefix: string): string | null {
  const line = [...prefix.split('\n')].reverse().find((l) => l.trim()) ?? '';
  if (!line.includes('`')) return null;
  return (line.match(/`/g) ?? []).length % 2 === 1 ? '`' : null;
}
