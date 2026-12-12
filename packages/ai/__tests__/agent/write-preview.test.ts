import { describe, expect, it } from 'vitest';

import { isWriteToolResult, resolveWriteDiffPreview } from '../../src/agent/write-preview';
import { isToolCallsFinish, toOpenAiMessages } from '../../src/transport/agent-message';

describe('write-preview', () => {
  it('detects write_file result', () => {
    expect(isWriteToolResult(JSON.stringify({ bytesWritten: 12, path: 'a.md' }))).toBe(true);
  });

  it('detects apply_patch result', () => {
    expect(isWriteToolResult(JSON.stringify({ written: ['a.md'] }))).toBe(true);
  });

  it('ignores read results', () => {
    expect(isWriteToolResult(JSON.stringify({ content: 'hello' }))).toBe(false);
  });

  it('returns undefined for edit_file without oldString in string mode', async () => {
    const diff = await resolveWriteDiffPreview(
      'edit_file',
      { path: 'notes.md', oldString: '', newString: 'x' },
      { workspaceRoot: '/', sessionId: 's1', shellEnabled: false, askPermission: async () => true },
    );
    expect(diff).toBeUndefined();
  });
});

describe('agent-message', () => {
  it('maps tool messages to OpenAI format', () => {
    const messages = toOpenAiMessages([
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'c1', name: 'read_file', arguments: '{"path":"a.md"}' }],
      },
      { role: 'tool', content: 'ok', toolCallId: 'c1' },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[1]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'c1' }] });
    expect(messages[2]).toMatchObject({ role: 'tool', tool_call_id: 'c1' });
  });

  it('recognizes tool call finish reasons', () => {
    expect(isToolCallsFinish('tool_calls')).toBe(true);
    expect(isToolCallsFinish('tool-calls')).toBe(true);
    expect(isToolCallsFinish('stop')).toBe(false);
  });
});
