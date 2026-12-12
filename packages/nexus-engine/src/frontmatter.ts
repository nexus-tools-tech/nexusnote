/**
 * YAML frontmatter splitting — byte-preserving.
 *
 * Crepe/Milkdown has no frontmatter node; feeding YAML through the editor
 * would mangle it. nexus-engine therefore splits the frontmatter off before
 * mount and re-attaches it verbatim on every readback / change emission.
 */

const FRONTMATTER_SPLIT_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

export interface SplitDocument {
  /** Raw frontmatter block including the opening/closing `---` lines ('' when absent). */
  yaml: string;
  /** Document body without the frontmatter block. */
  body: string;
}

export function splitFrontmatter(text: string): SplitDocument {
  if (!text.startsWith('---')) return { yaml: '', body: text };
  const match = FRONTMATTER_SPLIT_RE.exec(text);
  if (!match) return { yaml: '', body: text };
  return {
    yaml: text.slice(0, match[0].length),
    body: text.slice(match[0].length),
  };
}

/** Re-attach a raw frontmatter block to a serialized body. */
export function joinFrontmatter(yaml: string, body: string): string {
  return yaml + body;
}