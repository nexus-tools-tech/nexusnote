import { describe, expect, it, vi } from 'vitest';
import { buildRewritePack } from '../../src/inline/pack';
import type { AiPreferences } from '../../src/types';

vi.mock('../../src/llm-client', () => ({
  streamChat: async function* () {
    yield 'Hello ';
    yield 'streaming ';
    yield 'world';
  },
}));

const { streamRewriteChunks } = await import('../../src/inline/stream');

describe('streamRewriteChunks', () => {
  it('yields raw markdown chunks progressively from the chat transport', async () => {
    const prefs = {} as AiPreferences;
    const pack = buildRewritePack('one two three', 0, 3, {
      userInstruction: 'rewrite',
    });
    const chunks: string[] = [];
    for await (const chunk of streamRewriteChunks(pack, prefs, 'test-model', undefined)) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['Hello ', 'streaming ', 'world']);
    expect(chunks.join('')).toBe('Hello streaming world');
  });
});
