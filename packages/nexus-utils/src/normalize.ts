/**
 * Document text normalization — strip characters that break Markdown tokenization.
 */

/** Zero-width and other invisible format chars common in pasted WeChat/Word content. */
const INVISIBLE_CHARS_RE = /[\u200B\u200C\u200D\uFEFF\u00AD\u2060]/g;
const INVISIBLE_CHARS_TEST_RE = /[\u200B\u200C\u200D\uFEFF\u00AD\u2060]/;

export function stripInvisibleCharacters(text: string): string {
  return text.replace(INVISIBLE_CHARS_RE, '');
}

/** Normalize line endings and strip invisible characters that break GFM parsing. */
export function normalizeDocumentText(text: string): string {
  return stripInvisibleCharacters(text).replace(/\r\n/g, '\n');
}

export function containsInvisibleCharacters(text: string): boolean {
  return INVISIBLE_CHARS_TEST_RE.test(text);
}

/** Whitespace after ATX heading marks (includes zero-width spaces). */
export const MARKDOWN_PREFIX_SPACE_RE = /^[\s\u200B\u200C\u200D\uFEFF\u2060]+/;
