/**
 * Repro for the reported "Ctrl+Space only produces 歌手 (2 chars)" case.
 *
 * NOTE: an earlier version of this file used doc.indexOf('歌手'), which hits
 * the FIRST occurrence inside prose ("歌手特征") — i.e. a mid-word cursor.
 * That accident is kept as a case below; the real user cursor is built with
 * lastIndexOf on the standalone line.
 */
import { describe, expect, it } from 'vitest';
import {
  buildCompletionPack,
  chooseInfillResult,
  postprocessInfill,
} from '@nexus-note/ai';

const BEFORE = `本文介绍了一套面向 Suno 的歌曲风格克隆模型，整体由 13 个分析维度与 2 个输出映射层构成，覆盖人声特征、音乐本体、表现与文本、制作成品四大板块。附录部分提供了高响应度标签词库与维度交互关系图，用于交叉校验各层判断，确保最终输出内部一致。`;

const AFTER = `\n\n文章总结\n\n本文提出了一套面向 Suno 的歌曲风格克隆模型，用于把一首成品歌曲的风格特征系统化地转化为可直接使用的 Suno 风格提示词与歌词写作指南。`;

const META = {
  fileName: 'geshou.md',
  languageHint: undefined,
  isMarkdown: true,
  outline: '',
  title: undefined,
  tags: undefined,
} as const;

function packAt(doc: string, cursor: number) {
  return buildCompletionPack(doc, {
    cursor,
    lengthTier: 'medium',
    userInstruction: '',
    relatedSnippets: [],
    recentReject: false,
    extraStyle: '',
    meta: { ...META },
  });
}

function finish(
  pack: ReturnType<typeof buildCompletionPack>,
  raw: string,
  trace?: string[],
): string | null {
  const processed = postprocessInfill(raw, pack.prefix, pack.suffix, pack.blockKind, pack.linePrefix, {
    clipToBlock: true,
    inheritMarker: true,
    directed: false,
    leakContext: pack.leakContext,
    trace,
  });
  return chooseInfillResult(processed, raw, pack.prefix, pack.suffix, false, pack.blockKind, pack.leakContext);
}

