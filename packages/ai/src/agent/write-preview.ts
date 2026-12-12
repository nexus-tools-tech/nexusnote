import { invokeAgentTool, previewPatch } from './ipc-tools';
import { getLogger } from '@nexus-note/logger';
import type { ToolExecuteContext } from './types';

const log = getLogger('WritePreview');

/** Parse line numbers from JSON number or numeric string (matches Rust get_usize_any). */
function parseLineNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(1, Math.floor(value));
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    if (Number.isFinite(n)) return Math.max(1, Math.floor(n));
  }
  return undefined;
}

export async function resolveWriteDiffPreview(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecuteContext,
): Promise<string | undefined> {
  const path =
    typeof args.path === 'string' && args.path.trim()
      ? args.path.trim()
      : typeof args.filePath === 'string' && args.filePath.trim()
        ? args.filePath.trim()
        : typeof args.file_path === 'string' && args.file_path.trim()
          ? args.file_path.trim()
          : undefined;
  if (!path) {
    log.info('Write preview skipped', { toolName, reason: 'no_path' });
    return undefined;
  }

  log.info('Resolving write diff preview', { toolName, path });

  if (toolName === 'write_file') {
    const beforeRes = await invokeAgentTool('read_file', { path }, ctx.sessionId, ctx.shellEnabled);
    const before =
      beforeRes.ok ? ((beforeRes.result as { content?: string }).content ?? '') : '';
    const after = String(args.content ?? '');
    return previewPatch(path, before, after);
  }

  if (toolName === 'edit_file') {
    const startLine = parseLineNumber(args.startLine);
    if (startLine === undefined) {
      const oldString = String(args.oldString ?? '');
      if (!oldString) {
        log.info('Write preview skipped', { toolName, path, reason: 'missing_old_string' });
        return undefined;
      }
    }
    const beforeRes = await invokeAgentTool('read_file', { path }, ctx.sessionId, ctx.shellEnabled);
    if (!beforeRes.ok) {
      log.info('Write preview skipped', { toolName, path, reason: 'read_file_failed' });
      return undefined;
    }
    const before = (beforeRes.result as { content?: string }).content ?? '';
    if (startLine !== undefined) {
      const lines = before.split('\n');
      const start = startLine;
      const end = Math.max(start, parseLineNumber(args.endLine) ?? start);
      const replacement = String(args.newContent ?? '');
      const next = [
        ...lines.slice(0, start - 1),
        ...replacement.split('\n'),
        ...lines.slice(end),
      ].join('\n');
      return previewPatch(path, before, next);
    }
    const oldString = String(args.oldString ?? '');
    const newString = String(args.newString ?? '');
    const replaceAll = Boolean(args.replaceAll);
    const after = replaceAll
      ? before.split(oldString).join(newString)
      : before.replace(oldString, newString);
    return previewPatch(path, before, after);
  }

  if (toolName === 'apply_patch' && typeof args.patch === 'string') {
    log.info('Write preview using patch body', { toolName, path, patchLen: args.patch.length });
    return args.patch.slice(0, 4000);
  }

  log.info('Write preview skipped', { toolName, path, reason: 'unsupported_tool' });
  return undefined;
}

export function isWriteToolResult(output: string): boolean {
  if (!output.trim()) return false;
  try {
    const parsed = JSON.parse(output) as Record<string, unknown>;
    return (
      typeof parsed.beforeContent === 'string' ||
      Array.isArray(parsed.fileChanges) ||
      typeof parsed.bytesWritten === 'number' ||
      typeof parsed.diff === 'string' ||
      Array.isArray(parsed.written)
    );
  } catch {
    return output.includes('bytesWritten') || output.includes('"written"');
  }
}
