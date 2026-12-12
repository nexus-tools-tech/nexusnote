import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('AI:WorkspaceContext');

export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

export function containsPath(root: string, target: string): boolean {
  const r = normalizePath(root).toLowerCase();
  const t = normalizePath(target).toLowerCase();
  return t === r || t.startsWith(`${r}/`);
}

export async function syncWorkspaceRoot(root?: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const { invoke } = await import('@nexus-note/ipc');
    await invoke('agent_set_workspace_root', { root: root ?? null });
  } catch (err) {
    log.warn('Failed to sync workspace root', {
      ...errorFields(err),
    });
  }
}
