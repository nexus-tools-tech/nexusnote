import type { JSONValue } from './types';

/** Extended message format for agent multi-turn tool calling (OpenAI-compatible). */
export interface AgentChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  toolCallId?: string;
  toolCalls?: AgentToolCallRef[];
}

export interface AgentToolCallRef {
  id: string;
  name: string;
  arguments: string;
}

export function toOpenAiMessages(
  messages: AgentChatMessage[],
  system?: string,
): JSONValue[] {
  const out: JSONValue[] = [];
  if (system?.trim()) {
    out.push({ role: 'system', content: system });
  }
  for (const m of messages) {
    if (m.role === 'tool') {
      out.push({
        role: 'tool',
        content: m.content,
        tool_call_id: m.toolCallId ?? '',
      });
      continue;
    }
    if (m.role === 'assistant' && m.toolCalls?.length) {
      out.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.arguments },
        })),
      });
      continue;
    }
    if (m.role === 'user' || m.role === 'assistant' || m.role === 'system') {
      out.push({ role: m.role, content: m.content });
    }
  }
  return out;
}

export function isToolCallsFinish(reason: string): boolean {
  const r = reason.toLowerCase();
  return r === 'tool_calls' || r === 'tool-calls' || r === 'tool_use';
}
