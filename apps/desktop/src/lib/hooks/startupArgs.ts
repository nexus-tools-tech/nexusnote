import { getLogger, errorFields } from '@nexus-note/logger';
import { isSupportedExtension, extensionFromPath } from '@nexus-note/document-core';
import hostExtension from '@nexus-note/host-extension';
import { openWorkspace, getCurrentWorkspace } from '../stores/file-system.svelte';

const log = getLogger('StartupArgs');

function normalizeArg(arg: string): string {
  return arg.replace(/^"+|"+$/g, '').trim();
}

function isExecutablePath(arg: string): boolean {
  return /\.exe$/i.test(arg);
}

function isDeepLinkArg(arg: string): boolean {
  return (
    arg.includes('nexusnote://') ||
    arg.includes('login-success')
  );
}

/** Pick the first supported document path from process argv. */
export function extractDocumentPath(args: string[]): string | null {
  for (const raw of args) {
    if (!raw || raw.startsWith('-')) continue;
    const arg = normalizeArg(raw);
    if (!arg || isExecutablePath(arg) || isDeepLinkArg(arg)) continue;
    const ext = extensionFromPath(arg);
    if (ext && isSupportedExtension(ext)) {
      return arg;
    }
  }
  return null;
}

/** @deprecated */
export const extractMarkdownPath = extractDocumentPath;

/** 文件优先，其次把第一个像路径的参数视为文件夹工作区 */
function extractWorkspaceTarget(args: string[]): { path: string; kind: 'folder' | 'file' } | null {
  const doc = extractDocumentPath(args);
  if (doc) return { path: doc, kind: 'file' };
  for (const raw of args) {
    if (!raw || raw.startsWith('-')) continue;
    const arg = normalizeArg(raw);
    if (!arg || isExecutablePath(arg) || isDeepLinkArg(arg)) continue;
    // 启发式：含路径分隔符或盘符/点开头，且不是 --flag
    if (/[/\\]/.test(arg) || /^[a-zA-Z]:/.test(arg) || arg.startsWith('.')) {
      const ext = extensionFromPath(arg);
      if (ext) {
        return { path: arg, kind: 'file' };
      }
      return { path: arg, kind: 'folder' };
    }
  }
  return null;
}

export async function revealMainWindow(): Promise<void> {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    try {
      await win.unminimize();
    } catch {
      /* ignore if unminimize not supported or already normal */
    }
    await win.show();
    await win.setFocus();
  } catch {
    // web preview mode
  }
}

export async function handleAppOpenArgs(
  args: string[],
  options: { reveal?: boolean; isStartup?: boolean } = {},
): Promise<void> {
  if (!args?.length) return;

  if (options.reveal) {
    void revealMainWindow();
  }

  const target = extractWorkspaceTarget(args);
  if (target) {
    log.info('Opening workspace/document from args', { target, isStartup: options.isStartup });

    // 非冷启动（应用已在运行）且目标是文件时：
    // 直接在现有工作区作为 Tab 打开/激活，避免销毁工作区及触发未保存检查
    if (!options.isStartup && target.kind === 'file') {
      const curWs = getCurrentWorkspace();
      if (!curWs) {
        await openWorkspace(target.path, 'file');
      } else {
        const docModel = await import('../stores/doc-model.svelte');
        await docModel.tryOpenDocumentPath(target.path);
      }
    } else {
      await openWorkspace(target.path, target.kind);
    }

    if (options.reveal) {
      await revealMainWindow();
    }
    return;
  }

  await hostExtension.handleDeepLinkArgs(args);
}

export async function setupStartupArgsListeners(): Promise<() => void> {
  let active = true;
  const cleanups: Array<() => void> = [];

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');

    const startupArgs = await invoke<string[]>('get_startup_args');
    if (active && startupArgs.length > 0) {
      await handleAppOpenArgs(startupArgs, { reveal: false, isStartup: true });
    }

    const unlisten = await listen<string[]>('app-open', async (event) => {
      if (!active) return;
      log.info('Received app-open event', { payload: event.payload });
      await handleAppOpenArgs(event.payload, { reveal: true, isStartup: false });
    });
    cleanups.push(unlisten);
  } catch (err) {
    log.debug('Startup args listener unavailable (non-Tauri environment)', { ...errorFields(err) });
  }

  return () => {
    active = false;
    for (const fn of cleanups) fn();
  };
}
