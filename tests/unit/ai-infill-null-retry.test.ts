import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { buildCompletionPack, streamInfill } from '@nexus-note/ai';
import { streamChat } from '../../packages/ai/src/llm-client';

vi.mock('../../packages/ai/src/llm-client', () => ({
  streamChat: vi.fn(),
}));

const mockedStreamChat = streamChat as unknown as Mock;

function stubRaw(raw: string) {
  mockedStreamChat.mockImplementationOnce(async function* () {
    yield raw;
  });
}

const PREFS = { completionLength: 'medium' } as never;

function emptyGapPack() {
  const doc = '前文总结。\n\n';
  return buildCompletionPack(doc, {
    cursor: doc.length,
    lengthTier: 'medium',
    userInstruction: '',
    relatedSnippets: [],
    recentReject: false,
    extraStyle: '',
    meta: { fileName: 'n.md', isMarkdown: true },
  });
}

describe('streamInfill null-retry', () => {
  beforeEach(() => {
    mockedStreamChat.mockReset();
  });

  it('retries once with direction when guards eat a pure echo', async () => {
    const doc = '第一段长长长长长长长长长长。第二段长长长长长长长长。\n\n';
    const pack = buildCompletionPack(doc, {
      cursor: doc.length,
      lengthTier: 'medium',
      userInstruction: '',
      relatedSnippets: [],
      recentReject: false,
      extraStyle: '',
      meta: { fileName: 'n.md', isMarkdown: true },
    });
    expect(pack.blockKind).toBe('EmptyGap');
    // Verbatim repeat of the last sentence (≥6 chars): echo-stripped to empty.
    stubRaw('第二段长长长长长长长长。');
    stubRaw('这是新写的一段完整内容，包含几个连贯的句子，足以通过长度。');
    const text = await streamInfill(pack, PREFS, 'test-model', undefined);
    expect(mockedStreamChat).toHaveBeenCalledTimes(2);
    expect(text).not.toBeNull();
    expect([...(text ?? '')].length).toBeGreaterThan(10);
  });

  it('does not retry wrong-language output', async () => {
    const pack = emptyGapPack();
    stubRaw('This is an English paragraph that does not match the Chinese document at all here.');
    const text = await streamInfill(pack, PREFS, 'test-model', undefined);
    expect(mockedStreamChat).toHaveBeenCalledTimes(1);
    expect(text).toBeNull();
  });

  it('does not retry mid-word stops', async () => {
    const doc = '这是中文歌词特征';
    const pack = buildCompletionPack(doc, {
      cursor: doc.indexOf('歌词') + 1,
      lengthTier: 'medium',
      userInstruction: '',
      relatedSnippets: [],
      recentReject: false,
      extraStyle: '',
      meta: { fileName: 'n.md', isMarkdown: true },
    });
    expect(pack.blockKind).toBe('WordMid');
    stubRaw('');
    const text = await streamInfill(pack, PREFS, 'test-model', undefined);
    expect(mockedStreamChat).toHaveBeenCalledTimes(1);
    expect(text).toBeNull();
  });
});
