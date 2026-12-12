/**
 * Post-process infill / rewrite model output (ported from Photonix infill_postprocess).
 */

import { isBacktickTokenLine, lineMarker, type BlockKind } from './block-kind';

export function postprocessInfill(
  raw: string,
  prefix: string,
  suffix: string,
  blockKind: BlockKind,
  linePrefix: string,
  options?: {
    clipToBlock?: boolean;
    inheritMarker?: boolean;
    directed?: boolean;
    leakContext?: string;
    /** Optional sink: receives per-stage lengths + the drop reason (if any). */
    trace?: string[];
  },
): string | null {
  const clipToBlock = options?.clipToBlock ?? true;
  const inheritMarker = options?.inheritMarker ?? true;
  const directed = options?.directed ?? false;
  const trace = options?.trace;
  const len = (s: string): number => [...s].length;
  const note = (s: string): void => {
    trace?.push(s);
  };
  const drop = (reason: string): null => {
    note(`null:${reason}`);
    return null;
  };
  let text = stripMeta(raw);
  note(`meta:${len(text)}`);
  if (!text) return drop('strip-meta-empty');
  text = stripPrefixOverlap(text, prefix);
  note(`prefix:${len(text)}`);
  if (!directed) text = stripLeadingEchoedSentences(text, prefix);
  note(`echo:${len(text)}`);
  text = stripSuffixOverlap(text, suffix);
  note(`suffix:${len(text)}`);
  text = stripLeadingBreaks(text, blockKind);
  if (!directed) {
    // Cut a regurgitated following-section tail BEFORE clipAtBlockBoundary:
    // clip joins paragraphs (eating the \n\n the needle needs), so cutting
    // after clip can never match and the whole result dies downstream in
    // resumesForeignContext instead.
    text = cutRegurgitatedTail(text, suffix);
    note(`cut:${len(text)}`);
    if (!text) return drop('cut-empty');
  }
  if (!directed && clipToBlock) text = clipAtBlockBoundary(text, blockKind);
  note(`clip:${len(text)}`);
  if (!directed && inheritMarker) text = inheritLineMarker(text, linePrefix);
  text = text.replace(/[\n\r]+$/, '');
  if (!text) return drop('trim-empty');
  if (!directed && blockKind === 'TokenList' && tokenListLooksLikeProse(text)) {
    return drop('token-prose');
  }
  if (!directed && completionRepeatsPrefix(text, prefix)) return drop('repeat');
  if (!directed && overlapsSuffixHeavily(text, suffix)) return drop('suffix-heavy');
  if (!directed && languageJump(text, prefix)) return drop('lang');
  if (!directed && resumesForeignContext(text, prefix, options?.leakContext ?? '')) {
    return drop('foreign');
  }
  note(`ok:${len(text)}`);
  return text;
}

export function fallbackInfill(raw: string, prefix: string, suffix: string): string | null {
  let text = stripMeta(raw);
  if (!text) return null;
  text = stripPrefixOverlap(text, prefix);
  text = stripLeadingEchoedSentences(text, prefix);
  text = stripSuffixOverlap(text, suffix);
  text = text.replace(/[\n\r]+$/, '');
  if (!text.trim()) return null;
  if (completionRepeatsPrefix(text, prefix)) return null;
  return text;
}

/** Prefer processed infill; never restore a language-jumped fallback. */
export function chooseInfillResult(
  processed: string | null,
  raw: string,
  prefix: string,
  suffix: string,
  directed = false,
  blockKind?: BlockKind,
  leakContext = '',
): string | null {
  if (processed) return processed;
  const stripped = stripMeta(raw);
  if (!directed && languageJump(stripped, prefix)) return null;
  if (!directed && blockKind === 'TokenList' && tokenListLooksLikeProse(stripped)) return null;
  if (!directed && resumesForeignContext(stripped, prefix, leakContext)) return null;
  return fallbackInfill(raw, prefix, suffix);
}

export function postprocessRewrite(raw: string): string {
  return stripMeta(raw).replace(/[\n\r]+$/, '');
}

