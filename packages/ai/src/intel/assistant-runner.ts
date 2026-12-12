import { getLogger, errorFields } from '@nexus-note/logger';

import { streamChat } from '../llm-client';
import type { ChatMessage } from '../transport/types';
import { budgetDocumentContext } from './context-budget';
import { assemblePrompt, estimateHistoryTokens, estimateSystemTokens } from './prompt-assembler';
import { getIntelIntent } from './intent-registry';
import { resolveScope } from './scope-router';
import type { IntelEvent, IntelRequest, RunAssistantParams, WorkbenchSnapshot } from './types';

const log = getLogger('AI:AssistantRunner');

export async function* runAssistant(params: RunAssistantParams): AsyncGenerator<IntelEvent> {
  const { request, snapshot, prefs, history, modelId } = params;

  const resolution = resolveScope(request, snapshot);

  const hasSelection = !!snapshot.selection?.text.trim();

  if (
    (resolution.intentId === 'document.ask' ||
      resolution.intentId === 'document.analyze' ||
      resolution.intentId === 'document.rewrite') &&
    !snapshot.document?.text.trim() &&
    !hasSelection
  ) {
    yield {
      type: 'error',
      message: 'error.ai.noOpenDoc',
    };
    return;
  }

  if (resolution.intentId === 'document.rewrite' && !hasSelection) {
    yield {
      type: 'error',
      message: 'error.ai.needSelection',
    };
    return;
  }

  const intent = getIntelIntent(resolution.intentId);
  const includeDocument =
    resolution.intentId !== 'general.chat' && !!snapshot.document?.text.trim();
  const selectionFocused =
    hasSelection &&
    (resolution.intentId === 'document.rewrite' || resolution.lightDocumentContext);

  const historyTokens = estimateHistoryTokens(history);
  const systemProbe = intent.systemDirective;
  const systemTokens = estimateSystemTokens(systemProbe);

  const budgeted = budgetDocumentContext(snapshot, modelId, {
    includeDocument,
    lightDocumentContext: resolution.lightDocumentContext,
    selectionFocused,
    historyTokenEstimate: historyTokens,
    systemTokenEstimate: systemTokens,
  });

  if (budgeted.truncated) {
    yield {
      type: 'context-truncated',
      truncated: true,
      loadedBytes: snapshot.document?.loadedBytes,
      totalBytes: snapshot.document?.totalBytes,
    };
  }

  const assembled = assemblePrompt(
    resolution.intentId,
    resolution,
    snapshot,
    budgeted,
    request.userText.trim(),
    history,
    prefs,
  );

  try {
    const stream = streamChat(
      {
        modelId,
        system: assembled.system,
        messages: assembled.messages,
        signal: request.signal,
      },
      prefs,
    );

    let fullText = '';
    for await (const chunk of stream) {
      if (chunk) {
        fullText += chunk;
        yield { type: 'text-delta', text: chunk };
      }
    }

    if (resolution.intentId === 'document.rewrite' && snapshot.selection?.text && fullText.trim()) {
      yield {
        type: 'edit-proposal',
        original: snapshot.selection.text,
        proposed: stripCodeFences(fullText),
        range: snapshot.selection,
      };
    }

    yield { type: 'done' };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log.error('Assistant stream failed', {
      intentId: resolution.intentId,
      ...errorFields(e),
    });
    yield { type: 'error', message };
    throw e;
  }
}

export function extractOutlineFromMarkdown(text: string): string {
  const lines = text.split('\n');
  const headings: string[] = [];
  for (const line of lines) {
    const m = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (m) {
      const level = m[1].length;
      const indent = '  '.repeat(level - 1);
      headings.push(`${indent}- ${m[2].trim()}`);
    }
  }
  return headings.join('\n');
}

function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  const fence = /^```(?:\w+)?\n([\s\S]*?)```$/m.exec(trimmed);
  return fence ? fence[1].trim() : trimmed;
}

export type { IntelRequest, IntelEvent, WorkbenchSnapshot, RunAssistantParams };
