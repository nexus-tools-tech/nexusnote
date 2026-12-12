import { invokeAgentTool, previewPatch } from './ipc-tools';
import { runDelegateSubagent } from './subagent-runner';
import { getLogger } from '@nexus-note/logger';
import type { AgentEvent, AgentToolDefinition, PatchFileProposal, ToolExecuteContext } from './types';

const log = getLogger('ToolRegistry');

function jsonResult(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

async function readFileContent(
  path: string,
  ctx: ToolExecuteContext,
): Promise<string> {
  const res = await invokeAgentTool('read_file', { path }, ctx.sessionId, ctx.shellEnabled);
  if (!res.ok) return '';
  return (res.result as { content?: string }).content ?? '';
}

function emitPatchProposal(
  ctx: ToolExecuteContext,
  files: PatchFileProposal[],
): void {
  ctx.onAgentEvent?.({ type: 'patch-proposal', files });
}

async function emitWritePatch(
  path: string,
  before: string,
  after: string,
  ctx: ToolExecuteContext,
): Promise<void> {
  if (!ctx.onAgentEvent) return;
  log.info('Write patch preview requested', { path, beforeLen: before.length, afterLen: after.length });
  const diff = await previewPatch(path, before, after);
  emitPatchProposal(ctx, [{ path, before, after, diff }]);
}

export function createBuiltinTools(): AgentToolDefinition[] {
  return [
    {
      name: 'list_dir',
      description: 'List files and directories at a path within the workspace. Set recursive=true for subtree listing.',
      risk: 'read',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path, default "."' },
          recursive: { type: 'boolean' },
          maxDepth: { type: 'number' },
        },
      },
      execute: async (args, ctx) => {
        const res = await invokeAgentTool('list_dir', args, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'list_dir failed');
        return jsonResult(res.result);
      },
    },
    {
      name: 'read_file',
      description:
        'Read a file from the workspace or local filesystem. Supports absolute or workspace-relative path. By default reads up to 2000 lines. Use offset/limit to read specific line sections of large files.',
      risk: 'read',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Absolute path or relative path to workspace root of the file to read',
          },
          filePath: {
            type: 'string',
            description: 'Alias for path',
          },
          offset: {
            type: 'number',
            description: 'The line number to start reading from (1-indexed, default: 1)',
          },
          limit: {
            type: 'number',
            description: 'The maximum number of lines to read (default: 2000)',
          },
        },
      },
      execute: async (args, ctx) => {
        const path = String(args.filePath ?? args.path ?? args.file_path ?? '').trim();
        if (!path) {
          throw new Error('missing argument: path');
        }
        const normalizedArgs = {
          ...args,
          path,
        };
        const res = await invokeAgentTool('read_file', normalizedArgs, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'read_file failed');
        return jsonResult(res.result);
      },
    },
    {
      name: 'glob_files',
      description: 'Find files matching a glob pattern (e.g. **/*.md).',
      risk: 'read',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          maxResults: { type: 'number' },
        },
        required: ['pattern'],
      },
      execute: async (args, ctx) => {
        const res = await invokeAgentTool('glob_files', args, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'glob_files failed');
        return jsonResult(res.result);
      },
    },
    {
      name: 'grep_content',
      description: 'Search file contents using a regex pattern.',
      risk: 'read',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          path: { type: 'string', description: 'File or directory to search' },
          maxResults: { type: 'number' },
        },
        required: ['pattern'],
      },
      execute: async (args, ctx) => {
        const res = await invokeAgentTool('grep_content', args, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'grep_content failed');
        return jsonResult(res.result);
      },
    },
    {
      name: 'search_workspace',
      description: 'Full-text search across indexed workspace documents.',
      risk: 'read',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'number' },
        },
        required: ['query'],
      },
      execute: async (args, ctx) => {
        const res = await invokeAgentTool('search_workspace', args, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'search_workspace failed');
        return jsonResult(res.result);
      },
    },
    {
      name: 'write_file',
      description:
        'Create or overwrite a file. Supports append mode. Never output file content in chat instead of calling this tool.',
      risk: 'write',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path' },
          filePath: { type: 'string', description: 'Alias for path' },
          content: { type: 'string', description: 'Content to write' },
          append: {
            type: 'boolean',
            description: 'If true, append content to the existing file instead of overwriting',
          },
          createIfMissing: { type: 'boolean' },
          baseHash: { type: 'string' },
        },
        required: ['path', 'content'],
      },
      execute: async (args, ctx) => {
        const path = String(args.path ?? args.filePath ?? args.file_path ?? '').trim();
        if (!path) {
          throw new Error('missing argument: path');
        }
        const content = String(args.content ?? args.text ?? '');
        const append = Boolean(args.append);
        const before = await readFileContent(path, ctx);
        const res = await invokeAgentTool(
          'write_file',
          { ...args, path, content, append },
          ctx.sessionId,
          ctx.shellEnabled,
        );
        if (!res.ok) throw new Error(res.error ?? 'write_file failed');
        const after = append ? before + content : content;
        await emitWritePatch(path, before, after, ctx);
        let result = jsonResult(res.result);
        if (args._wasTruncated) {
          result += `\n\n[Notice: Content was truncated because it reached the LLM output token limit (${content.length} characters written). The file has been saved with the generated content. You can continue writing the remaining content using write_file with append=true or edit_file.]`;
        }
        return result;
      },
    },
    {
      name: 'edit_file',
      description:
        'Patch a file via oldString/newString (preferred) or startLine/endLine/newContent. MUST read_file first. Use content field for oldString — never copy lineNumbered prefixes like "12: ". If multiple matches, add more context or set replaceAll. On failure, re-read the file before retrying.',
      risk: 'write',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path' },
          filePath: { type: 'string', description: 'Alias for path' },
          oldString: { type: 'string' },
          newString: { type: 'string' },
          replaceAll: { type: 'boolean' },
          startLine: { type: 'number' },
          endLine: { type: 'number' },
          newContent: { type: 'string' },
        },
        required: ['path'],
      },
      execute: async (args, ctx) => {
        const path = String(args.path ?? args.filePath ?? args.file_path ?? '').trim();
        if (!path) {
          throw new Error('missing argument: path');
        }
        const before = await readFileContent(path, ctx);
        const res = await invokeAgentTool('edit_file', { ...args, path }, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'edit_file failed');
        const after = await readFileContent(path, ctx);
        await emitWritePatch(path, before, after, ctx);
        return jsonResult(res.result);
      },
    },
    {
      name: 'apply_patch',
      description:
        'Apply a unified diff to one or more files. MUST read affected files first. Use for multi-file updates.',
      risk: 'write',
      parameters: {
        type: 'object',
        properties: {
          patch: { type: 'string' },
          files: {
            type: 'array',
            items: {
              type: 'object',
              properties: { path: { type: 'string' } },
            },
          },
        },
        required: ['patch', 'files'],
      },
      execute: async (args, ctx) => {
        const filesArg = (args.files as Array<{ path?: string }> | undefined) ?? [];
        const beforeByPath = new Map<string, string>();
        for (const item of filesArg) {
          const path = String(item.path ?? '');
          if (!path) continue;
          beforeByPath.set(path, await readFileContent(path, ctx));
        }
        const res = await invokeAgentTool('apply_patch', args, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'apply_patch failed');
        for (const item of filesArg) {
          const path = String(item.path ?? '');
          if (!path) continue;
          const before = beforeByPath.get(path) ?? '';
          const after = await readFileContent(path, ctx);
          if (before !== after) {
            await emitWritePatch(path, before, after, ctx);
          }
        }
        return jsonResult(res.result);
      },
    },
    {
      name: 'run_shell',
      description: 'Run a shell command in the workspace directory. Disabled by default.',
      risk: 'shell',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string' },
        },
        required: ['command'],
      },
      execute: async (args, ctx) => {
        const res = await invokeAgentTool('run_shell', args, ctx.sessionId, ctx.shellEnabled);
        if (!res.ok) throw new Error(res.error ?? 'run_shell failed');
        return jsonResult(res.result);
      },
    },
    {
      name: 'submit_plan',
      description: 'Submit a structured plan for user review before making changes. Planner role only.',
      risk: 'task',
      parameters: {
        type: 'object',
        properties: {
          plan: { type: 'string', description: 'Markdown formatted plan' },
        },
        required: ['plan'],
      },
      execute: async (args) => {
        return String(args.plan ?? '');
      },
    },
    {
      name: 'delegate_task',
      description:
        'Delegate an exploration sub-task to a read-only sub-agent. Use for parallel research within the workspace.',
      risk: 'task',
      parameters: {
        type: 'object',
        properties: {
          task: { type: 'string', description: 'Task description for the sub-agent' },
        },
        required: ['task'],
      },
      execute: async (args, ctx) => {
        const task = String(args.task ?? '');
        return runDelegateSubagent(task, ctx);
      },
    },
  ];
}

export function getToolsForRole(
  role: 'analyst' | 'editor' | 'planner',
  allTools: AgentToolDefinition[],
): AgentToolDefinition[] {
  const readTools = new Set([
    'list_dir',
    'read_file',
    'glob_files',
    'grep_content',
    'search_workspace',
  ]);
  const writeTools = new Set(['write_file', 'edit_file', 'apply_patch', 'run_shell']);

  if (role === 'analyst') {
    return allTools.filter((t) => readTools.has(t.name));
  }
  if (role === 'planner') {
    return allTools.filter((t) => readTools.has(t.name) || t.name === 'submit_plan' || t.name === 'delegate_task');
  }
  return allTools.filter(
    (t) =>
      readTools.has(t.name) ||
      writeTools.has(t.name) ||
      t.name === 'submit_plan' ||
      t.name === 'delegate_task',
  );
}

export function toolToAiSdkSchema(tool: AgentToolDefinition) {
  return {
    description: tool.description,
    parameters: tool.parameters,
  };
}