/** Streaming preview: overlap/meta only — no block clip, language-jump, or repeat drop. */
export function postprocessInfillPartial(
  raw: string,
  prefix: string,
  suffix: string,
  blockKind: BlockKind,
  linePrefix: string,
  options?: { inheritMarker?: boolean; directed?: boolean; leakContext?: string },
): string {
  const inheritMarker = options?.inheritMarker ?? true;
  const directed = options?.directed ?? false;
  let text = stripMeta(raw);
  if (!text) return '';
  text = stripPrefixOverlap(text, prefix);
  if (!directed) text = stripLeadingEchoedSentences(text, prefix);
  text = stripSuffixOverlap(text, suffix);
  text = stripLeadingBreaks(text, blockKind);
  if (!directed && inheritMarker) text = inheritLineMarker(text, linePrefix);
  text = text.replace(/[\n\r]+$/, '');
  if (
    !directed &&
    (languageJump(text, prefix) ||
      (blockKind === 'TokenList' && tokenListLooksLikeProse(text)) ||
      resumesForeignContext(text, prefix, options?.leakContext ?? ''))
  ) {
    return '';
  }
  return text;
}

export function stripMeta(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('```')) {
    const end = s.lastIndexOf('```');
    if (end > 3) s = s.slice(3, end).trim();
    const firstNl = s.indexOf('\n');
    if (firstNl > 0 && firstNl < 24 && /^[A-Za-z0-9_+-]+$/.test(s.slice(0, firstNl).trim())) {
      s = s.slice(firstNl + 1).trim();
    }
  }
  const phrases = ['续写如下', '以下是续写', '改写如下', '修改后：', 'Sure,', 'Certainly,', 'Here is', "Here's"];
  for (const phrase of phrases) {
    if (s.startsWith(phrase)) {
      s = s.slice(phrase.length).replace(/^[:：，, ]+/, '');
    }
  }
  return s;
}

function stripPrefixOverlap(text: string, prefix: string): string {
  if (!prefix || !text) return text;
  const prefixTail = [...prefix].slice(-200).join('');
  const textChars = [...text];
  const tailChars = [...prefixTail];
  const max = Math.min(tailChars.length, textChars.length);
  for (let overlap = max; overlap >= 1; overlap--) {
    const a = tailChars.slice(tailChars.length - overlap).join('');
    const b = textChars.slice(0, overlap).join('');
    if (a === b) return textChars.slice(overlap).join('');
  }
  return text;
}

function stripSuffixOverlap(text: string, suffix: string): string {
  if (!suffix || !text) return text;
  const suffixHead = [...suffix].slice(0, 80).join('');
  const textChars = [...text];
  const headChars = [...suffixHead];
  const max = Math.min(headChars.length, textChars.length);
  for (let overlap = max; overlap >= 1; overlap--) {
    const a = textChars.slice(textChars.length - overlap).join('');
    const b = headChars.slice(0, overlap).join('');
    if (a === b) return textChars.slice(0, textChars.length - overlap).join('');
  }
  return text;
}

function stripLeadingBreaks(text: string, blockKind: BlockKind): string {
  if (blockKind === 'EmptyGap' || blockKind === 'ParagraphEnd' || blockKind === 'Sentence') {
    return text.replace(/^[\n\r]+/, '');
  }
  return text;
}

export function completionRepeatsPrefix(text: string, prefix: string): boolean {
  const t = text.trim();
  if (!t || !prefix) return false;
  const n = [...t].length;
  const tail = prefixTail(prefix, 500);
  if (n >= 6 && tail.includes(t)) return true;
  const compactT = t.replace(/\s+/g, '');
  const compactP = tail.replace(/\s+/g, '');
  if ([...compactT].length >= 6 && compactP.includes(compactT)) return true;
  const head = [...t].slice(0, 40).join('');
  if ([...head].length >= 12 && tail.includes(head)) return true;
  return false;
}

function prefixTail(prefix: string, maxChars: number): string {
  return [...prefix].slice(-maxChars).join('');
}

function stripLeadingEchoedSentences(text: string, prefix: string): string {
  if (!prefix || !text) return text;
  const tail = prefixTail(prefix, 500);
  const compactPrefix = tail.replace(/\s+/g, '');
  let out = text;
  for (let i = 0; i < 12; i++) {
    const len = firstSentenceLen(out);
    if (len === 0) break;
    const sentence = out.slice(0, len).trim();
    if ([...sentence].length < 6) break;
    const compactS = sentence.replace(/\s+/g, '');
    if (tail.includes(sentence) || compactPrefix.includes(compactS)) {
      out = out.slice(len).trimStart();
      continue;
    }
    break;
  }
  return out;
}

