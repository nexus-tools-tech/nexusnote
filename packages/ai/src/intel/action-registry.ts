import { getLogger, errorFields } from '@nexus-note/logger';

import { invokeAgentTool } from '../agent/ipc-tools';
import type { ActionDescriptor, ActionResult, WorkbenchSnapshot } from './types';

const log = getLogger('AI:ActionRegistry');

async function runTool(
  tool: string,
  input: Record<string, unknown>,
  snapshot: WorkbenchSnapshot,
): Promise<ActionResult> {
  const sessionId = snapshot.workspace?.rootPath
    ? `action-${snapshot.workspace.rootPath}`
    : 'action-default';
  try {
    const res = await invokeAgentTool(tool, input, sessionId, false);
    if (!res.ok) {
      return { ok: false, error: res.error ?? `${tool} failed` };
    }
    return {
      ok: true,
      output: typeof res.result === 'string' ? res.result : JSON.stringify(res.result, null, 2),
    };
  } catch (err) {
    log.error('Action tool invoke failed', {
      tool,
      ...errorFields(err),
    });
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

const actions: ActionDescriptor[] = [
  {
    name: 'read_file',
    description: 'Read a workspace file',
    risk: 'read',
    execute: async (ctx, input) => {
      const args = (input ?? {}) as Record<string, unknown>;
      const path = String(args.path ?? ctx.document?.path ?? '');
      if (!path) return { ok: false, error: 'path required' };
      return runTool('read_file', { path }, ctx);
    },
  },
  {
    name: 'write_file',
    description: 'Write a workspace file',
    risk: 'write',
    execute: async (ctx, input) => {
      const args = (input ?? {}) as Record<string, unknown>;
      const path = String(args.path ?? '');
      const content = String(args.content ?? '');
      if (!path) return { ok: false, error: 'path required' };
      return runTool('write_file', { path, content }, ctx);
    },
  },
  {
    name: 'list_dir',
    description: 'List workspace directory',
    risk: 'read',
    execute: async (ctx, input) => {
      const args = (input ?? {}) as Record<string, unknown>;
      return runTool('list_dir', { path: String(args.path ?? '.') }, ctx);
    },
  },
  {
    name: 'grep_content',
    description: 'Search file contents in workspace',
    risk: 'read',
    execute: async (ctx, input) => {
      const args = (input ?? {}) as Record<string, unknown>;
      return runTool(
        'grep_content',
        {
          pattern: String(args.pattern ?? ''),
          path: String(args.path ?? '.'),
        },
        ctx,
      );
    },
  },
];

export function listActions(): ActionDescriptor[] {
  return [...actions];
}

export function getAction(name: string): ActionDescriptor | undefined {
  return actions.find((a) => a.name === name);
}

export async function executeAction(
  name: string,
  ctx: WorkbenchSnapshot,
  input: unknown,
): Promise<ActionResult> {
  const action = getAction(name);
  if (!action) return { ok: false, error: `Unknown action: ${name}` };
  return action.execute(ctx, input);
}
