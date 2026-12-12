import { describe, it, expect } from 'vitest';
import { assemblePrompt } from '../../src/intel/prompt-assembler';
import type { BudgetedContext, ScopeResolution, WorkbenchSnapshot } from '../../src/intel/types';

const snapshot: WorkbenchSnapshot = {
  document: {
    path: '/project/notes.md',
    fileName: 'notes.md',
    text: '# Notes\n\nSecret should not appear in system.',
    loadedBytes: 40,
    totalBytes: 40,
    truncated: false,
  },
};

const resolution: ScopeResolution = {
  intentId: 'document.ask',
  lightDocumentContext: false,
  label: '文档问答',
};

const budgeted: BudgetedContext = {
  contextBlock: [
    '## Document',
    '- path: /project/notes.md',
    '- truncated: true',
    '',
    '```markdown',
    '# Notes',
    '```',
  ].join('\n'),
  truncated: true,
  lightDocumentContext: false,
};

describe('assemblePrompt', () => {
  it('builds system with intent directive and truncation notice', () => {
    const result = assemblePrompt(
      'document.ask',
      resolution,
      snapshot,
      budgeted,
      '本文讲了什么？',
      [],
    );
    expect(result.system).toContain('NexusNote');
    expect(result.system).toContain('文档上下文');
    expect(result.system).toContain('未提供的部分');
    expect(result.truncated).toBe(true);
  });

  it('omits document context for general.chat', () => {
    const result = assemblePrompt(
      'general.chat',
      { intentId: 'general.chat', lightDocumentContext: false, label: '通用对话' },
      snapshot,
      budgeted,
      '写一首诗',
      [],
    );
    expect(result.messages[0].content).not.toContain('## Document');
    expect(result.messages[0].content).toBe('写一首诗');
  });

  it('embeds context block in user message for document intents', () => {
    const result = assemblePrompt(
      'document.ask',
      resolution,
      snapshot,
      budgeted,
      '本文讲了什么？',
      [],
    );
    const userContent = result.messages[0].content;
    expect(userContent).toContain('## Document');
    expect(userContent).toContain('## Question');
    expect(userContent).toContain('本文讲了什么？');
    expect(userContent).not.toMatch(/sk-[a-zA-Z0-9]+/);
  });

  it('preserves prior history and replaces last user turn', () => {
    const history = [
      { role: 'user' as const, content: 'first' },
      { role: 'assistant' as const, content: 'reply' },
      { role: 'user' as const, content: 'second' },
    ];
    const result = assemblePrompt(
      'document.analyze',
      { intentId: 'document.analyze', lightDocumentContext: false, label: '文档分析' },
      snapshot,
      budgeted,
      '分析结构',
      history,
    );
    expect(result.messages).toHaveLength(3);
    expect(result.messages[0].content).toBe('first');
    expect(result.messages[1].content).toBe('reply');
    expect(result.messages[2].content).toContain('分析结构');
    expect(result.messages[2].content).toContain('## Document');
  });
  it('includes language rule requiring response in user query language', () => {
    const result = assemblePrompt(
      'document.ask',
      resolution,
      snapshot,
      budgeted,
      'What is this document about?',
      [],
    );
    expect(result.system).toContain('LANGUAGE RULE');
    expect(result.system).toContain('strictly in English');
    expect(result.messages[0].content).toContain('[Language requirement:');
  });

  it('honors user languagePreference setting if specified', () => {
    const resultEn = assemblePrompt(
      'document.ask',
      resolution,
      snapshot,
      budgeted,
      '总结一下',
      [],
      { languagePreference: 'en' } as any,
    );
    expect(resultEn.system).toContain('User preference: Always respond in English.');

    const resultZh = assemblePrompt(
      'document.ask',
      resolution,
      snapshot,
      budgeted,
      'What is this?',
      [],
      { languagePreference: 'zh-CN' } as any,
    );
    expect(resultZh.system).toContain('用户偏好：请始终使用简体中文回答。');
  });

  it('includes language rule prioritizing explicit user language over default', () => {
    const result = assemblePrompt(
      'document.analyze',
      { intentId: 'document.analyze', lightDocumentContext: false, label: '文档分析' },
      snapshot,
      budgeted,
      '分析这个文件，英文回复',
      [],
    );
    expect(result.system).toContain('LANGUAGE RULE');
    expect(result.system).toContain('strictly in English');
    expect(result.messages[0].content).toContain('Output your entire response, all headings, and all content strictly in English');
  });
});
