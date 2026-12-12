import type { TabState } from '@nexus-note/document-core';

/** Virtual tab id/path — not a real file on disk. */
export const AGENT_REVIEW_TAB_ID = 'tab-agent-review';
export const AGENT_REVIEW_PATH = '__agent_review__';

export function isAgentReviewTab(tab: Pick<TabState, 'id' | 'path'> | null | undefined): boolean {
  if (!tab) return false;
  return tab.id === AGENT_REVIEW_TAB_ID || tab.path === AGENT_REVIEW_PATH;
}

export function reviewTabLabel(filePaths: string[]): string {
  if (filePaths.length === 1) {
    const parts = filePaths[0].replace(/\\/g, '/').split('/');
    const name = parts[parts.length - 1] || filePaths[0];
    return `Review: ${name}`;
  }
  return `Review (${filePaths.length} files)`;
}
