// Generate a 10MB markdown benchmark fixture
const fs = require('fs');
const path = require('path');

const targetPath = path.resolve(__dirname, '../tests/golden/large-10mb.md');

const tmpl = [
  '# Section N: Large Document Benchmark\n',
  '\n',
  'This paragraph has **bold**, *italic*, and `code` for realistic content.\n',
  'The quick brown fox jumps over the lazy dog. 中文测试段落。\n',
  '\n',
  '## Subsection N.1: Code\n',
  '\n',
  '```typescript\n',
  'interface Config {\n',
  '  id: number;\n',
  '  title: string;\n',
  '  enabled: boolean;\n',
  '}\n',
  'function make(n: number): Config {\n',
  '  return { id: n, title: `Section ${n}`, enabled: n % 2 === 0 };\n',
  '}\n',
  '```\n',
  '\n',
  '## Subsection N.2: Table\n',
  '\n',
  '| Feature | Status | Priority | Notes |\n',
  '|---------|--------|----------|-------|\n',
  '| Virtual Scrolling | Done | P0 | BlockHeightCache |\n',
  '| Lazy Widgets | Done | P0 | IntersectionObserver |\n',
  '| FTS Index | Partial | P1 | Incremental pending |\n',
  '| KaTeX Worker | Done | P0 | Web Worker |\n',
  '\n',
  '## Subsection N.3: Blockquote\n',
  '\n',
  '> This is a blockquote with **bold** and [link](https://example.com).\n',
  '>\n',
  '> - List item one\n',
  '> - List item two with `code`\n',
  '\n',
  '## Subsection N.4: Math\n',
  '\n',
  'Inline: $E = mc^2$\n',
  '\n',
  '$$\n',
  '\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}\n',
  '$$\n',
  '\n',
  '## Subsection N.5: Tasks\n',
  '\n',
  '- [x] Completed task\n',
  '- [ ] Pending task A\n',
  '- [ ] Pending task B\n',
  '- [x] Verified task\n',
  '\n',
  '```python\n',
  'def fib(n):\n',
  '    if n <= 1: return n\n',
  '    return fib(n-1) + fib(n-2)\n',
  '```\n',
  '\n',
  '---\n',
  '\n',
].join('');

const header = [
  '# NexusNote 10MB Benchmark Fixture\n',
  '\n',
  '> Auto-generated for large document performance testing.\n',
  '> Product doc §9: 10MB 首屏可编辑\n',
  '\n',
  '---\n',
  '\n',
].join('');

const fd = fs.openSync(targetPath, 'w');
fs.writeSync(fd, header);
let n = 0;
let written = Buffer.byteLength(header, 'utf8');
const targetSize = 10 * 1024 * 1024;

while (written < targetSize) {
  n++;
  const chunk = tmpl.replace(/N/g, String(n));
  fs.writeSync(fd, chunk);
  written += Buffer.byteLength(chunk, 'utf8');
}

fs.closeSync(fd);
const sizeMB = (written / (1024 * 1024)).toFixed(2);
console.log(`Generated large-10mb.md: ${sizeMB}MB, ${n} sections`);
