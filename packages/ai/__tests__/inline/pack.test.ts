import { describe, it, expect } from 'vitest';
import { buildCompletionPack, buildRewritePack, currentSectionSlice, extractWikiLinkTargets } from '../../src/inline/pack';
import { infillMessages, rewriteMessages } from '../../src/inline/prompt';
import { buildInfillChatRequest, buildRewriteChatRequest, INFILL_TEMPERATURE, REWRITE_TEMPERATURE } from '../../src/inline/stream';
import { unclosedBacktickCloser } from '../../src/inline/block-kind';

describe('buildCompletionPack', () => {
  it('windows prefix/suffix and classifies empty gap', () => {
    const doc = '前文结束。\n\n';
    const pack = buildCompletionPack(doc, { cursor: doc.length, meta: { isMarkdown: true, fileName: 'note.md' } });
    expect(pack.blockKind).toBe('EmptyGap');
    expect(pack.prefix.endsWith('前文结束。\n\n')).toBe(true);
    expect(pack.fileHint).toBe('note.md');
    expect(pack.language).toBe('Markdown');
  });

  it('detects heading path and list item', () => {
    const doc = '# 标题\n\n- 第一条';
    const pack = buildCompletionPack(doc, {
      cursor: doc.length,
      meta: { isMarkdown: true, fileName: 'a.md' },
    });
    expect(pack.blockKind).toBe('ListItem');
    expect(pack.headingPath).toContain('标题');
  });

  it('classifies Fence when the opening fence is outside the PREFIX window', () => {
    const open = '```rust\n';
    const pad = 'a'.repeat(1800);
    const doc = `${open}${pad}fn `;
    const pack = buildCompletionPack(doc, { cursor: doc.length, meta: { isMarkdown: true, fileName: 'lib.md' } });
    expect(pack.blockKind).toBe('Fence');
    expect(pack.language).toBe('rust');
  });

  it('puts frontmatter title and tags in fileHint and extraStyle in styleSuffix', () => {
    const pack = buildCompletionPack('Hello ', {
      cursor: 6,
      extraStyle: 'User writing tone: formal',
      meta: { isMarkdown: true, fileName: 'note.md', title: 'Weekly', tags: ['ops', 'log'] },
    });
    expect(pack.fileHint).toContain('note.md');
    expect(pack.fileHint).toContain('title: Weekly');
    expect(pack.fileHint).toContain('tags: ops, log');
    expect(pack.styleSuffix).toContain('formal');
  });

  it('extracts wiki targets from the current heading section', () => {
    const doc = '# One\nSee [[Alpha]]\n\n# Two\nSee [[Beta]] here';
    const cursor = doc.indexOf('Beta') + 4;
    const section = currentSectionSlice(doc, cursor);
    expect(section).toContain('Beta');
    expect(section).not.toContain('Alpha');
    expect(extractWikiLinkTargets(section)).toEqual(['Beta']);
  });
});

describe('sampling request', () => {
  it('sends pack maxTokens and infill temperature', () => {
    const pack = buildCompletionPack('\n\n', { cursor: 2, lengthTier: 'medium', meta: { isMarkdown: true } });
    const req = buildInfillChatRequest(pack, 'test-model');
    expect(req.maxTokens).toBe(pack.maxTokens);
    expect(req.maxTokens).toBeGreaterThanOrEqual(320);
    expect(req.temperature).toBe(INFILL_TEMPERATURE);
  });

  it('sends rewrite token budget and slightly higher temperature', () => {
    const pack = buildRewritePack('keep SEL more', 5, 8, { meta: { isMarkdown: true } });
    const req = buildRewriteChatRequest(pack, 'test-model');
    expect(req.maxTokens).toBeGreaterThanOrEqual(256);
    expect(req.maxTokens).toBeLessThanOrEqual(2048);
    expect(req.temperature).toBe(REWRITE_TEMPERATURE);
  });
});

