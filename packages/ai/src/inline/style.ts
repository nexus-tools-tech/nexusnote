import { isBacktickTokenLine } from './block-kind';

export function isJapaneseKana(c: string): boolean {
  const code = c.codePointAt(0) ?? 0;
  return (code >= 0x3040 && code <= 0x309f) || (code >= 0x30a0 && code <= 0x30ff);
}

export function isKoreanHangul(c: string): boolean {
  const code = c.codePointAt(0) ?? 0;
  return (
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x3130 && code <= 0x318f)
  );
}

export function isCyrillic(c: string): boolean {
  const code = c.codePointAt(0) ?? 0;
  return code >= 0x0400 && code <= 0x04ff;
}

export function isHanIdeograph(c: string): boolean {
  const code = c.codePointAt(0) ?? 0;
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf);
}

export function isCjk(c: string): boolean {
  return isHanIdeograph(c) || isJapaneseKana(c) || isKoreanHangul(c);
}

function cjkRatio(text: string): number {
  const chars = [...text].filter((c) => /[\p{L}\p{N}]/u.test(c) || isCjk(c));
  if (chars.length === 0) return 0;
  return chars.filter(isCjk).length / chars.length;
}

function sentenceLengths(text: string): number[] {
  const parts = text.split(/[。！？.!?]+/).map((s) => s.trim()).filter(Boolean);
  return parts.map((s) => [...s].length);
}

export function inferStyleSuffix(prefix: string): string {
  const lines = prefix.split('\n');
  const last = [...lines].reverse().find((line) => line.trim()) ?? '';
  if (isBacktickTokenLine(last)) {
    return 'Write in English. Continue the backtick-wrapped keyword list only. Do not write natural language sentences or prose.';
  }

  const sample = lines
    .filter((line) => !/^#{1,6} /.test(line))
    .join('\n')
    .slice(-800);
  if (!sample.trim()) return '';

  const parts: string[] = [];
  const chars = [...sample];
  const totalChars = chars.filter((c) => /[\p{L}\p{N}]/u.test(c) || isCjk(c) || isCyrillic(c)).length;

  const kanaCount = chars.filter(isJapaneseKana).length;
  const hangulCount = chars.filter(isKoreanHangul).length;
  const cyrillicCount = chars.filter(isCyrillic).length;
  const hanCount = chars.filter(isHanIdeograph).length;
  const asciiLetters = (sample.match(/[A-Za-z]/g) ?? []).length;
  const accentedLetters = (sample.match(/[\u00C0-\u024F]/g) ?? []).length;

  if (kanaCount >= 2) {
    parts.push('Write in Japanese. Match PREFIX punctuation and style.');
  } else if (hangulCount >= 2) {
    parts.push('Write in Korean. Match PREFIX punctuation and style.');
  } else if (cyrillicCount >= 4) {
    parts.push('Write in Russian. Match PREFIX punctuation and style.');
  } else if ((totalChars > 0 && hanCount / totalChars > 0.35) || hanCount >= 4) {
    parts.push('Write in Chinese. Match PREFIX punctuation (fullwidth vs halfwidth).');
  } else if (accentedLetters >= 2) {
    parts.push('Write in the surrounding document language. Match PREFIX style and punctuation.');
  } else if (asciiLetters > 12) {
    parts.push('Write in English.');
  }

  const lengths = sentenceLengths(sample);
  if (lengths.length >= 3) {
    const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    if (avg < 18) parts.push('Prefer short sentences.');
    else if (avg > 55) parts.push('Prefer longer, flowing sentences.');
  }

  const sampleLines = sample.split('\n');
  const listLines = sampleLines.filter((l) => /^\s*(?:[-*+]|\d+\.)\s/.test(l)).length;
  if (sampleLines.length > 4 && listLines / sampleLines.length > 0.28) {
    parts.push('The document often uses lists; keep the same marker style when listing.');
  }

  if (/[你您]/.test(sample)) {
    parts.push(sample.includes('您') ? 'Address the reader as 您 when needed.' : 'Address the reader as 你 when needed.');
  }

  const headingLines = sampleLines.filter((l) => /^#{1,6}\s/.test(l)).length;
  if (headingLines >= 2) {
    parts.push('Keep Markdown heading / list / emphasis conventions already used in PREFIX.');
  }

  return parts.join(' ');
}
