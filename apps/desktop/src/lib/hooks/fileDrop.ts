import { getLogger, errorFields } from '@nexus-note/logger';
import { extensionFromPath, isSupportedExtension } from '@nexus-note/document-core';

const log = getLogger('FileDrop');

async function openDroppedPath(path: string): Promise<void> {
  const trimmed = path.trim();
  if (!trimmed) return;

  const ext = extensionFromPath(trimmed);
  const { openWorkspace } = await import('../stores/file-system.svelte');
  if (ext && isSupportedExtension(ext)) {
    // 拖入文件 → 新的文件工作区（全面关闭旧工作区，脏检查在 openWorkspace 内）
    log.info('Drop opens file workspace', { path: trimmed });
    await openWorkspace(trimmed, 'file');
    return;
  }
  // 否则视为文件夹拖入 → 新的文件夹工作区
  try {
    log.info('Drop opens folder workspace', { path: trimmed });
    await openWorkspace(trimmed, 'folder');
  } catch (e) {
    log.debug('Dropped path ignored', { path: trimmed, ...errorFields(e) });
  }
}

async function handleDroppedPaths(paths: string[]): Promise<void> {
  // 单工作区：只取第一个有效拖入，其余忽略（避免多区歧义）
  if (paths.length > 1) {
    log.info('Multiple paths dropped, only the first becomes the workspace', {
      count: paths.length,
    });
  }
  const first = paths[0];
  if (first) await openDroppedPath(first);
}

/** Listen for OS file drops onto the main window (Tauri). Drop == open workspace. */
export async function setupFileDropListener(): Promise<() => void> {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const unlisten = await getCurrentWindow().onDragDropEvent((event) => {
      if (event.payload.type === 'drop' && event.payload.paths.length > 0) {
        void handleDroppedPaths(event.payload.paths);
      }
    });
    log.info('File drop listener registered');
    return unlisten;
  } catch (err) {
    log.debug('File drop listener unavailable', { ...errorFields(err) });
    return () => {};
  }
}
