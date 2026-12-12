/**
 * Build CompletionPack / RewritePack from a document string + cursor/selection.
 */

import {
  classifyBlock,
  headingPathBeforeCursor,
  fenceStateAt,
  inFrontmatterAtDocument,
  isBacktickTokenLine,
  maxTokensFor,
  refineBlockKind,
  type BlockKind,
  type CompletionLengthTier,
} from './block-kind';
import { inferStyleSuffix } from './style';
import { isDocumentTaskInstruction } from './instruction';

export const PREFIX_WINDOW = 1500;
export const SUFFIX_WINDOW = 1500;
export const SURROUND_WINDOW = 400;
export const DOCUMENT_CONTEXT_WINDOW = 8000;
/**
 * Directed (Ctrl+K with instruction) token floor — matches the rewrite
 * ceiling in stream.ts so explicit long-form asks are never cut mid-line.
 */
export const DIRECTED_MIN_TOKENS = 2048;

export interface CompletionPack {
  prefix: string;
  suffix: string;
  linePrefix: string;
  language: string;
  blockKind: BlockKind;
  headingPath: string;
  styleSuffix: string;
  fileHint: string;
  maxTokens: number;
  relatedSnippets: string[];
  recentReject: boolean;
  userInstruction: string;
  outline: string;
  /** Wider document excerpt when the user asked a document-level task. */
  documentContext: string;
  /** Text before the current heading; context only — do not continue it. */
  backgroundPrefix: string;
  /** Later/earlier prose used only to reject off-topic infill — never sent to the model. */
  leakContext: string;
}

export interface RewritePack {
  selection: string;
  prefix: string;
  suffix: string;
  headingPath: string;
  outline: string;
  styleSuffix: string;
  fileHint: string;
  language: string;
  userInstruction: string;
}

export interface PackDocumentMeta {
  fileName?: string;
  languageHint?: string;
  isMarkdown?: boolean;
  outline?: string;
  title?: string;
  tags?: string[];
}

export interface BuildPackOptions {
  cursor: number;
  lengthTier?: CompletionLengthTier;
  userInstruction?: string;
  relatedSnippets?: string[];
  recentReject?: boolean;
  extraStyle?: string;
  meta?: PackDocumentMeta;
}

function formatFileHint(meta: PackDocumentMeta | undefined): string {
  const bits: string[] = [];
  if (meta?.fileName) bits.push(meta.fileName);
  if (meta?.title?.trim()) bits.push(`title: ${meta.title.trim()}`);
  if (meta?.tags && meta.tags.length > 0) bits.push(`tags: ${meta.tags.join(', ')}`);
  return bits.join(' | ');
}

const ATX_HEADING_LINE = /^#{1,6} /;

