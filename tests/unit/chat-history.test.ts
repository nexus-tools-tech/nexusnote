import { describe, it, expect } from 'vitest';
import {
  canonicalWorkspaceKey,
  serializeMessage,
  deserializeMessage,
  deriveSessionTitle,
} from '@nexus-note/ai';
import { invoke } from '@nexus-note/ipc';
import type { PersistedChatSession } from '@nexus-note/ipc';

describe('chat history keys', () => {
  it('canonical key is case/separator insensitive', () => {
    expect(canonicalWorkspaceKey('folder', 'D:\\Proj\\A')).toBe(
      canonicalWorkspaceKey('folder', 'd:/proj/a'),
    );
    expect(canonicalWorkspaceKey('file', 'D:\\a\\b.md')).toBe('file:d:/a/b.md');
  });

  it('message serialize/deserialize roundtrips rich fields', () => {
    const msg = {
      id: 'm1',
      role: 'assistant' as const,
      content: 'hello',
      createdAt: Date.now(),
      docContext: { fileName: 'a.md', startLine: 1, endLine: 2, text: 'x', from: 0, to: 1 },
      toolSteps: [{ id: 't1', toolName: 'read_file', status: 'ok' as const }],
      blocks: [{ type: 'text' as const, content: 'hello' }],
    };
    const p = serializeMessage(msg, 0, 'm-model');
    expect(p.docContextJson).toContain('a.md');
    expect(p.toolStepsJson).toContain('read_file');
    const back = deserializeMessage(p);
    expect(back.docContext?.fileName).toBe('a.md');
    expect(back.toolSteps?.[0]?.toolName).toBe('read_file');
    expect(back.blocks?.[0]).toMatchObject({ type: 'text' });
  });

  it('derives title from first user message', () => {
    const title = deriveSessionTitle([
      { id: 'a', role: 'assistant', content: 'hi', createdAt: Date.now() },
      { id: 'b', role: 'user', content: '帮我改这个文件\n第二行', createdAt: Date.now() },
    ]);
    expect(title).toBe('帮我改这个文件');
  });
});

describe('chat history IPC mock', () => {
  const wsKey = canonicalWorkspaceKey('folder', 'D:\\Mock\\Proj');

  function sample(id: string): PersistedChatSession {
    const now = new Date().toISOString();
    return {
      id,
      workspaceKey: wsKey,
      workspaceKind: 'folder',
      workspacePath: 'D:\\Mock\\Proj',
      workspaceLabel: 'Proj',
      title: '',
      mode: 'agent',
      modelId: 'mock-model',
      intent: null,
      agentSessionId: 'agent-1',
      agentRole: 'editor',
      hasAgentWrites: true,
      messageCount: 2,
      createdAt: now,
      updatedAt: now,
      lastChatAt: now,
      messages: [
        {
          id: `${id}-u`,
          role: 'user',
          content: '帮我改这个文件',
          docContextJson: null,
          toolStepsJson: null,
          blocksJson: null,
          modelId: null,
          createdAt: now,
          seq: 0,
        },
        {
          id: `${id}-a`,
          role: 'assistant',
          content: '已修改',
          docContextJson: null,
          toolStepsJson: '[{"id":"t1"}]',
          blocksJson: null,
          modelId: 'mock-model',
          createdAt: now,
          seq: 1,
        },
      ],
    };
  }

  it('upsert/list/get/search/stats/export/delete roundtrip', async () => {
    await invoke('chat_upsert_session', { session: sample('ut-s1') });
    const list = await invoke<{ id: string }[]>('chat_list_sessions', {
      workspaceKey: wsKey,
      limit: 10,
      offset: 0,
    });
    expect(list.some((s) => s.id === 'ut-s1')).toBe(true);

    const full = await invoke<PersistedChatSession | null>('chat_get_session', {
      sessionId: 'ut-s1',
    });
    expect(full?.messages.length).toBe(2);
    expect(full?.messages[1]?.toolStepsJson).toContain('t1');

    const hits = await invoke<unknown[]>('chat_search', {
      workspaceKey: wsKey,
      query: '改这个',
      limit: 10,
    });
    expect(hits.length).toBeGreaterThan(0);

    const stats = await invoke<{ sessionCount: number; messageCount: number }>(
      'chat_workspace_stats',
      { workspaceKey: wsKey },
    );
    expect(stats.sessionCount).toBeGreaterThan(0);

    const md = await invoke<string>('chat_export_markdown', { sessionId: 'ut-s1' });
    expect(md).toContain('帮我改这个文件');

    await invoke('chat_rename_session', { sessionId: 'ut-s1', title: '重命名标题' });
    const renamed = await invoke<PersistedChatSession | null>('chat_get_session', {
      sessionId: 'ut-s1',
    });
    expect(renamed).toBeDefined();

    expect(await invoke<number>('chat_estimate_size', {})).toBeGreaterThanOrEqual(0);
    expect(await invoke<number>('chat_prune', {})).toBeGreaterThanOrEqual(0);

    // Patches carry full before/after so revert works after restart.
    await invoke('chat_record_patch', {
      sessionId: 'ut-s1',
      userMessageId: 'ut-s1-u',
      path: 'a.md',
      beforeLen: 3,
      afterLen: 5,
      diff: 'diff',
      beforeContent: 'old',
      afterContent: 'newer',
    });
    const patches = await invoke<{ beforeContent: string; afterContent: string }[]>(
      'chat_list_patches',
      { sessionId: 'ut-s1' },
    );
    expect(patches.length).toBe(1);
    expect(patches[0]?.beforeContent).toBe('old');
    expect(patches[0]?.afterContent).toBe('newer');

    const wss = await invoke<{ workspaceKey: string }[]>('chat_list_workspaces', {});
    expect(wss.some((w) => w.workspaceKey === wsKey)).toBe(true);

    // Pagination: offset beyond range returns empty, limit respected.
    const page2 = await invoke<unknown[]>('chat_list_sessions', {
      workspaceKey: wsKey,
      limit: 10,
      offset: 999,
    });
    expect(page2.length).toBe(0);

    expect(await invoke<boolean>('chat_delete_session', { sessionId: 'ut-s1' })).toBe(true);
    expect(await invoke('chat_get_session', { sessionId: 'ut-s1' })).toBeNull();
    expect(await invoke<unknown[]>('chat_list_patches', { sessionId: 'ut-s1' })).toEqual([]);
  });
});
