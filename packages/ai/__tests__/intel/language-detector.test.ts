import { describe, it, expect } from 'vitest';
import { detectTargetLanguage } from '../../src/intel/language-detector';

describe('detectTargetLanguage', () => {
  it('detects English when user asks in English', () => {
    const res = detectTargetLanguage('What is this document about?');
    expect(res.lang).toBe('en');
    expect(res.headings.summary).toBe('Executive Summary');
  });

  it('detects Chinese when user asks in Chinese', () => {
    const res = detectTargetLanguage('这篇文档讲了什么？');
    expect(res.lang).toBe('zh');
    expect(res.headings.summary).toBe('内容摘要');
  });

  it('detects English when user explicitly requests English in Chinese prompt', () => {
    const res1 = detectTargetLanguage('分析这个文件，英文回复');
    expect(res1.lang).toBe('en');
    expect(res1.explicit).toBe(true);
    expect(res1.headings.summary).toBe('Executive Summary');

    const res2 = detectTargetLanguage('用英文回答这个问题');
    expect(res2.lang).toBe('en');
    expect(res2.explicit).toBe(true);

    const res3 = detectTargetLanguage('请用英语总结全文');
    expect(res3.lang).toBe('en');
    expect(res3.explicit).toBe(true);

    const res4 = detectTargetLanguage('我中文提问强调使用英文');
    expect(res4.lang).toBe('en');
    expect(res4.explicit).toBe(true);

    const res5 = detectTargetLanguage('分析这个文件，强调使用英文回复');
    expect(res5.lang).toBe('en');
    expect(res5.explicit).toBe(true);

    const res6 = detectTargetLanguage('必须使用英文回答');
    expect(res6.lang).toBe('en');
    expect(res6.explicit).toBe(true);

    const res7 = detectTargetLanguage('分析文档强调使用英文回复');
    expect(res7.lang).toBe('en');
    expect(res7.explicit).toBe(true);

    const res8 = detectTargetLanguage('请用全英文总结');
    expect(res8.lang).toBe('en');
    expect(res8.explicit).toBe(true);

    const res9 = detectTargetLanguage('翻译成英文');
    expect(res9.lang).toBe('en');
    expect(res9.explicit).toBe(true);
  });

  it('detects Chinese when user explicitly requests Chinese in English prompt', () => {
    const res = detectTargetLanguage('What is this? Reply in Chinese please');
    expect(res.lang).toBe('zh');
    expect(res.explicit).toBe(true);
    expect(res.headings.summary).toBe('内容摘要');
  });

  it('does NOT treat complaints or questions about English as an English request', () => {
    const res1 = detectTargetLanguage('为什么用英文回复？');
    expect(res1.lang).toBe('zh');

    const res2 = detectTargetLanguage('不要用英文，说中文');
    expect(res2.lang).toBe('zh');

    const res3 = detectTargetLanguage('现在使用中文提问，它也使用英文回复，是不是写死了英文回复？');
    expect(res3.lang).toBe('zh');

    const res4 = detectTargetLanguage('我使用英文提问回复中文，我中文提问强调使用英文，还是中文回复！！！');
    expect(res4.lang).toBe('zh');
  });

  it('detects Japanese when Japanese is used or requested', () => {
    const res1 = detectTargetLanguage('この文書の要約をしてください');
    expect(res1.lang).toBe('ja');
    expect(res1.headings.summary).toBe('内容要約');

    const res2 = detectTargetLanguage('分析文档，用日文回复');
    expect(res2.lang).toBe('ja');
    expect(res2.explicit).toBe(true);
  });
});
