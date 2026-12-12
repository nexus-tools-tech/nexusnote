import { describe, expect, it } from 'vitest';
import {
  compactHistory,
  compactToolResult,
  pruneAgentMessages,
  MAX_TOOL_RESULT_CHARS,
  MAX_PRUNED_TOOL_CHARS,
} from '../../src/agent/context-compactor';
import type { AgentChatMessage } from '../../src/transport/agent-message';

describe('context-compactor', () => {
  it('compacts oversized single tool results', () => {
    const huge = 'a'.repeat(MAX_TOOL_RESULT_CHARS + 500);
    const compacted = compactToolResult(huge);
    expect(compacted.length).toBeLessThan(huge.length);
    expect(compacted).toContain('[truncated for context budget]');
  });

  it('preserves recent tool outputs while pruning older tool outputs', () => {
    const olderHuge = 'OLD_DATA_'.repeat(1000);
    const recentHuge1 = 'RECENT_1_'.repeat(1000);
    const recentHuge2 = 'RECENT_2_'.repeat(1000);

    const messages: AgentChatMessage[] = [
      { role: 'user', content: 'analyze file' },
      { role: 'assistant', content: 'reading 1', toolCalls: [{ id: '1', name: 'read_file', arguments: '{}' }] },
      { role: 'tool', toolCallId: '1', content: olderHuge },
      { role: 'assistant', content: 'reading 2', toolCalls: [{ id: '2', name: 'read_file', arguments: '{}' }] },
      { role: 'tool', toolCallId: '2', content: recentHuge1 },
      { role: 'assistant', content: 'reading 3', toolCalls: [{ id: '3', name: 'read_file', arguments: '{}' }] },
      { role: 'tool', toolCallId: '3', content: recentHuge2 },
    ];

    const pruned = pruneAgentMessages(messages);
    expect(pruned).toHaveLength(messages.length);

    // Oldest tool output (index 2) should be pruned to MAX_PRUNED_TOOL_CHARS
    const prunedOld = pruned[2].content!;
    expect(prunedOld).toContain('[earlier tool output pruned for context budget]');
    expect(prunedOld.length).toBeLessThanOrEqual(MAX_PRUNED_TOOL_CHARS + 100);

    // Recent tool outputs (index 4 and 6) should retain up to MAX_TOOL_RESULT_CHARS
    const recent1 = pruned[4].content!;
    expect(recent1).toContain('[output truncated for context budget]');
    expect(recent1.length).toBeGreaterThan(MAX_PRUNED_TOOL_CHARS);
  });
});
