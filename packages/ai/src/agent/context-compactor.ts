import type { ChatMessage } from '../transport/types';
import type { AgentChatMessage } from '../transport/agent-message';

export const MAX_TOOL_RESULT_CHARS = 8000;
export const MAX_PRUNED_TOOL_CHARS = 2000;
export const MAX_RECENT_TOOL_MESSAGES_TO_PRESERVE = 2;
export const MAX_HISTORY_MESSAGES = 40;

export function compactToolResult(output: string): string {
  if (output.length <= MAX_TOOL_RESULT_CHARS) return output;
  return `${output.slice(0, MAX_TOOL_RESULT_CHARS)}\n...[truncated for context budget]`;
}

export function compactHistory(messages: ChatMessage[]): ChatMessage[] {
  if (messages.length <= MAX_HISTORY_MESSAGES) return messages;
  const head = messages.slice(0, 4);
  const tail = messages.slice(-(MAX_HISTORY_MESSAGES - 4));
  return [
    ...head,
    { role: 'user', content: '[Earlier conversation summarized for context budget]' },
    ...tail,
  ];
}

/**
 * OpenCode-style session compaction: prunes older tool execution outputs from agent context.
 * The most recent tool calls are preserved (up to MAX_TOOL_RESULT_CHARS),
 * while earlier tool outputs are trimmed to MAX_PRUNED_TOOL_CHARS (default 2000)
 * to prevent context explosion and reserve credit exhaustion during multi-turn loops.
 */
export function pruneAgentMessages(messages: AgentChatMessage[]): AgentChatMessage[] {
  const toolIndices: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === 'tool') {
      toolIndices.push(i);
    }
  }

  const recentToolIndices = new Set(
    toolIndices.slice(-MAX_RECENT_TOOL_MESSAGES_TO_PRESERVE),
  );

  return messages.map((msg, index) => {
    if (msg.role !== 'tool') return msg;

    const content = msg.content ?? '';
    if (recentToolIndices.has(index)) {
      if (content.length <= MAX_TOOL_RESULT_CHARS) return msg;
      return {
        ...msg,
        content: `${content.slice(0, MAX_TOOL_RESULT_CHARS)}\n...[output truncated for context budget]`,
      };
    }

    if (content.length <= MAX_PRUNED_TOOL_CHARS) return msg;
    return {
      ...msg,
      content: `${content.slice(0, MAX_PRUNED_TOOL_CHARS)}\n...[earlier tool output pruned for context budget]`,
    };
  });
}
