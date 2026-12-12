import { describe, it, expect } from 'vitest';
import { resolveScope } from '../../src/intel/scope-router';
import type { IntelRequest, WorkbenchSnapshot } from '../../src/intel/types';

const docSnapshot: WorkbenchSnapshot = {
  document: {
    path: '/workspace/readme.md',
    fileName: 'readme.md',
    text: '# Title\n\nSome content.',
    loadedBytes: 100,
    totalBytes: 100,
    truncated: false,
  },
};

function req(userText: string, overrides: Partial<IntelRequest> = {}): IntelRequest {
  return { userText, ...overrides };
}

describe('resolveScope', () => {
  it('routes to general.chat when no document is open (auto)', () => {
    const resolution = resolveScope(req('你好'), {});
    expect(resolution.intentId).toBe('general.chat');
    expect(resolution.lightDocumentContext).toBe(false);
  });

  it('routes analyze keywords to document.analyze', () => {
    const resolution = resolveScope(req('请总结本文要点'), docSnapshot);
    expect(resolution.intentId).toBe('document.analyze');
  });

  it('routes document references to document.ask', () => {
    const resolution = resolveScope(req('本文第二节讲了什么'), docSnapshot);
    expect(resolution.intentId).toBe('document.ask');
  });

  it('routes questions to document.ask', () => {
    const resolution = resolveScope(req('什么是 Markdown？'), docSnapshot);
    expect(resolution.intentId).toBe('document.ask');
  });

  it('routes generic messages with open doc to general.chat (auto)', () => {
    const resolution = resolveScope(req('帮我写一封邮件'), docSnapshot);
    expect(resolution.intentId).toBe('general.chat');
  });

  it('forces general.chat when mode is general', () => {
    const resolution = resolveScope(req('本文讲了什么', { mode: 'general' }), docSnapshot);
    expect(resolution.intentId).toBe('general.chat');
  });

  it('forces document.ask when mode is document without analyze keywords', () => {
    const resolution = resolveScope(req('你好', { mode: 'document' }), docSnapshot);
    expect(resolution.intentId).toBe('document.ask');
  });

  it('forces document.analyze when mode is document with analyze keywords', () => {
    const resolution = resolveScope(req('分析结构', { mode: 'document' }), docSnapshot);
    expect(resolution.intentId).toBe('document.analyze');
  });

  it('honors explicit intent analyze', () => {
    const resolution = resolveScope(req('anything', { intent: 'analyze' }), {});
    expect(resolution.intentId).toBe('document.analyze');
  });

  it('honors explicit intent ask', () => {
    const resolution = resolveScope(req('anything', { intent: 'ask' }), {});
    expect(resolution.intentId).toBe('document.ask');
  });

  it('routes selection + format fix to document.rewrite', () => {
    const snapshot: WorkbenchSnapshot = {
      ...docSnapshot,
      selection: {
        text: '| broken | row |',
        from: 200,
        to: 220,
        startLine: 13,
        endLine: 19,
      },
    };
    const resolution = resolveScope(req('这一段格式乱了，帮我完善'), snapshot);
    expect(resolution.intentId).toBe('document.rewrite');
    expect(resolution.label).toBe('选区编辑');
  });

  it('routes selection without edit keywords to light document.ask', () => {
    const snapshot: WorkbenchSnapshot = {
      ...docSnapshot,
      selection: { text: 'excerpt', from: 0, to: 7, startLine: 1, endLine: 1 },
    };
    const resolution = resolveScope(req('解释一下'), snapshot);
    expect(resolution.intentId).toBe('document.ask');
    expect(resolution.lightDocumentContext).toBe(true);
  });

  it('routes “分析这个文件” to document.analyze when a file is open', () => {
    const resolution = resolveScope(req('分析这个文件'), docSnapshot);
    expect(resolution.intentId).toBe('document.analyze');
  });

  it('keeps “分析这个文件” on the open document even if a workspace root is set', () => {
    const snapshot: WorkbenchSnapshot = {
      ...docSnapshot,
      workspaceRoot: '/workspace',
    };
    const resolution = resolveScope(req('分析这个文件'), snapshot);
    expect(resolution.intentId).toBe('document.analyze');
  });
});
