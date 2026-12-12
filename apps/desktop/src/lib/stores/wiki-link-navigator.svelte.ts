/**
 * Wiki-link navigator — resolves [[wiki links]] to actual file paths.
 *
 * Product doc §12 Phase 4: "双链、标签"
 */

import { openFile } from './doc-model.svelte';
import { invoke } from '@nexus-note/ipc';
import type { DirEntry } from '@nexus-note/ipc';
import { getLogger, errorFields } from '@nexus-note/logger';
import { t } from '@nexus-note/i18n';
import { getActiveWorkspace } from './file-system.svelte';

const log = getLogger('WikiLink');

// ── File index cache for wiki link resolution ─────────────────────

interface WikiTarget {
  /** Display text of the link */
  label: string;
  /** Resolved file path, or null if not found */
  resolvedPath: string | null;
  /** Status of resolution */
  status: 'unresolved' | 'resolving' | 'resolved' | 'not-found';
}

const wikiTargets = new Map<string, WikiTarget>();

function normalizeWikiTarget(target: string): string {
  return target.trim().replace(/\\/g, '/');
}

function normalizePathForCompare(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase();
}

/** Workspace-relative path without leading slash, lowercase. */
function relativePathFromRoot(entryPath: string, workspaceRoot: string): string {
  const entry = normalizePathForCompare(entryPath);
  const root = normalizePathForCompare(workspaceRoot).replace(/\/$/, '');
  if (entry === root) return '';
  const prefix = `${root}/`;
  if (entry.startsWith(prefix)) {
    return entry.slice(prefix.length);
  }
  return entry.split('/').pop() ?? entry;
}

