/**
 * Frontmatter (YAML metadata) extraction — regex-based, no Lezer dependency.
 */

export interface Frontmatter {
  tags: string[];
  title?: string;
  date?: string;
  author?: string | Record<string, unknown>;
  [key: string]: unknown;
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * Extract frontmatter from raw Markdown text.
 */
export function extractFrontmatter(text: string): Frontmatter | null {
  if (!text.startsWith('---')) return null;
  const match = FRONTMATTER_RE.exec(text);
  if (!match) return null;
  const yaml = match[1]?.trim() ?? '';
  if (!yaml) return null;
  return parseYaml(yaml);
}

/**
 * Remove the frontmatter block from Markdown text, returning the body.
 */
export function stripFrontmatter(text: string): string {
  if (!text.startsWith('---')) return text;
  const match = FRONTMATTER_RE.exec(text);
  if (!match) return text;
  return text.slice(match[0].length);
}

function parseInlineYamlValue(raw: string): unknown {
  const v = raw.trim().replace(/^["']|["']$/g, '');
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null' || v === '~') return null;
  if (/^-?\d+$/.test(v)) return Number(v);
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(/,\s*/).map((item) => parseInlineYamlValue(item));
  }
  if (v.startsWith('{') && v.endsWith('}')) {
    const inner = v.slice(1, -1).trim();
    const obj: Record<string, unknown> = {};
    if (!inner) return obj;
    for (const part of inner.split(/,\s*/)) {
      const eq = part.indexOf(':');
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim();
      obj[k] = parseInlineYamlValue(part.slice(eq + 1));
    }
    return obj;
  }
  return v;
}

function parseYamlBlock(lines: string[], start: number, baseIndent: number): [unknown, number] {
  const obj: Record<string, unknown> = {};
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const indent = line.search(/\S/);
    if (indent < baseIndent) break;
    if (indent > baseIndent) {
      i++;
      continue;
    }
    const kv = line.slice(baseIndent).match(/^([\w.-]+):\s*(.*)$/);
    if (!kv) break;
    const key = kv[1];
    const rawValue = kv[2].trim();
    if (rawValue === '' || rawValue === '|' || rawValue === '>') {
      const nested: Record<string, unknown> = {};
      i++;
      while (i < lines.length) {
        const next = lines[i];
        if (!next.trim()) {
          i++;
          continue;
        }
        const nextIndent = next.search(/\S/);
        if (nextIndent <= baseIndent) break;
        const nestedKv = next.slice(baseIndent + 2).match(/^([\w.-]+):\s*(.*)$/);
        if (!nestedKv) break;
        nested[nestedKv[1]] = parseInlineYamlValue(nestedKv[2]);
        i++;
      }
      obj[key] = nested;
      continue;
    }
    if (rawValue.startsWith('- ')) {
      const items: unknown[] = [parseInlineYamlValue(rawValue.slice(2))];
      i++;
      while (i < lines.length) {
        const next = lines[i];
        const item = next.slice(baseIndent).match(/^-\s+(.*)$/);
        if (!item) break;
        items.push(parseInlineYamlValue(item[1]));
        i++;
      }
      obj[key] = items;
      continue;
    }
    obj[key] = parseInlineYamlValue(rawValue);
    i++;
  }
  return [obj, i];
}

function parseYaml(yaml: string): Frontmatter {
  const result: Frontmatter = { tags: [] };
  const lines = yaml.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      i++;
      continue;
    }

    const kv = line.match(/^(\w[\w.-]*):\s*(.*)$/);
    if (!kv) {
      i++;
      continue;
    }

    const key = kv[1];
    const rawValue = kv[2].trim();
    const parentIndent = line.search(/\S/);

    if (rawValue === '' && i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
      const nextIndent = lines[i + 1].search(/\S/);
      if (nextIndent > parentIndent) {
        const [nested, nextIndex] = parseYamlBlock(lines, i + 1, nextIndent);
        result[key] = nested;
        i = nextIndex;
        continue;
      }
    }

    if (rawValue === '|' || rawValue === '>') {
      const blockLines: string[] = [];
      i++;
      while (i < lines.length) {
        const next = lines[i];
        if (/^\w[\w.-]*:\s*/.test(next) && !/^\s+/.test(next)) break;
        if (next.trim() === '' && i + 1 < lines.length && /^\w[\w.-]*:\s*/.test(lines[i + 1])) {
          break;
        }
        const cont = next.replace(/^\s{2,}/, '');
        blockLines.push(cont);
        i++;
      }
      assignYamlValue(result, key, blockLines.join('\n').trim());
      continue;
    }

    if (rawValue === '') {
      result[key] = '';
      i++;
      continue;
    }

    if (rawValue.startsWith('{') || rawValue.startsWith('[')) {
      result[key] = parseInlineYamlValue(rawValue);
      i++;
      continue;
    }

    assignYamlValue(result, key, rawValue.replace(/^["']|["']$/g, ''));
    i++;
  }

  return result;
}

function assignYamlValue(result: Frontmatter, key: string, rawValue: string): void {
  if (key === 'tags') {
    let tagStr = rawValue;
    if (tagStr.startsWith('[') && tagStr.endsWith(']')) {
      tagStr = tagStr.slice(1, -1);
    }
    result.tags = tagStr
      .split(/[,;]/)
      .map((t) => t.trim().replace(/"/g, '').replace(/'/g, ''))
      .filter(Boolean);
  } else if (key === 'title' || key === 'date' || key === 'author') {
    result[key] = rawValue;
  } else {
    result[key] = rawValue;
  }
}
