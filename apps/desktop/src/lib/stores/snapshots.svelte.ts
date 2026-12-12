/**
 * Version snapshot store — manages document version history snapshots.
 *
 * Phase 4 feature: pre-save snapshots allow browsing and restoring
 * earlier versions of a document.
 *
 * Architecture:
 *  - Snapshots are created in Rust (snapshots.rs) on each save
 *  - This store provides a reactive UI over the snapshot list
 *  - Users can browse, preview, restore, or delete snapshots
 */

import { invoke } from '@nexus-note/ipc';
import type { SnapshotSummary, SnapshotDetail } from '@nexus-note/ipc';
import { getPath, getText } from './doc-model.svelte';
import { getLogger, errorFields, beginJournalAction, journalInfo } from '@nexus-note/logger';
import { mapAppError } from '../errors/mapAppError';

const log = getLogger('Snapshots');

let snapshots = $state<SnapshotSummary[]>([]);
let isLoading = $state(false);
let isOpen = $state(false);
let selectedSnapshot = $state<SnapshotDetail | null>(null);
let previewContent = $state<string | null>(null);
let error = $state<string | null>(null);

// ── Actions ──────────────────────────────────────────────────────

export async function loadSnapshots(path: string): Promise<void> {
  if (!path) {
    snapshots = [];
    return;
  }
  isLoading = true;
  error = null;
  try {
    snapshots = await invoke<SnapshotSummary[]>('list_snapshots', {
      path,
      limit: 50,
    });
    log.debug('Loaded snapshot list', { path, count: snapshots.length });
  } catch (e) {
    log.error('Failed to load snapshots', {
      path,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
    error = mapAppError(e);
    snapshots = [];
  } finally {
    isLoading = false;
  }
}

export async function restoreSnapshot(id: number): Promise<string | null> {
  const action = beginJournalAction('snapshot.restore', { id });
  error = null;
  try {
    const detail = await invoke<SnapshotDetail | null>('get_snapshot', { id });
    if (detail) {
      log.info('Restored snapshot', { id, path: detail.path, label: detail.label });
      action.end('done', { id, path: detail.path, contentLen: detail.content.length });
      return detail.content;
    }
    action.end('missing', { id });
    return null;
  } catch (e) {
    log.error('Failed to restore snapshot', {
      id,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
    action.warn('failed', { id, ...errorFields(e) });
    error = mapAppError(e);
    return null;
  }
}

export async function deleteSnapshot(id: number): Promise<boolean> {
  const action = beginJournalAction('snapshot.delete', { id });
  try {
    const result = await invoke<boolean>('delete_snapshot', { id });
    if (result) {
      snapshots = snapshots.filter((s) => s.id !== id);
      log.debug('Deleted snapshot', { id });
      action.end('done', { id });
    } else {
      action.end('missing', { id });
    }
    return result;
  } catch (e) {
    log.error('Failed to delete snapshot', { id, ...errorFields(e) });
    action.warn('failed', { id, ...errorFields(e) });
    error = mapAppError(e);
    return false;
  }
}

export async function previewSnapshot(id: number): Promise<void> {
  const action = beginJournalAction('snapshot.preview', { id });
  error = null;
  try {
    const detail = await invoke<SnapshotDetail | null>('get_snapshot', { id });
    if (detail) {
      selectedSnapshot = detail;
      previewContent = detail.content;
      action.end('done', { id, path: detail.path, contentLen: detail.content.length });
    } else {
      action.end('missing', { id });
    }
  } catch (e) {
    log.error('Failed to preview snapshot', { id, ...errorFields(e) });
    action.warn('failed', { id, ...errorFields(e) });
    error = mapAppError(e);
  }
}

export function clearPreview(): void {
  selectedSnapshot = null;
  previewContent = null;
}

export function openPanel(): void {
  isOpen = true;
  const path = getPath();
  journalInfo('snapshot.panel.open', { path: path ?? undefined });
  if (path) {
    loadSnapshots(path);
  }
}

export function closePanel(): void {
  isOpen = false;
  clearPreview();
}

export function togglePanel(): void {
  if (isOpen) {
    closePanel();
  } else {
    openPanel();
  }
}

// ── Accessors ────────────────────────────────────────────────────

export function getSnapshots() {
  return snapshots;
}
export function getIsLoading() {
  return isLoading;
}
export function getIsOpen() {
  return isOpen;
}
export function getSelectedSnapshot() {
  return selectedSnapshot;
}
export function getPreviewContent() {
  return previewContent;
}
export function getError() {
  return error;
}
export function getSnapshotCount() {
  return snapshots.length;
}
