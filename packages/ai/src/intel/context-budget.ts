import { getModelContextLimit } from '../config';
import { getLogger } from '@nexus-note/logger';
import type { BudgetedContext, WorkbenchSnapshot } from './types';

const log = getLogger('ContextBudget');

/** Rough token estimate (CJK-heavy markdown). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3);
}

const SYSTEM_RESERVE_RATIO = 0.2;
const REPLY_RESERVE_RATIO = 0.25;
const HISTORY_RESERVE_RATIO = 0.15;

const LIGHT_BODY_CHARS = 4_000;
const HEAD_TAIL_RATIO = 0.4;

function selectionLineMeta(snapshot: WorkbenchSnapshot): string {
  const sel = snapshot.selection;
  if (!sel) return '';
  if (sel.startLine != null && sel.endLine != null) {
    return sel.startLine === sel.endLine
      ? `line ${sel.startLine}`
      : `lines ${sel.startLine}-${sel.endLine}`;
  }
  return `range ${sel.from}..${sel.to}`;
}

function buildSelectionBlock(snapshot: WorkbenchSnapshot, primary = false): string[] {
  const sel = snapshot.selection?.text.trim();
  if (!sel) return [];

  const heading = primary
    ? '## Selection (PRIMARY — work ONLY on this excerpt unless the user explicitly asks otherwise)'
    : '## Selection';

  return [
    heading,
    `- ${selectionLineMeta(snapshot)}`,
    '',
    '```markdown',
    sel,
    '```',
    '',
  ];
}

export function budgetDocumentContext(
  snapshot: WorkbenchSnapshot,
  modelId: string,
  options: {
    includeDocument: boolean;
    lightDocumentContext: boolean;
    selectionFocused: boolean;
    historyTokenEstimate: number;
    systemTokenEstimate: number;
  },
): BudgetedContext {
  const parts: string[] = [];
  const selectionText = snapshot.selection?.text.trim();

  if (selectionText) {
    parts.push(...buildSelectionBlock(snapshot, options.selectionFocused));
  }

  // Selection-only mode: never inject full document body (avoids drowning the excerpt).
  if (options.selectionFocused) {
    if (snapshot.document) {
      parts.unshift(
        '## Document (metadata only)',
        `- path: ${snapshot.document.path}`,
        `- file: ${snapshot.document.fileName}`,
        '',
      );
    }
    return {
      contextBlock: parts.join('\n').trim(),
      truncated: false,
      lightDocumentContext: true,
    };
  }

  if (snapshot.attachedContexts && snapshot.attachedContexts.length > 0) {
    parts.push('## Attached Context');
    for (const c of snapshot.attachedContexts) {
      const label = c.type === 'folder' ? 'Directory' : 'File';
      const ref = c.relativePath ? `${c.relativePath} (${c.path})` : c.path;
      parts.push(`### ${label}: ${ref}`);
      if (c.content) {
        parts.push('```', c.content, '```');
      }
    }
  }

  if (!options.includeDocument || !snapshot.document) {
    return {
      contextBlock: parts.join('\n').trim(),
      truncated: false,
      lightDocumentContext: false,
    };
  }

  const doc = snapshot.document;
  const limit = getModelContextLimit(modelId);
  const reserved =
    Math.floor(limit * SYSTEM_RESERVE_RATIO) +
    Math.floor(limit * REPLY_RESERVE_RATIO) +
    Math.floor(limit * HISTORY_RESERVE_RATIO) +
    options.historyTokenEstimate +
    options.systemTokenEstimate;

  let docTokenBudget = Math.max(limit - reserved, Math.floor(limit * 0.25));
  docTokenBudget = Math.floor(docTokenBudget * 3); // back to chars

  if (selectionText) {
    docTokenBudget -= selectionText.length;
  }

  if (snapshot.outline?.trim()) {
    const outline = snapshot.outline.trim();
    parts.push('## Outline', '', '```markdown', outline, '```', '');
    docTokenBudget -= outline.length;
  }

  let body = doc.text;
  let truncated = doc.truncated;

  if (options.lightDocumentContext) {
    body = body.slice(0, LIGHT_BODY_CHARS);
    truncated = truncated || body.length < doc.text.length;
  } else if (estimateTokens(body) * 3 > docTokenBudget && docTokenBudget > 0) {
    const headSize = Math.floor(docTokenBudget * HEAD_TAIL_RATIO);
    const tailSize = Math.floor(docTokenBudget * (1 - HEAD_TAIL_RATIO));
    const head = body.slice(0, headSize);
    const tail = body.slice(-tailSize);
    body = `${head}\n\n…（中间内容已省略）…\n\n${tail}`;
    truncated = true;
  }

  const metaLines = [
    '## Document',
    `- path: ${doc.path}`,
    `- file: ${doc.fileName}`,
    `- loaded-bytes: ${doc.loadedBytes}`,
    `- total-bytes: ${doc.totalBytes}`,
    `- truncated: ${truncated ? 'true' : 'false'}`,
    '',
    '```markdown',
    body,
    '```',
  ];

  parts.push(...metaLines);

  if (truncated) {
    log.info('Document context truncated for model budget', {
      modelId,
      docPath: snapshot.document?.path,
      docLen: snapshot.document?.text.length,
      contextChars: parts.join('\n').length,
    });
  }

  return {
    contextBlock: parts.join('\n'),
    truncated,
    lightDocumentContext: options.lightDocumentContext,
  };
}
