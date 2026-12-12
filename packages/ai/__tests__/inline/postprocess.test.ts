import { describe, it, expect } from 'vitest';
import { fallbackInfill, languageJump, postprocessInfill, postprocessInfillPartial, chooseInfillResult, resumesForeignContext } from '../../src/inline/postprocess';

describe('postprocessInfill', () => {
  it('strips prefix overlap', () => {
    expect(postprocessInfill('world today', 'hello world ', '', 'Sentence', '')).toBe('today');
  });

  it('strips suffix overlap', () => {
    expect(postprocessInfill('hello world', 'say ', 'world!', 'Sentence', '')).toBe('hello ');
  });

  it('strips fences', () => {
    expect(postprocessInfill('```\nfoo\n```', '', '', 'ParagraphEnd', '')).toBe('foo');
  });

  it('returns null for empty after strip', () => {
    expect(postprocessInfill('   ', 'x', '', 'WordMid', '')).toBeNull();
    expect(fallbackInfill('   ', 'x', '')).toBeNull();
  });

  it('fallback keeps text when language jump would drop', () => {
    const raw = 'This is a long English completion sentence.';
    const prefix = '这是一段中文正文，光标在这里';
    expect(postprocessInfill(raw, prefix, '', 'ParagraphEnd', '')).toBeNull();
    expect(fallbackInfill(raw, prefix, '')).toBe(raw);
  });

  it('rejects language jump', () => {
    expect(languageJump('This is a long English completion sentence.', '这是一段中文正文，光标在这里')).toBe(
      true,
    );
    expect(languageJump('继续写下去', '这是一段中文正文')).toBe(false);
  });

  it('drops completion already in prefix', () => {
    const prefix = '8月26日发生泥石流。救援正在进行。';
    expect(postprocessInfill('救援正在进行。', prefix, '', 'EmptyGap', '')).toBeNull();
    expect(fallbackInfill('救援正在进行。', prefix, '')).toBeNull();
    expect(postprocessInfill('下一步转移群众。', prefix, '', 'EmptyGap', '')).toBe('下一步转移群众。');
  });

  it('empty gap strips leading blank line', () => {
    expect(
      postprocessInfill('\n第一句。第二句。第三句。', '上文结束。', '', 'EmptyGap', ''),
    ).toBe('第一句。第二句。第三句。');
  });

  it('strips echoed sentence after newline', () => {
    const prefix = '8月26日发生泥石流。救援正在进行。\n';
    expect(postprocessInfill('救援正在进行。', prefix, '', 'EmptyGap', '')).toBeNull();
    expect(
      postprocessInfill(
        '救援正在进行。下一步转移群众。伤员已送医。现场仍在搜救。通讯正在恢复。',
        prefix,
        '',
        'EmptyGap',
        '',
      ),
    ).toBe('下一步转移群众。伤员已送医。现场仍在搜救。通讯正在恢复。');
  });

  it('empty gap keeps several sentences across blank lines', () => {
    const text = postprocessInfill(
      '第一句。\n\n第二句。第三句。第四句。',
      '上文结束。',
      '',
      'EmptyGap',
      '',
    );
    expect(text).toContain('第一句');
    expect(text).toContain('第四句');
    expect(text).toContain('\n\n');
  });

  it('partial postprocess strips overlap without clipping the unfinished block', () => {
    const raw = 'world today and more unfinished';
    expect(postprocessInfillPartial(raw, 'hello world ', '', 'Sentence', '')).toBe(
      'today and more unfinished',
    );
  });

  it('directed infill keeps a summary that quotes PREFIX and does not inherit >', () => {
    const prefix = '> 在实际分析中，如果发现某个维度的特征主要由另一维度驱动。\n\n';
    const raw =
      '在实际分析中，如果发现某个维度的特征主要由另一维度驱动。应先修正驱动维度，再核对被影响维度。';
    const directed = postprocessInfill(raw, prefix, '', 'EmptyGap', '> ', { directed: true });
    expect(directed).toContain('应先修正驱动维度');
    expect(directed).not.toMatch(/^>/);
    const inherited = postprocessInfill('应先修正驱动维度。', prefix, '', 'Quote', '> ');
    expect(inherited?.startsWith('> ')).toBe(true);
  });

  it('drops a Chinese essay after an English tag list instead of falling back to it', () => {
    const prefix =
      '### 编曲密度/动态\n\n`sparse` `minimal` `dense` `lush` `full` `stripped-down` `layered` `building` `dynamic` `atmospheric` `ambient` `epic` `grand` `intimate` `delicate\n';
    const raw =
      '在具体操作中，可先为每个维度建立一张“驱动—响应”对照卡，也能让最终的 Suno Style Prompt 与歌词风格指南在内部逻辑上彼此支撑。';
    expect(languageJump(raw, prefix)).toBe(true);
    expect(postprocessInfill(raw, prefix, '', 'TokenList', '')).toBeNull();
    expect(chooseInfillResult(null, raw, prefix, '### 语言\n', false, 'TokenList')).toBeNull();
    expect(
      postprocessInfillPartial(raw, prefix, '', 'TokenList', ''),
    ).toBe('');
    expect(
      resumesForeignContext(
        raw,
        prefix,
        '## 附录 B\n> 在具体操作中，可先为每个维度建立一张“驱动—响应”对照卡',
      ),
    ).toBe(true);
    expect(chooseInfillResult(null, raw, prefix, '### 语言\n', false, 'TokenList', '驱动—响应对照卡')).toBeNull();
  });
});
