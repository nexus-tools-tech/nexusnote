import { describe, expect, it } from 'vitest';
import { resolveScope } from '../../src/intel/scope-router';
import type { WorkbenchSnapshot } from '../../src/intel/types';

describe('scope-router agent', () => {
  const workspaceSnapshot: WorkbenchSnapshot = {
    workspace: { rootPath: '/tmp/project', label: 'Project' },
    workspaceRoot: '/tmp/project',
  };

  it('routes workspace + agent mode to editor by default (OpenCode build-style)', () => {
    const r = resolveScope(
      { userText: '分析目录结构', isWorkspaceTarget: true, mode: 'agent' },
      workspaceSnapshot,
    );
    expect(r.intentId).toBe('workspace.edit');
    expect(r.useAgent).toBe(true);
    expect(r.agentRole).toBe('editor');
  });

  it('routes workspace target to editor in unified mode (OpenCode build-style)', () => {
    const r = resolveScope(
      { userText: '分析目录结构', isWorkspaceTarget: true, mode: 'auto' },
      workspaceSnapshot,
    );
    expect(r.intentId).toBe('workspace.edit');
    expect(r.useAgent).toBe(true);
    expect(r.agentRole).toBe('editor');
  });

  it('uses explicit agentRole from settings instead of message keywords', () => {
    const r = resolveScope(
      {
        userText: '批量修改所有文件的标题格式',
        isWorkspaceTarget: true,
        mode: 'agent',
        agentRole: 'analyst',
      },
      workspaceSnapshot,
    );
    expect(r.intentId).toBe('workspace.analyze');
    expect(r.agentRole).toBe('analyst');
  });

  it('routes 更新到文件 with default editor role (no keyword routing)', () => {
    const r = resolveScope(
      {
        userText: '精简内容并更新到文件中',
        isWorkspaceTarget: true,
        mode: 'agent',
      },
      workspaceSnapshot,
    );
    expect(r.intentId).toBe('workspace.edit');
    expect(r.agentRole).toBe('editor');
  });

  it('forces editor on write intent even when agentRole is analyst', () => {
    const r = resolveScope(
      {
        userText: '精简内容并更新到文件中',
        isWorkspaceTarget: true,
        mode: 'agent',
        agentRole: 'analyst',
      },
      workspaceSnapshot,
    );
    expect(r.intentId).toBe('workspace.edit');
    expect(r.agentRole).toBe('editor');
  });

  it('routes Agent mode on a file (no workspace object) to tools instead of general.chat', () => {
    const snapshot: WorkbenchSnapshot = {
      document: {
        path: '/tmp/lyrics.md',
        fileName: 'lyrics.md',
        text: 'hello',
        loadedBytes: 5,
        totalBytes: 5,
        truncated: false,
      },
      workspaceRoot: '/tmp',
    };
    const r = resolveScope(
      { userText: '为这个文件做总结，并把总结添加到末尾', mode: 'agent' },
      snapshot,
    );
    expect(r.useAgent).toBe(true);
    expect(r.agentRole).toBe('editor');
    expect(r.intentId).toBe('workspace.edit');
  });

  it('routes Agent mode filename-only follow-up to tools', () => {
    const snapshot: WorkbenchSnapshot = {
      document: {
        path: '/tmp/lyrics.md',
        fileName: 'lyrics.md',
        text: 'hello',
        loadedBytes: 5,
        totalBytes: 5,
        truncated: false,
      },
      workspaceRoot: '/tmp',
    };
    const r = resolveScope({ userText: 'lyrics.md', mode: 'agent' }, snapshot);
    expect(r.useAgent).toBe(true);
  });
});
