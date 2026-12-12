function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computeSimpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export type MermaidExportRenderer = (code: string) => Promise<string | null>;

export interface ExportPreprocessOptions {
  mermaidRenderer?: MermaidExportRenderer;
}

/**
 * Client-side export preprocessing for syntax that comrak does not render
 * the same way as the editor (mermaid SVG, citations, Pandoc Div).
 */
export async function preprocessMarkdownForExport(
  content: string,
  options?: ExportPreprocessOptions,
): Promise<string> {
  let result = convertGridTablesToGfm(content);
  result = await wrapMermaidBlocksForExport(result, options?.mermaidRenderer);
  result = convertPandocDivsToHtml(result);
  result = wrapCitationKeysForExport(result);
  return result;
}

function convertGridTablesToGfm(content: string): string {
  const lines = content.split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (/^\+[-=+]+\+$/.test(trimmed)) {
      const block: string[] = [];
      while (i < lines.length) {
        const t = lines[i]!.trim();
        if (!t) break;
        if (!/^[+|].*[+|]$/.test(t) && !/^\+[-=+]+\+$/.test(t)) break;
        block.push(lines[i]!);
        i++;
      }
      const gfm = gridBlockToGfm(block);
      out.push(...(gfm ?? block));
      continue;
    }
    out.push(lines[i]!);
    i++;
  }
  return out.join('\n');
}

function gridBlockToGfm(block: string[]): string[] | null {
  const rows: string[][] = [];
  for (const line of block) {
    const t = line.trim();
    if (/^\+[-=+]+\+$/.test(t)) continue;
    if (!t.startsWith('|')) continue;
    const cells = t
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length) rows.push(cells);
  }
  if (rows.length < 2) return null;
  const header = rows[0]!;
  const sep = header.map(() => '---');
  const body = rows.slice(1);
  return [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ];
}

async function wrapMermaidBlocksForExport(
  content: string,
  renderer?: MermaidExportRenderer,
): Promise<string> {
  const re = /```mermaid[ \t]*\r?\n([\s\S]*?)```/gi;
  const matches = [...content.matchAll(re)];
  if (matches.length === 0) return content;

  let result = content;
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i];
    const body = (match[1] ?? '').trim();
    let replacement = `<div class="mermaid-export-block"><pre class="mermaid">${escapeHtml(body)}</pre></div>\n`;
    if (renderer) {
      try {
        const svg = await renderer(body);
        if (svg && /<svg[\s>]/i.test(svg)) {
          replacement = `<div class="mermaid-export-block">${svg}</div>\n`;
        }
      } catch {
        /* keep pre.mermaid fallback */
      }
    }
    const start = match.index ?? 0;
    result = result.slice(0, start) + replacement + result.slice(start + match[0].length);
  }
  return result;
}

function convertPandocDivsToHtml(content: string): string {
  return content.replace(
    /^(:{3,})[ \t]*([^\n]*)\r?\n([\s\S]*?)^:{3,}[ \t]*$/gm,
    (_match, _fence: string, attrLine: string, body: string) => {
      const trimmedAttr = attrLine.trim();
      const classes = ['pandoc-div'];
      let id = '';
      if (trimmedAttr.startsWith('{') && trimmedAttr.endsWith('}')) {
        const inner = trimmedAttr.slice(1, -1);
        for (const tok of inner.split(/\s+/)) {
          if (tok.startsWith('#')) id = tok.slice(1);
          else if (tok.startsWith('.')) classes.push(tok.slice(1));
        }
      } else if (trimmedAttr) {
        classes.push(trimmedAttr.replace(/^\./, ''));
      }
      const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
      return `<div class="${escapeHtml(classes.join(' '))}"${idAttr}>\n${body}\n</div>`;
    },
  );
}

function wrapCitationKeysForExport(content: string): string {
  let result = content.replace(
    /\[((?:[-\s]*@[\w\-:]+(?:\s*;\s*)?)+)\]/g,
    (_m, inner: string) => `<span class="citation-group">[${inner}]</span>`,
  );
  result = result.replace(/(?<![\w@])@([\w\-:]+)/g, '<span class="citation-key">@$1</span>');
  return result;
}

/** Stable hash for mermaid export cache keys. */
export function mermaidExportContentHash(code: string): string {
  return computeSimpleHash(code);
}
