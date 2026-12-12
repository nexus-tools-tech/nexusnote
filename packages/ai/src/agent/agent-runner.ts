import { getLogger, errorFields } from '@nexus-note/logger';

import { PermissionGate } from './permission-gate';
import { runAgentLoop, replyAgentPermission } from './agent-loop';
import type { AgentConfig, AgentEvent, PermissionReply, RunAgentParams } from './types';

export { replyAgentPermission };

const log = getLogger('AI:AgentRunner');

const DEFAULT_CONFIG: AgentConfig = {
  role: 'editor',
  maxSteps: 50,
  shellEnabled: false,
};

let activePermissionGate: PermissionGate | null = null;

export async function* runAgent(params: RunAgentParams): AsyncGenerator<AgentEvent> {
  const config: AgentConfig = {
    ...DEFAULT_CONFIG,
    role:
      params.request.role ??
      params.config?.role ??
      params.prefs.agentDefaultRole ??
      DEFAULT_CONFIG.role,
    maxSteps: params.prefs.agentMaxSteps ?? params.config?.maxSteps ?? DEFAULT_CONFIG.maxSteps,
    shellEnabled:
      params.prefs.agentShellEnabled ?? params.config?.shellEnabled ?? DEFAULT_CONFIG.shellEnabled,
  };

  const permissionEvents: AgentEvent[] = [];

  const permissionGate = new PermissionGate(params.prefs, config.role, (request) => {
    permissionEvents.push({ type: 'permission-request', request });
    params.onPermissionRequest?.(request);
  });

  activePermissionGate = permissionGate;

  const loop = runAgentLoop({ ...params, config, permissionGate });

  try {
    for await (const event of loop) {
      while (permissionEvents.length) {
        yield permissionEvents.shift()!;
      }
      yield event;
    }

    while (permissionEvents.length) {
      yield permissionEvents.shift()!;
    }
  } catch (err) {
    log.error('Agent runner failed', {
      role: config.role,
      ...errorFields(err),
    });
    throw err;
  } finally {
    activePermissionGate = null;
  }
}

export function replyPermission(id: string, reply: PermissionReply): boolean {
  if (activePermissionGate?.reply(id, reply)) {
    return true;
  }
  return replyAgentPermission(id, reply);
}
