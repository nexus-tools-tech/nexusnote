/**
 * Full-text search store — wraps FTS5 backend search with UI state management.
 */

import { invoke } from '@nexus-note/ipc';
import type { SearchHit } from '@nexus-note/ipc';
import { listen } from '@tauri-apps/api/event';
import { getLogger, journalInfo, journalError, journalEvery, errorFields } from '@nexus-note/logger'
import {
  getActiveSidebarView,
  getSidebarVisible,
  setActiveSidebarView,
  setSidebarVisible,
} from './ui.svelte';

const log = getLogger('Search');

let query = $state('');
let results = $state<SearchHit[]>([]);
let isSearching = $state(false);
let selectedIndex = $state(0);
let indexProgress = $state<{ done: number; total: number } | null>(null);

const hasResults = $derived(results.length > 0);
const hasQuery = $derived(query.trim().length > 0);

let searchSeq = 0;

export async function doSearch(q?: string): Promise<void> {
  ensureIndexProgressListener();
  const term = q ?? query;
  if (!term.trim()) {
    searchSeq++;
    results = [];
    isSearching = false;
    return;
  }
  const currentSeq = ++searchSeq;
  isSearching = true;
  log.debug('Running search', { query: term, seq: currentSeq });
  try {
    const hits = await invoke<SearchHit[]>('search', { query: term, limit: 50 });
    if (currentSeq !== searchSeq) {
      log.debug('Ignoring stale search results', { query: term, seq: currentSeq, latest: searchSeq });
      return;
    }
    results = hits;
    selectedIndex = 0;
    log.info('Search completed', { query: term, results: results.length });
    journalEvery('search.query', 1000, 'search.query', {
      queryLen: term.length,
      resultCount: results.length,
    });
  } catch (e) {
    if (currentSeq !== searchSeq) return;
    log.error('Search failed', {
      query: term,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
    journalError('search.failed', { queryLen: term.length, ...errorFields(e) });
    results = [];
  } finally {
    if (currentSeq === searchSeq) {
      isSearching = false;
    }
  }
}

export async function buildSearchIndex(root: string): Promise<void> {
  log.info('Building search index', { root });
  try {
    await invoke('build_index', { root });
    log.info('Search index build completed', { root });
  } catch (e) {
    log.error('Search index build failed', {
      root,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
  }
}

export function setQuery(q: string): void {
  query = q;
}

function clearSearchState(): void {
  searchSeq++;
  results = [];
  query = '';
  isSearching = false;
}

export function toggleSearchPanel(): void {
  if (getActiveSidebarView() === 'search' && getSidebarVisible()) {
    setSidebarVisible(false);
    clearSearchState();
    journalInfo('search.panel', { open: false, action: 'toggle' });
  } else {
    openSearchPanel('toggle');
  }
}

export function openSearchPanel(action: 'open' | 'toggle' = 'open'): void {
  setActiveSidebarView('search');
  setSidebarVisible(true);
  journalInfo('search.panel', { open: true, action });
}

export function closeSearchPanel(): void {
  clearSearchState();
  journalInfo('search.panel', { open: false, action: 'close' });
  if (getActiveSidebarView() === 'search') {
    setActiveSidebarView('explorer');
  }
}

export function selectNext(): void {
  if (results.length > 0) {
    selectedIndex = Math.min(selectedIndex + 1, results.length - 1);
  }
}

export function selectPrev(): void {
  selectedIndex = Math.max(selectedIndex - 1, 0);
}

export function getQuery() {
  return query;
}
export function getResults() {
  return results;
}
export function getIsSearching() {
  return isSearching;
}
export function getIsPanelOpen() {
  return getActiveSidebarView() === 'search' && getSidebarVisible();
}
export function getSelectedIndex() {
  return selectedIndex;
}
export function getHasResults() {
  return hasResults;
}
export function getHasQuery() {
  return hasQuery;
}
export function getIndexProgress() {
  return indexProgress;
}

let listenStarted = false;
function ensureIndexProgressListener(): void {
  if (listenStarted) return;
  listenStarted = true;
  try {
    listen<{ done: number; total: number }>('index-progress', (event) => {
      indexProgress = event.payload;
      log.trace('Index build progress', { done: event.payload.done, total: event.payload.total });
    }).catch(() => {
      log.warn('Failed to register index progress listener (will retry)');
      listenStarted = false;
    });
  } catch {
    log.warn('Index progress listener registration failed (will retry)');
    listenStarted = false;
  }
}
