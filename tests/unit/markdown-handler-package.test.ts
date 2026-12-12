import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const handlersRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../packages/handlers',
);

describe('markdown handler package layout', () => {
  it('lives at packages/handlers/markdown per architecture plan', () => {
    expect(existsSync(path.join(handlersRoot, 'markdown', 'src', 'MarkdownViewer.svelte'))).toBe(
      true,
    );
    expect(existsSync(path.join(handlersRoot, 'markdown', 'src', 'bridge.ts'))).toBe(true);
    expect(existsSync(path.join(handlersRoot, 'markdown', 'src', 'index.ts'))).toBe(true);
  });
});