function wikiTargetCandidates(clean: string): string[] {
  const base = clean.replace(/\\/g, '/').replace(/^\//, '');
  const withoutExt = base.replace(/\.(md|markdown|mdx)$/i, '');
  const candidates = new Set<string>();
  candidates.add(base);
  candidates.add(withoutExt);
  candidates.add(`${withoutExt}.md`);
  candidates.add(`${withoutExt}.markdown`);
  candidates.add(`${withoutExt}.mdx`);
  candidates.add(`${base}.md`);
  candidates.add(`${base}.markdown`);
  candidates.add(`${base}.mdx`);
  return [...candidates].map((c) => c.toLowerCase());
}

function entryMatchesWikiTarget(entry: DirEntry, workspaceRoot: string, clean: string): boolean {
  const rel = relativePathFromRoot(entry.path, workspaceRoot);
  const relLower = rel.toLowerCase();
  const nameLower = entry.name.toLowerCase();
  const targets = wikiTargetCandidates(clean);

  if (targets.includes(relLower)) return true;
  if (targets.includes(nameLower)) return true;

  const stem = relLower.replace(/\.(md|markdown|mdx)$/i, '');
  if (targets.includes(stem)) return true;

  return false;
}

async function collectFilesRecursive(dirPath: string): Promise<DirEntry[]> {
  const entries: DirEntry[] = await invoke('read_dir', { path: dirPath });
  const files: DirEntry[] = [];

  for (const entry of entries) {
    if (entry.isDir) {
      files.push(...(await collectFilesRecursive(entry.path)));
    } else {
      files.push(entry);
    }
  }

  return files;
}

let workspaceFileListCache: { root: string; files: DirEntry[]; at: number } | null = null;
const FILE_LIST_TTL_MS = 30_000;

function collectLoadedEntries(workspaceRoot: string): DirEntry[] {
  const ws = getActiveWorkspace();
  if (!ws || ws.rootPath !== workspaceRoot) return [];
  const files: DirEntry[] = [...ws.rootFiles];
  for (const dir of Object.values(ws.expandedDirs)) {
    files.push(...dir.entries);
  }
  return files;
}

function resolveStubPath(workspaceRoot: string, clean: string): string {
  const normalized = clean.replace(/\\/g, '/').replace(/^\//, '');
  const withExt = /\.(md|markdown|mdx)$/i.test(normalized)
    ? normalized
    : `${normalized}.md`;
  const sep = workspaceRoot.includes('\\') ? '\\' : '/';
  const root = workspaceRoot.replace(/[/\\]+$/, '');
  return withExt.includes('/')
    ? `${root}${sep}${withExt.replace(/\//g, sep)}`
    : `${root}${sep}${withExt}`;
}

export function findWikiPathInLoadedTree(target: string): string | null {
  const clean = normalizeWikiTarget(target);
  if (!clean) return null;
  const cached = wikiTargets.get(clean);
  if (cached?.status === 'resolved' && cached.resolvedPath) return cached.resolvedPath;
  const ws = getActiveWorkspace();
  if (!ws) return null;
  const found = collectLoadedEntries(ws.rootPath).find(
    (e) => !e.isDir && entryMatchesWikiTarget(e, ws.rootPath, clean),
  );
  return found?.path ?? null;
}

async function listWorkspaceMarkdownFiles(workspaceRoot: string): Promise<DirEntry[]> {
  if (
    workspaceFileListCache &&
    workspaceFileListCache.root === workspaceRoot &&
    Date.now() - workspaceFileListCache.at < FILE_LIST_TTL_MS
  ) {
    return workspaceFileListCache.files;
  }
  const files = await collectFilesRecursive(workspaceRoot);
  workspaceFileListCache = { root: workspaceRoot, files, at: Date.now() };
  return files;
}

/** Resolve a wiki target to a path without navigating. */
export async function resolveWikiLinkPath(
  target: string,
  workspaceRoot: string | null,
): Promise<string | null> {
  const clean = normalizeWikiTarget(target);
  if (!clean) return null;
  const cached = wikiTargets.get(clean);
  if (cached?.status === 'resolved' && cached.resolvedPath) return cached.resolvedPath;
  const loaded = findWikiPathInLoadedTree(clean);
  if (loaded) {
    wikiTargets.set(clean, { label: target, resolvedPath: loaded, status: 'resolved' });
    return loaded;
  }
  if (!workspaceRoot) return null;
  try {
    const entries = await listWorkspaceMarkdownFiles(workspaceRoot);
    const exact = entries.find((e) => !e.isDir && entryMatchesWikiTarget(e, workspaceRoot, clean));
    if (exact) {
      wikiTargets.set(clean, { label: target, resolvedPath: exact.path, status: 'resolved' });
      return exact.path;
    }
  } catch (e) {
    log.debug('Failed to resolve wiki link path', { target, ...errorFields(e) });
  }
  return null;
}

async function createStubWikiFile(workspaceRoot: string, clean: string): Promise<string> {
  const stubPath = resolveStubPath(workspaceRoot, clean);
  await invoke('save_file', {
    path: stubPath,
    content: `# ${clean.split('/').pop() ?? clean}\n\n`,
    baseHash: '0000000000000000',
  });
  wikiTargets.set(clean, { label: clean, resolvedPath: stubPath, status: 'resolved' });
  workspaceFileListCache = null;
  return stubPath;
}

/**
 * Navigate to a wiki link target.
 * Strategy:
 * 1. Try exact filename match in known directory files
 * 2. Try fuzzy match (.md extension variations)
 * 3. If not found, create a new stub file and open it
 */
export async function navigateWikiLink(
  target: string,
  workspaceRoot: string | null,
): Promise<void> {
  const clean = normalizeWikiTarget(target);
  if (!clean) {
    log.warn('Wiki link target is empty');
    return;
  }

  log.info('Navigating to wiki link', { target, clean, workspaceRoot });

  const cached = wikiTargets.get(clean);
  if (cached?.status === 'resolved' && cached.resolvedPath) {
    log.debug('Wiki link cache hit', { target, resolvedPath: cached.resolvedPath });
    await openFile(cached.resolvedPath);
    return;
  }

  wikiTargets.set(clean, { label: target, resolvedPath: null, status: 'resolving' });

  let foundPath: string | null = null;

  if (workspaceRoot) {
    try {
      const entries = await collectFilesRecursive(workspaceRoot);
      const exact = entries.find((e) => entryMatchesWikiTarget(e, workspaceRoot, clean));
      if (exact) {
        foundPath = exact.path;
      }
    } catch (e) {
      log.debug('Failed to read workspace directory (will try direct open)', {
        target,
        ...errorFields(e),
      });
    }
  }

  if (foundPath) {
    wikiTargets.set(clean, { label: target, resolvedPath: foundPath, status: 'resolved' });
    await openFile(foundPath);
    return;
  }

  if (workspaceRoot) {
    let confirmed = false;
    try {
      const { ask } = await import('@tauri-apps/plugin-dialog');
      confirmed = await ask(t('wiki.createStubConfirm', { target: clean }), {
        title: t('wiki.createStubConfirm', { target: clean }),
        kind: 'info',
      });
    } catch (e) {
      log.debug('Desktop confirm dialog unavailable', { ...errorFields(e) });
      confirmed = false;
    }
    if (!confirmed) {
      wikiTargets.set(clean, { label: target, resolvedPath: null, status: 'not-found' });
      return;
    }
    try {
      const stubPath = await createStubWikiFile(workspaceRoot, clean);
      log.info('Created stub wiki file', { target, stubPath });
      await openFile(stubPath);
      return;
    } catch (e) {
      log.warn('Failed to create stub wiki file', { target, clean, ...errorFields(e) });
    }
  }

  wikiTargets.set(clean, { label: target, resolvedPath: null, status: 'not-found' });
  log.warn('Wiki link target not found', { target, clean, workspaceRoot });
}

/** Get resolution status for a wiki target (for UI feedback). */
export function getWikiTargetStatus(target: string): WikiTarget | undefined {
  return wikiTargets.get(normalizeWikiTarget(target));
}

/** Invalidate the wiki link cache (e.g., when files change). */
export function invalidateWikiLinkCache(): void {
  wikiTargets.clear();
  workspaceFileListCache = null;
}
