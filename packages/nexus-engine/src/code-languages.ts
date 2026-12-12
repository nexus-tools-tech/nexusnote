/**
 * Code-fence language suggestions over @codemirror/language-data
 * (MarkText CodeBlockLanguageSelector parity: fuzzy search by name/alias).
 * Pinned entries (previewable / plain) always resolve even when absent
 * from the data pack (e.g. mermaid).
 */

import { languages } from '@codemirror/language-data';

/** Always-offered entries: preview channels + plain text. */
export const PINNED_LANGUAGES = ['', 'mermaid', 'LaTeX', 'plaintext'] as const;

/** Max suggestions returned per query. */
export const LANGUAGE_SUGGESTION_LIMIT = 12;

/**
 * Ranked language names for `query` (case-insensitive substring over
 * name + aliases; prefix matches first). Empty query returns the pinned
 * set plus a stable head of the pack.
 */
export function searchCodeLanguages(query: string, limit = LANGUAGE_SUGGESTION_LIMIT): string[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  // NOTE: '' (plain text) is a valid pinned entry — only nullish is skipped.
  const push = (name: string) => {
    if (name == null || seen.has(name)) return;
    seen.add(name);
    if (out.length < limit) out.push(name);
  };
  if (!q) {
    for (const name of PINNED_LANGUAGES) push(name);
    for (const lang of languages) {
      if (out.length >= limit) break;
      push(lang.name);
    }
    return out;
  }
  const starts: string[] = [];
  const contains: string[] = [];
  const pushUnique = (arr: string[], name: string) => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    arr.push(name);
  };
  for (const name of PINNED_LANGUAGES) {
    if (name === '') continue;
    const low = name.toLowerCase();
    if (low.startsWith(q)) pushUnique(starts, name);
    else if (low.includes(q)) pushUnique(contains, name);
  }
  for (const lang of languages) {
    const names = [lang.name, ...(lang.alias ?? [])];
    let best: 'start' | 'in' | null = null;
    for (const n of names) {
      const low = (n ?? '').toLowerCase();
      if (!low) continue;
      if (low.startsWith(q)) {
        best = 'start';
        break;
      }
      if (low.includes(q)) best = 'in';
    }
    if (best === 'start') pushUnique(starts, lang.name);
    else if (best === 'in') pushUnique(contains, lang.name);
  }
  for (const name of [...starts, ...contains]) {
    if (out.length >= limit) break;
    out.push(name);
  }
  return out;
}
