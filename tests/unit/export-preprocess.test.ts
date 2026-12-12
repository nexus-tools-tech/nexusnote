import { describe, it, expect } from 'vitest';
import { preprocessMarkdownForExport } from '@nexus-note/nexus-utils';

const GRID = `+--------+--------+
| Name   | Role   |
+========+========+
| Ada    | Lead   |
+--------+--------+
`;

describe('preprocessMarkdownForExport', () => {
  it('converts grid tables with serializeGFMTable not grid borders', async () => {
    const out = await preprocessMarkdownForExport(GRID);
    expect(out).toContain('| Name | Role |');
    expect(out).toContain('| --- | --- |');
    expect(out).not.toContain('+========+');
    expect(out).not.toMatch(/^\+[-=]+\+/m);
  });

  it('converts Pandoc Div fences to HTML wrappers (inner Markdown left for comrak)', async () => {
    const md = `::: {.warning #note}
> quoted

| a | b |
| --- | --- |
| 1 | 2 |
:::
`;
    const out = await preprocessMarkdownForExport(md);
    expect(out).toContain('<div class="pandoc-div warning"');
    expect(out).toContain('id="note"');
    expect(out).toContain('> quoted');
    expect(out).toContain('| a | b |');
    expect(out).not.toMatch(/^:::/m);
  });

  it('falls back to pre.mermaid when no renderer is provided', async () => {
    const md = '```mermaid\ngraph TD; A-->B;\n```';
    const out = await preprocessMarkdownForExport(md);
    expect(out).toContain('<pre class="mermaid">');
    expect(out).toContain('graph TD; A--&gt;B;');
    expect(out).not.toContain('cdn.jsdelivr');
  });

  it('embeds mermaid SVG when the renderer returns one', async () => {
    const md = '```mermaid\ngraph TD; A-->B;\n```';
    const out = await preprocessMarkdownForExport(md, {
      mermaidRenderer: async () => '<svg class="mermaid-svg"><g></g></svg>',
    });
    expect(out).toContain('<svg class="mermaid-svg">');
    expect(out).not.toContain('<pre class="mermaid">');
  });
});