describe('prompts', () => {
  it('infill without instruction continues PREFIX', () => {
    const pack = buildCompletionPack('Hello ', {
      cursor: 6,
      meta: { isMarkdown: true, fileName: 'n.md' },
    });
    const msgs = infillMessages(pack);
    expect(msgs[0]?.content).toContain('in-document text completion');
    expect(msgs[0]?.content).toContain('CURRENT SECTION');
    expect(msgs[1]?.content).toContain('<SUFFIX>');
    expect(msgs[1]?.content).toContain('Follow the Block instruction above');
  });

  it('infill with a local instruction treats the instruction as the primary task', () => {
    const pack = buildCompletionPack('Hello ', {
      cursor: 6,
      userInstruction: '写三句原因',
      meta: { isMarkdown: true, fileName: 'n.md' },
    });
    const msgs = infillMessages(pack);
    expect(msgs[0]?.content).toContain('USER INSTRUCTION is the primary task');
    expect(msgs[0]?.content).not.toContain('continue its topic');
    expect(msgs[1]?.content).toContain('写三句原因');
    expect(msgs[1]?.content).toContain('MUST follow');
    expect(msgs[1]?.content).not.toContain('Follow the Block instruction above');
  });

  it('document-level instruction must not continue PREFIX and includes DOCUMENT', () => {
    const doc = '> 在实际分析中，如果发现某个维度的特征主要由另一维度驱动。\n\n';
    const pack = buildCompletionPack(doc, {
      cursor: doc.length,
      userInstruction: '总结这篇文章',
      meta: { isMarkdown: true, fileName: 'note.md', outline: '- 分析' },
    });
    expect(pack.blockKind).toBe('EmptyGap');
    expect(pack.documentContext).toContain('在实际分析中');
    expect(pack.maxTokens).toBeGreaterThanOrEqual(1024);
    const msgs = infillMessages(pack);
    expect(msgs[0]?.content).toContain('document-level result');
    expect(msgs[0]?.content).toContain('NEW paragraph AFTER that block');
    expect(msgs[0]?.content).not.toContain('Never start a new subject');
    expect(msgs[1]?.content).toContain('<DOCUMENT>');
    expect(msgs[1]?.content).toContain('总结这篇文章');
    expect(msgs[1]?.content).toContain('Do not continue PREFIX as if no instruction existed');
  });

  it('Ctrl+Space after a glossary tag stays in that heading and does not resume earlier prose', () => {
    const earlier = [
      '## 附录 A：词库',
      '',
      '以下词库整理了中文说明，最终输出 Suno Style Prompt 与歌词风格指南。',
      '',
      '> 在实际分析中，如果发现某个维度的特征主要由另一维度驱动。',
      '',
    ].join('\n');
    const tags =
      '`sparse` `minimal` `dense` `lush` `full` `stripped-down` `layered` `building` `dynamic` `atmospheric` `ambient` `epic` `grand` `intimate` `delicate';
    const head = `${earlier}### 编曲密度/动态\n\n${tags}\n`;
    const tail =
      '\n### 语言\n\n`English` `Mandarin`\n\n## 附录 B：维度交互关系图\n\n> 在实际分析中，可先为每个维度建立一张“驱动—响应”对照卡。\n';
    const doc = `${head}${tail}`;
    const cursor = head.length;
    const pack = buildCompletionPack(doc, {
      cursor,
      meta: { isMarkdown: true, fileName: 'geshou.md', outline: '- 附录 A\n- 附录 B' },
    });
    expect(pack.blockKind).toBe('TokenList');
    expect(pack.prefix).toContain('编曲密度/动态');
    expect(pack.prefix).toContain('delicate');
    expect(pack.prefix).not.toContain('在实际分析中');
    expect(pack.suffix).toContain('### 语言');
    expect(pack.suffix).not.toContain('附录 B');
    expect(pack.suffix).not.toContain('驱动—响应');
    expect(pack.backgroundPrefix).toBe('');
    expect(pack.leakContext).toContain('驱动—响应');
    expect(pack.maxTokens).toBeLessThan(120);
    expect(pack.styleSuffix).toContain('Write in English');
    expect(pack.styleSuffix).not.toContain('Write in Chinese');
    expect(unclosedBacktickCloser(pack.prefix)).toBe('`');
    const msgs = infillMessages(pack);
    const prompt = `${msgs[0]?.content ?? ''}\n${msgs[1]?.content ?? ''}`;
    expect(msgs[0]?.content).toContain('TokenList');
    expect(msgs[0]?.content).toContain('backtick-wrapped keyword list');
    expect(prompt).not.toContain('Document outline');
    expect(prompt).not.toContain('<BACKGROUND>');
    expect(prompt).not.toContain('驱动—响应');
    expect(prompt).toContain('### 语言');
  });

  it('does not put a later appendix into SUFFIX when the next heading starts at the cursor slice', () => {
    const tags = '`sparse` `minimal` `intimate` `delicate';
    const before = `## 附录 A\n\n以下词库整理了 Suno Style Prompt。\n\n### 编曲密度/动态\n\n${tags}\n\n`;
    const after =
      '### 语言\n\n`English` `Mandarin`\n\n## 附录 B：维度交互关系图\n\n> 在具体操作中，可先为每个维度建立一张“驱动—响应”对照卡，也能让最终的 Suno Style Prompt 与歌词风格指南在内部逻辑上彼此支撑。\n';
    const doc = `${before}${after}`;
    const pack = buildCompletionPack(doc, {
      cursor: before.length,
      meta: { isMarkdown: true, fileName: 'geshou.md' },
    });
    expect(pack.suffix).toBe('### 语言');
    expect(pack.suffix).not.toContain('对照卡');
    expect(pack.prefix).toContain('delicate');
    expect(pack.prefix).not.toContain('对照卡');
    const prompt = infillMessages(pack)
      .map((m) => m.content)
      .join('\n');
    expect(prompt).not.toContain('对照卡');
    expect(prompt).not.toContain('附录 B');
    expect(pack.leakContext).toContain('对照卡');
  });

  it('still treats a tag list as TokenList after extra blank lines', () => {
    const tags = '`sparse` `minimal` `dense` `lush` `delicate`';
    const doc = `### 编曲密度/动态\n\n${tags}\n\n`;
    const pack = buildCompletionPack(doc, { cursor: doc.length, meta: { isMarkdown: true } });
    expect(pack.blockKind).toBe('TokenList');
  });

  it('rewrite messages replace selection only', () => {
    const doc = 'BEFORE SEL AFTER';
    const pack = buildRewritePack(doc, 7, 10, { userInstruction: '更简洁', meta: { isMarkdown: false } });
    const msgs = rewriteMessages(pack);
    expect(msgs[1]?.content).toContain('<SELECTION>');
    expect(msgs[1]?.content).toContain('SEL');
    expect(msgs[0]?.content).toContain('replacement text');
  });
});