describe('geshou 2-char repro', () => {
  it('EOL of standalone 歌手 line is ParagraphEnd with paragraph budget', () => {
    const doc = `${BEFORE}\n\n歌手${AFTER}`;
    const cursor = doc.lastIndexOf('歌手') + '歌手'.length;
    const pack = packAt(doc, cursor);
    expect(pack.blockKind).toBe('ParagraphEnd');
    expect(pack.maxTokens).toBeGreaterThanOrEqual(200);
  });

  it('keeps a realistic long model reply long (no pipeline truncation)', () => {
    const doc = `${BEFORE}\n\n歌手${AFTER}`;
    const cursor = doc.lastIndexOf('歌手') + '歌手'.length;
    const pack = packAt(doc, cursor);
    const raw =
      '是中国华语乐坛最具代表性的情歌王子之一，他的嗓音温柔细腻，擅长用极简的编曲衬托人声的情绪张力。从《白月光》到《爱如潮水》，每一首歌都像在深夜里独自倾诉，把遗憾唱得云淡风轻。';
    const text = finish(pack, raw);
    expect(text).not.toBeNull();
    expect([...(text ?? '')].length).toBeGreaterThan(50);
  });

  it('PROVEN COLLAPSE: pure echo on the empty line below reduces to 歌手', () => {
    // Cursor on the EMPTY line after 歌手 (EmptyGap). Model echoes the last
    // line ("\n歌手") instead of writing. Every guard passes it (thresholds
    // are 4-12 chars) so the 2-char echo surfaces — the desktop layer must
    // catch this via the <10-char retry, it cannot be fixed in postprocess
    // without killing legitimate one-word completions.
    const doc = `${BEFORE}\n\n歌手\n${AFTER}`;
    const cursor = doc.lastIndexOf('歌手') + '歌手'.length + 1;
    const pack = packAt(doc, cursor);
    expect(pack.blockKind).toBe('EmptyGap');
    const text = finish(pack, '\n歌手');
    expect(text).toBe('歌手');
  });

  it('EmptyGap instructs surrounding-paragraph inference (not last-line echo)', async () => {
    const { blockKindInstruction } = await import('@nexus-note/ai');
    const text = blockKindInstruction('EmptyGap');
    expect(text).toMatch(/SURROUNDING paragraphs/i);
    expect(text).toMatch(/repeated pattern/i);
    expect(text).toMatch(/next item/i);
  });

  it('EmptyGap pins house structure rules', async () => {
    const { blockKindInstruction } = await import('@nexus-note/ai');
    const text = blockKindInstruction('EmptyGap');
    expect(text).toMatch(/heading alone on its own line/i);
    expect(text).toMatch(/fenced block/i);
    expect(text).toMatch(/unclosed fence/i);
  });

  it('in-paragraph blocks instruct continuing the same paragraph', async () => {
    const { blockKindInstruction } = await import('@nexus-note/ai');
    expect(blockKindInstruction('ParagraphEnd')).toMatch(/continue the CURRENT paragraph/i);
    expect(blockKindInstruction('Sentence')).toMatch(/finish the current sentence/i);
  });

  it('languageJump fails open when the prefix is too short to judge', async () => {
    const { languageJump } = await import('@nexus-note/ai');
    // Empty prefix (e.g. cursor mapped to offset 0): must not null CJK output.
    expect(languageJump('这是超过八个字的中文测试内容', '')).toBe(false);
    expect(languageJump('This is English text', '')).toBe(false);
    // Real detection preserved: English output against a CJK document.
    const cjkPrefix = '这是很长很长的中文前缀文档内容，用于确定文档语言为中文。';
    expect(languageJump('This is a long English answer here dude', cjkPrefix)).toBe(true);
  });

  it('one shared idiom is not a foreign resume; three distinct grams are', async () => {
    const { resumesForeignContext } = await import('@nexus-note/ai');
    const local = '甲'.repeat(200);
    const foreign = '核心隐喻爱是永恒不变的主题思想内容填充';
    // Only 2 distinct 8-grams overlap -> tolerated (template boilerplate).
    expect(
      resumesForeignContext('这是全新创作的很长很长的内容，第一句，第二句，第三句，核心隐喻爱是永恒。', local, foreign),
    ).toBe(false);
    // Verbatim reuse -> many distinct grams -> still caught.
    expect(resumesForeignContext(foreign + '额外的新颖结尾内容在此处', local, foreign)).toBe(true);
  });

  it('scattered template vocabulary is not a foreign resume', async () => {
    // Production case: 700-char song nulled 3x on sparse matches against a
    // 14-char tail. Coverage-gated: a few shared windows must pass.
    const { resumesForeignContext } = await import('@nexus-note/ai');
    const local = `前文歌曲第一首完整歌词内容在此处展开，占据很长的篇幅。\n\n前文歌曲第二首完整歌词内容在此处展开，同样占据很长的篇幅。`;
    const foreign = '\n\n第二辑五首对比速查';
    const text =
      '这是全新创作的第十首歌曲正文部分，段落一共有好几句歌词内容在此展开。' +
      '第二段歌词继续描写，第二辑五首对比速查的风格需要避开。';
    expect(resumesForeignContext(text, local, foreign)).toBe(false);
  });

  it('substantial verbatim reuse is still a foreign resume', async () => {
    const { resumesForeignContext } = await import('@nexus-note/ai');
    const local = '甲'.repeat(200);
    const foreign = '核心隐喻爱是永恒不变的主题思想内容填充，后面还有更多后续章节的文字内容在此处展开。';
    expect(resumesForeignContext(`${foreign}再加一点新颖的结尾`, local, foreign)).toBe(true);
  });

  it('Fence budget fits a full song chunk', async () => {
    const { maxTokensFor } = await import('@nexus-note/ai');
    expect(maxTokensFor('Fence', 'medium')).toBeGreaterThanOrEqual(400);
  });

  it('clip never space-joins blocks: song structure survives', () => {
    // Production case: 32 lyric lines with almost no 。！？ terminators were
    // joined into one flowing paragraph (heading merged with metadata).
    // Blocks must be truncated, never merged.
    const doc = '前文。\n\n';
    const cursor = doc.length;
    const pack = packAt(doc, cursor);
    expect(pack.blockKind).toBe('EmptyGap');
    const raw = '## 第十首\n\n核心隐喻爱\n主韵脚韵\n\n[Verse 1]\n你坐过\n我守着\n\n[Chorus]\n你是回音';
    const text = finish(pack, raw);
    expect(text).not.toBeNull();
    const out = text ?? '';
    // Heading stays its own block; verse lines keep line breaks.
    expect(out.startsWith('## 第十首')).toBe(true);
    expect(out).toContain('\n\n');
    expect(out).toContain('[Verse 1]\n你坐过');
    expect(out).not.toContain('第十首 核心');
  });

  it('mid-word cursor inside 歌手特征 is WordMid (short output correct there)', () => {
    const doc = `${BEFORE}\n\n歌手${AFTER}`;
    const cursor = doc.indexOf('歌手') + 1;
    const pack = packAt(doc, cursor);
    expect(pack.blockKind).toBe('WordMid');
  });

  it('directed EmptyGap asks are never throttled by the bare budget', () => {
    // Reported: Ctrl+K "生成第9首" cut mid-line at a 480-token EmptyGap
    // budget. Any explicit instruction floors at DIRECTED_MIN_TOKENS.
    const doc = `${BEFORE}\n\n${AFTER}`;
    const cursor = doc.indexOf(AFTER);
    const bare = packAt(doc, cursor);
    expect(bare.maxTokens).toBeLessThan(2048);
    const directed = buildCompletionPack(doc, {
      cursor,
      lengthTier: 'medium',
      userInstruction: '生成第九首歌曲',
      relatedSnippets: [],
      recentReject: false,
      extraStyle: '',
      meta: { ...META },
    });
    expect(directed.maxTokens).toBeGreaterThanOrEqual(2048);
  });

  it('trace names the cut when output is pure regurgitation', () => {
    const doc = `${BEFORE}\n\n歌手${AFTER}`;
    const cursor = doc.lastIndexOf('歌手') + '歌手'.length + 1;
    const pack = packAt(doc, cursor);
    const trace: string[] = [];
    const text = finish(pack, AFTER.trim(), trace);
    expect(text).toBeNull();
    expect(trace.join('>')).toMatch(/cut:0.*null:cut-empty/);
  });

  it('trace names foreign when a leak-middle sentence is reused', () => {
    const doc = `${BEFORE}\n\n歌手${AFTER}`;
    const cursor = doc.lastIndexOf('歌手') + '歌手'.length + 1;
    const pack = packAt(doc, cursor);
    const trace: string[] = [];
    const text = finish(pack, '用于把一首成品歌曲的风格特征系统化地转化。', trace);
    expect(text).toBeNull();
    expect(trace.join('>')).toContain('null:foreign');
  });

  it('regurgitation of the following section keeps the novel head', () => {
    const doc = `${BEFORE}\n\n歌手${AFTER}`;
    const cursor = doc.lastIndexOf('歌手') + '歌手'.length;
    const pack = packAt(doc, cursor);
    const raw =
      '是华语乐坛的情歌圣手，作品以细腻著称。\n\n文章总结\n\n本文提出了一套面向 Suno 的歌曲风格克隆模型，用于把一首成品歌曲的风格特征系统化地转化。';
    const text = finish(pack, raw);
    expect(text).toBe('是华语乐坛的情歌圣手，作品以细腻著称。');
  });
});
