import type { PatchFileProposal } from '@nexus-note/ai';
import type { DocumentKind } from '@nexus-note/document-core';
import {
  AGENT_REVIEW_PATH,
  AGENT_REVIEW_TAB_ID,
  isAgentReviewTab,
  reviewTabLabel,
} from '../agent/review-tab';
import { docUi, setTabList, appendTab, patchTabById, setActiveTabId } from './doc-model.svelte';
import { journalInfo } from '@nexus-note/logger';

const REVIEW_TAB_KIND: DocumentKind = { family: 'text', subtype: 'markdown' };

let reviewFiles = $state<PatchFileProposal[]>([]);
let activeReviewIndex = $state(0);

export function dedupePatches(patches: PatchFileProposal[]): PatchFileProposal[] {
  const map = new Map<string, PatchFileProposal>();
  for (const patch of patches) {
    const existing = map.get(patch.path);
    if (existing) {
      map.set(patch.path, {
        ...patch,
        before: existing.before,
      });
    } else {
      map.set(patch.path, patch);
    }
  }
  return [...map.values()];
}

/** Freeze immutable before snapshots; after comes from agent write result only. */
function freezeReviewFiles(patches: PatchFileProposal[]): PatchFileProposal[] {
  return dedupePatches(patches)
    .filter((file) => file.before !== file.after)
    .map((file) => ({
      path: file.path,
      before: file.before,
      after: file.after,
      diff: file.diff,
    }));
}

function mountReviewTab(files: PatchFileProposal[]): void {
  const tab = {
    id: AGENT_REVIEW_TAB_ID,
    path: AGENT_REVIEW_PATH,
    fileName: reviewTabLabel(files.map((f) => f.path)),
    text: '',
    baseHash: '',
    dirty: false,
    kind: REVIEW_TAB_KIND,
    editable: false,
  };

  const exists = docUi.tabs.some((t) => t.id === AGENT_REVIEW_TAB_ID);
  if (exists) {
    patchTabById(AGENT_REVIEW_TAB_ID, () => tab, 'agent.review.mount');
  } else {
    appendTab(tab, 'agent.review.mount');
  }
  setActiveTabId(AGENT_REVIEW_TAB_ID, 'agent.review.mount');
}

function unmountReviewTab(): void {
  const idx = docUi.tabs.findIndex((t) => t.id === AGENT_REVIEW_TAB_ID);
  if (idx === -1) return;

  const wasActive = docUi.activeTabId === AGENT_REVIEW_TAB_ID;
  const nextTabs = docUi.tabs.filter((t) => t.id !== AGENT_REVIEW_TAB_ID);
  let nextActiveId = docUi.activeTabId;

  if (wasActive) {
    nextActiveId = nextTabs[Math.min(idx, Math.max(0, nextTabs.length - 1))]?.id ?? null;
  } else if (nextActiveId && !nextTabs.some((t) => t.id === nextActiveId)) {
    nextActiveId = nextTabs[nextTabs.length - 1]?.id ?? null;
  }

  setTabList(nextTabs, 'agent.review.unmount', { allowDrop: true });
  setActiveTabId(nextActiveId, 'agent.review.unmount');
}

export function openAgentReview(patches: PatchFileProposal[]): void {
  const files = freezeReviewFiles(patches);
  if (files.length === 0) return;
  reviewFiles = files;
  activeReviewIndex = 0;
  journalInfo('agent.review.open', { fileCount: files.length });
  mountReviewTab(files);
}

export function closeAgentReview(): void {
  journalInfo('agent.review.close', { fileCount: reviewFiles.length });
  reviewFiles = [];
  activeReviewIndex = 0;
  unmountReviewTab();
}

export function isAgentReviewTabActive(): boolean {
  const active = docUi.tabs.find((t) => t.id === docUi.activeTabId) ?? null;
  return isAgentReviewTab(active);
}

export function isAgentReviewOpen(): boolean {
  return docUi.tabs.some((t) => isAgentReviewTab(t));
}

export function getReviewFiles(): PatchFileProposal[] {
  return reviewFiles;
}

export function getActiveReviewFile(): PatchFileProposal | null {
  return reviewFiles[activeReviewIndex] ?? null;
}

export function getActiveReviewIndex(): number {
  return activeReviewIndex;
}

export function selectReviewFile(index: number): void {
  if (index < 0 || index >= reviewFiles.length) return;
  activeReviewIndex = index;
}

export function selectReviewFileByPath(path: string): void {
  const index = reviewFiles.findIndex((f) => f.path === path);
  if (index >= 0) activeReviewIndex = index;
}
