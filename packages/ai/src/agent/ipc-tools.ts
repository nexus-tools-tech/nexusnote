import type { AgentToolResponse } from './ipc-types';

export async function invokeAgentTool(
  tool: string,
  arguments_: Record<string, unknown>,
  sessionId: string,
  shellEnabled: boolean,
): Promise<AgentToolResponse> {
  const { invoke } = await import('@nexus-note/ipc');
  return invoke<AgentToolResponse>('agent_tool_execute', {
    request: {
      tool,
      arguments: arguments_,
      sessionId,
      shellEnabled,
    },
  });
}

export async function previewPatch(path: string, before: string, after: string): Promise<string> {
  const { invoke } = await import('@nexus-note/ipc');
  const result = await invoke<{ diff: string }>('agent_preview_patch', { request: { path, before, after } });
  return result.diff;
}

export async function revertAgentSession(sessionId: string): Promise<number> {
  const { invoke } = await import('@nexus-note/ipc');
  const result = await invoke<{ revertedFiles: number }>('agent_revert_session', { sessionId });
  return result.revertedFiles;
}