/** Next ATX heading in `text` (heading may start at index 0). */
export function findNextAtxHeading(text: string): { start: number; end: number } | null {
  const atStart = text.match(/^(#{1,6} [^\n]*)/);
  if (atStart) return { start: 0, end: atStart[0].length };
  const nested = text.match(/\n(#{1,6} [^\n]*)/);
  if (!nested || nested.index == null) return null;
  const start = nested.index + 1;
  return { start, end: start + nested[1]!.length };
}

/** Start/end of the ATX heading section that contains `cursor`. */
export function currentSectionRange(doc: string, cursor: number): { from: number; to: number } {
  const pos = Math.max(0, Math.min(cursor, doc.length));
  const before = doc.slice(0, pos);
  const after = doc.slice(pos);
  let from = 0;
  const beforeLines = before.split('\n');
  let offset = 0;
  for (const line of beforeLines) {
    if (ATX_HEADING_LINE.test(line)) from = offset;
    offset += line.length + 1;
  }
  const next = findNextAtxHeading(after);
  const to = next == null ? doc.length : pos + next.start;
  return { from, to };
}

/** Current heading section containing `cursor` (markdown ATX headings). */
export function currentSectionSlice(doc: string, cursor: number): string {
  const { from, to } = currentSectionRange(doc, cursor);
  return doc.slice(from, to);
}

const WIKI_RE = /\[\[([^[\]|]+)(?:\|[^[\]]+)?\]\]/g;

export function extractWikiLinkTargets(text: string): string[] {
  const seen = new Set<string>();
  const targets: string[] = [];
  WIKI_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WIKI_RE.exec(text)) !== null) {
    const target = match[1]?.trim();
    if (!target || seen.has(target)) continue;
    seen.add(target);
    targets.push(target);
  }
  return targets;
}

function documentContextForInstruction(doc: string, instruction: string): string {
  if (!instruction.trim()) return '';
  if (doc.length <= DOCUMENT_CONTEXT_WINDOW) return doc;
  if (!isDocumentTaskInstruction(instruction)) {
    return sliceWindow(doc, 0, Math.min(doc.length, PREFIX_WINDOW + SUFFIX_WINDOW));
  }
  const head = doc.slice(0, 5000);
  const tail = doc.slice(-3000);
  return `${head}\n\n[...]\n\n${tail}`;
}

function sliceWindow(text: string, from: number, to: number): string {
  return text.slice(Math.max(0, from), Math.min(text.length, to));
}

/**
 * Suffix stays in the current heading. Peek only the next heading *line* so FIM
 * cannot treat a later appendix (e.g. 附录 B 对照卡) as the text to bridge to.
 */
function suffixForInfill(
  doc: string,
  cursor: number,
  documentTask: boolean,
): string {
  if (documentTask) return sliceWindow(doc, cursor, cursor + SUFFIX_WINDOW);
  const after = doc.slice(cursor);
  const next = findNextAtxHeading(after);
  if (!next) return sliceWindow(doc, cursor, cursor + SUFFIX_WINDOW);
  return sliceWindow(doc, cursor, Math.min(cursor + next.end, cursor + SUFFIX_WINDOW));
}

function leakContextAfter(doc: string, cursor: number): string {
  const after = doc.slice(cursor);
  const next = findNextAtxHeading(after);
  const from = next ? cursor + next.end : cursor;
  return sliceWindow(doc, from, from + 2500);
}

function omitBackground(blockKind: BlockKind): boolean {
  return (
    blockKind === 'TokenList' ||
    blockKind === 'WordMid' ||
    blockKind === 'Heading' ||
    blockKind === 'TableRow'
  );
}

function lineIndexAt(text: string, pos: number): { line: number; col: number; lineStart: number; lineEnd: number } {
  const clamped = Math.max(0, Math.min(pos, text.length));
  const lineStart = text.lastIndexOf('\n', clamped - 1) + 1;
  let lineEnd = text.indexOf('\n', clamped);
  if (lineEnd < 0) lineEnd = text.length;
  const line = text.slice(0, lineStart).split('\n').length - 1;
  return { line, col: clamped - lineStart, lineStart, lineEnd };
}

function lineAtFactory(text: string): (i: number) => string {
  const lines = text.split('\n');
  return (i) => lines[i] ?? '';
}

function inferLanguage(meta: PackDocumentMeta | undefined, fenceLanguage: string | null): string {
  if (fenceLanguage) return fenceLanguage;
  if (meta?.languageHint) return meta.languageHint;
  if (meta?.isMarkdown) return 'Markdown';
  const ext = meta?.fileName?.split('.').pop()?.toLowerCase();
  if (ext && ext !== 'txt' && ext !== 'log') return ext;
  return 'plain text';
}

export function buildCompletionPack(doc: string, options: BuildPackOptions): CompletionPack {
  const cursor = Math.max(0, Math.min(options.cursor, doc.length));
  const userInstruction = options.userInstruction?.trim() ?? '';
  const documentTask = isDocumentTaskInstruction(userInstruction);
  const section = currentSectionRange(doc, cursor);
  const localPrefix = doc.slice(section.from, cursor);
  const useLocalSection = !documentTask && localPrefix.trim().length >= 8;
  const prefix = useLocalSection
    ? sliceWindow(localPrefix, localPrefix.length - PREFIX_WINDOW, localPrefix.length)
    : sliceWindow(doc, cursor - PREFIX_WINDOW, cursor);
  const suffix = suffixForInfill(doc, cursor, documentTask);
  const { line, col, lineStart, lineEnd } = lineIndexAt(doc, cursor);
  const linePrefix = doc.slice(lineStart, lineStart + col);
  const fullLine = doc.slice(lineStart, lineEnd);
  const cursorAtEol = lineStart + col >= lineEnd;
  const lineAt = lineAtFactory(doc);
  const previousLine = line > 0 ? lineAt(line - 1) : '';
  let lastNonEmptyBefore = '';
  for (let i = line - 1; i >= 0; i--) {
    if (lineAt(i).trim()) {
      lastNonEmptyBefore = lineAt(i);
      break;
    }
  }
  const fence = fenceStateAt(doc, cursor);
  const inFrontmatter = line < 200 && inFrontmatterAtDocument(line, lineAt);
  const blockKind = refineBlockKind(
    classifyBlock(linePrefix, fullLine, cursorAtEol, fence.inFence, inFrontmatter),
    lastNonEmptyBefore || previousLine,
  );
  const headingPath = options.meta?.isMarkdown === false ? '' : headingPathBeforeCursor(line, lineAt);
  const inferred = inferStyleSuffix(prefix);
  const tokenHint =
    blockKind === 'TokenList' || isBacktickTokenLine(lastNonEmptyBefore) || isBacktickTokenLine(fullLine)
      ? 'The cursor is in a backtick-wrapped keyword list. Continue with short tags in the same `token` format. Do not write prose or a new section.'
      : '';
  const extra = options.extraStyle?.trim() ?? '';
  const styleSuffix = [inferred, tokenHint, extra].filter(Boolean).join('\n');
  const language = inferLanguage(options.meta, fence.inFence ? fence.language : null);
  const tier = options.lengthTier ?? 'medium';
  let tokens = maxTokensFor(blockKind, tier);
  if (documentTask) {
    tokens = Math.max(tokens, 1024);
  }
  if (userInstruction) {
    // Directed asks carry an explicit instruction — never throttle them with
    // the bare-continuation budget. A whole song/article needs headroom:
    // EmptyGap/medium caps at 480 tokens and the server stops mid-line
    // (reported: 第九首 cut inside 主韵脚). 2048 matches the rewrite ceiling.
    tokens = Math.max(tokens, DIRECTED_MIN_TOKENS);
  }
  const backgroundPrefix =
    useLocalSection && section.from > 0 && !omitBackground(blockKind)
      ? sliceWindow(doc, section.from - 400, section.from)
      : '';

  return {
    prefix,
    suffix,
    linePrefix,
    language,
    blockKind,
    headingPath,
    styleSuffix,
    fileHint: formatFileHint(options.meta),
    maxTokens: tokens,
    relatedSnippets: omitBackground(blockKind) ? [] : (options.relatedSnippets ?? []),
    recentReject: options.recentReject ?? false,
    userInstruction,
    outline: options.meta?.outline ?? '',
    documentContext: documentContextForInstruction(doc, userInstruction),
    backgroundPrefix,
    leakContext: documentTask ? '' : leakContextAfter(doc, cursor),
  };
}

export function buildRewritePack(
  doc: string,
  from: number,
  to: number,
  options: Omit<BuildPackOptions, 'cursor'>,
): RewritePack {
  const start = Math.max(0, Math.min(from, to, doc.length));
  const end = Math.max(0, Math.min(Math.max(from, to), doc.length));
  const prefix = sliceWindow(doc, start - SURROUND_WINDOW, start);
  const suffix = sliceWindow(doc, end, end + SURROUND_WINDOW);
  const { line } = lineIndexAt(doc, start);
  const lineAt = lineAtFactory(doc);
  const headingPath = options.meta?.isMarkdown === false ? '' : headingPathBeforeCursor(line, lineAt);
  const selection = doc.slice(start, end);
  const selectionStyle = selection.trim().length >= 6 ? inferStyleSuffix(selection) : '';
  const inferred = selectionStyle || inferStyleSuffix(selection + '\n' + prefix);
  const extra = options.extraStyle?.trim() ?? '';

  return {
    selection,
    prefix,
    suffix,
    headingPath,
    outline: options.meta?.outline ?? '',
    styleSuffix: [inferred, extra].filter(Boolean).join('\n'),
    fileHint: formatFileHint(options.meta),
    language: inferLanguage(options.meta, null),
    userInstruction: options.userInstruction?.trim() ?? '',
  };
}

export function snippetDuplicatesPrefix(snip: string, prefix: string): boolean {
  const tail = prefix.slice(-200).trim();
  const head = snip.trim().slice(0, 120);
  if (tail.length < 8 || head.length < 8) return false;
  return tail.includes(head) || head.includes(tail.slice(-80));
}

export function cacheKeyForPack(pack: CompletionPack): string {
  const tail = pack.prefix.slice(-240);
  const head = pack.suffix.slice(0, 80);
  return `${pack.blockKind}|${pack.userInstruction}|${tail}|${head}`;
}