function firstSentenceLen(text: string): number {
  const t = text.trimStart();
  const lead = text.length - t.length;
  for (const match of t.matchAll(/[。！？!?\n.]/g)) {
    const i = match.index ?? 0;
    const ch = match[0];
    if (ch === '.') {
      const after = i + 1;
      const rest = t.slice(after);
      if (!rest || /^\s/.test(rest)) return lead + after;
      continue;
    }
    return lead + i + ch.length;
  }
  return 0;
}

function countSentences(text: string): number {
  const n = (text.match(/[。！？!?]/g) ?? []).length;
  let dots = 0;
  for (const match of text.matchAll(/\./g)) {
    const i = match.index ?? 0;
    const after = i + 1;
    if (after >= text.length || /^[\s"”]/.test(text.slice(after))) dots += 1;
  }
  const total = n + dots;
  if (total === 0 && text.trim()) return 1;
  return total;
}

function clipUntilSentences(text: string, minSentences: number, joinBlankLines: boolean): string {
  if (!joinBlankLines) {
    return (text.split('\n\n')[0] ?? text).replace(/[\n\r]+$/, '');
  }
  // Accumulate whole \n\n-separated blocks until the sentence quota is met,
  // preserving blank lines between kept blocks. NEVER space-join blocks:
  // joining destroyed the heading/metadata/lyrics structure (observed: a
  // 32-line song collapsed into one flowing paragraph because CJK lyrics
  // carry almost no 。！？ terminators, so the quota never tripped).
  const chunks = text
    .split('\n\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (chunks.length === 0) return '';
  const kept: string[] = [];
  for (const chunk of chunks) {
    kept.push(chunk);
    if (countSentences(kept.join('\n\n')) >= minSentences) break;
  }
  return kept.join('\n\n').replace(/[\n\r]+$/, '');
}

function clipAtHeading(text: string): string {
  const match = text.match(/\n#{1,6} /);
  if (match?.index != null && match.index > 0) return text.slice(0, match.index);
  return text;
}

function clipAtBlockBoundary(text: string, blockKind: BlockKind): string {
  switch (blockKind) {
    case 'WordMid':
      return text.includes('\n') ? text.slice(0, text.indexOf('\n')) : text;
    case 'Heading':
      return (text.split('\n')[0] ?? text).trim();
    case 'TableRow':
    case 'TokenList':
      return clipAtHeading((text.split('\n')[0] ?? text));
    case 'EmptyGap':
      return clipAtHeading(clipUntilSentences(text, 4, true));
    case 'ParagraphEnd':
    case 'Quote':
      return clipAtHeading(clipUntilSentences(text, 3, true));
    case 'Sentence':
      return clipUntilSentences(text, 2, false);
    case 'Fence':
      return text;
    default:
      return clipAtHeading(text.includes('\n\n') ? (text.split('\n\n')[0] ?? text) : text);
  }
}

function inheritLineMarker(text: string, linePrefix: string): string {
  const marker = lineMarker(linePrefix);
  if (!marker) return text;
  if (text.startsWith(marker)) return text;
  if (
    marker === '- ' ||
    marker === '* ' ||
    marker === '+ ' ||
    marker === '> ' ||
    /^[-*+]\s+\[[xX ]\]\s$/.test(marker)
  ) {
    if (!/^[-*+>]/.test(text)) return marker + text;
  }
  return text;
}

function overlapsSuffixHeavily(text: string, suffix: string): boolean {
  if (!suffix.trim()) return false;
  const head = [...suffix].slice(0, 40).join('');
  if (head.length < 4) return false;
  return text.includes(head.trim());
}

/** Cut a regurgitated following-section tail, keeping the novel head. */
function cutRegurgitatedTail(text: string, suffix: string): string {
  const head = [...suffix].slice(0, 40).join('').trim();
  if (head.length < 4) return text;
  const idx = text.indexOf(head);
  if (idx < 0) return text;
  return text.slice(0, idx).replace(/[\n\r]+$/, '');
}

export function languageJump(text: string, prefix: string): boolean {
  const prefixSample = languageSampleFromPrefix(prefix);
  const ctx = prefixSample + text;
  if ([...ctx].length < 8) return false;
  // Fail open when the prefix carries no language signal at all (empty or
  // punctuation-only, e.g. a cursor mapped to offset 0): with an empty
  // prefix EVERY CJK output tripped the second branch below (observed: bare
  // Ctrl+Space at a mapped offset 0 nulled 21 CJK chars). A short but real
  // sample (even a few CJK chars) still judges fine via ratios.
  if (![...prefixSample].some((c) => /[\p{L}\p{N}]/u.test(c))) return false;

  const cjkRatio = (s: string): number => {
    const chars = [...s].filter((c) => /[\p{L}\p{N}]/u.test(c) || isCjk(c));
    if (chars.length === 0) return 0;
    return chars.filter(isCjk).length / chars.length;
  };
  const isCjk = (c: string): boolean => {
    const code = c.codePointAt(0) ?? 0;
    return (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    );
  };

  const isCyrillic = (c: string): boolean => {
    const code = c.codePointAt(0) ?? 0;
    return code >= 0x0400 && code <= 0x04ff;
  };

  const cyrillicRatio = (s: string): number => {
    const chars = [...s].filter((c) => /[\p{L}\p{N}]/u.test(c) || isCjk(c) || isCyrillic(c));
    if (chars.length === 0) return 0;
    return chars.filter(isCyrillic).length / chars.length;
  };

  const prefixRatio = cjkRatio(prefixSample);
  const textRatio = cjkRatio(text);
  const prefixCyr = cyrillicRatio(prefixSample);
  const textCyr = cyrillicRatio(text);
  const asciiLetters = (text.match(/[A-Za-z]/g) ?? []).length;
  const cjkCount = [...text].filter(isCjk).length;
  if (prefixRatio > 0.35 && textRatio < 0.05 && asciiLetters > 12) return true;
  if (prefixRatio < 0.05 && prefixCyr < 0.05 && textRatio > 0.35 && cjkCount > 4) return true;
  if (prefixCyr > 0.35 && textCyr < 0.05 && asciiLetters > 12) return true;
  return false;
}

function languageSampleFromPrefix(prefix: string): string {
  const last = [...prefix.split('\n')].reverse().find((line) => line.trim()) ?? '';
  if (isBacktickTokenLine(last)) return last;
  return [...prefix].slice(-120).join('');
}

function tokenListLooksLikeProse(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/[。！？]/.test(t)) return true;
  if (!t.includes('`') && (t.match(/[.!?]/g) ?? []).length >= 2) return true;
  return false;
}

/**
 * True when `text` SUBSTANTIALLY copies later/earlier sections not in PREFIX.
 * Measured as the fraction of text positions covered by foreign-only ngrams:
 * scattered shared idioms (inevitable in template-structured docs — song
 * metadata labels, comparison-table vocabulary) cover a few percent and must
 * never nuke a whole completion, while a verbatim resumed section covers
 * nearly everything. Observed: three 700-char generations nulled on sparse
 * template-vocabulary matches against a 14-char tail.
 */
const FOREIGN_COVERAGE = 0.25;

export function resumesForeignContext(text: string, localPrefix: string, foreign: string): boolean {
  if (!text.trim() || !foreign.trim()) return false;
  const compact = (s: string) => s.replace(/\s+/g, '');
  const t = compact(text);
  const local = compact(localPrefix);
  const f = compact(foreign);
  const n = /[\u4e00-\u9fff]/.test(t) ? 8 : 16;
  if (t.length < n || f.length < n) return false;
  const covered = new Array<boolean>(t.length).fill(false);
  for (let i = 0; i <= t.length - n; i++) {
    const gram = t.slice(i, i + n);
    if (local.includes(gram)) continue;
    if (!f.includes(gram)) continue;
    for (let j = i; j < i + n; j++) covered[j] = true;
  }
  let hit = 0;
  for (let j = 0; j < covered.length; j++) if (covered[j]) hit += 1;
  return hit / t.length >= FOREIGN_COVERAGE;
}
