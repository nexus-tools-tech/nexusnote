/**
 * Stream inline infill / rewrite through the existing chat transports.
 */

import { getLogger } from '@nexus-note/logger';
import { streamChat } from '../llm-client';
import type { StreamChatRequest } from '../transport/types';
import type { AiPreferences } from '../types';
import type { CompletionPack, RewritePack } from './pack';
import { infillMessages, rewriteMessages } from './prompt';
import {
  postprocessInfill,
  postprocessInfillPartial,
  postprocessRewrite,
  chooseInfillResult,
  languageJump,
  resumesForeignContext,
  stripMeta,
} from './postprocess';
import { unclosedBacktickCloser } from './block-kind';

const log = getLogger('AI:Inline');

export const INFILL_TEMPERATURE = 0.3;
export const REWRITE_TEMPERATURE = 0.5;

export interface InlineStreamCallbacks {
  onPartial?: (text: string) => void;
}

export function buildInfillChatRequest(
  pack: CompletionPack,
  modelId: string,
  signal?: AbortSignal,
): StreamChatRequest {
  const messages = infillMessages(pack);
  return {
    modelId,
    system: messages[0]?.content,
    messages: messages.slice(1),
    signal,
    maxTokens: pack.maxTokens,
    temperature: INFILL_TEMPERATURE,
  };
}

export function buildRewriteChatRequest(
  pack: RewritePack,
  modelId: string,
  signal?: AbortSignal,
): StreamChatRequest {
  const messages = rewriteMessages(pack);
  return {
    modelId,
    system: messages[0]?.content,
    messages: messages.slice(1),
    signal,
    maxTokens: Math.max(256, Math.min(2048, Math.ceil(pack.selection.length / 2) + 256)),
    temperature: REWRITE_TEMPERATURE,
  };
}

/**
 * Prose-scale blocks where an empty result is never a valid completion.
 * Retry is additionally gated on at-EOL (derived from suffix) so mid-word
 * short stops are left alone.
 */
const NULL_RETRY_BLOCKS = ['ParagraphEnd', 'EmptyGap', 'Sentence', 'Quote'];

const NULL_RETRY_INSTRUCTION =
  'Continue writing at the cursor with a complete, coherent paragraph of several sentences in the document language. Output body text only, no explanations.';

export async function streamInfill(
  pack: CompletionPack,
  prefs: AiPreferences,
  modelId: string,
  signal: AbortSignal | undefined,
  callbacks?: InlineStreamCallbacks,
): Promise<string | null> {
  const runPass = async (
    activePack: CompletionPack,
  ): Promise<{ text: string | null; raw: string; processed: boolean; trace: string[] }> => {
    const passRequest = buildInfillChatRequest(activePack, modelId, signal);
    const passInheritMarker = !activePack.userInstruction;
    const passDirected = !!activePack.userInstruction;
    let passRaw = '';
    const passStream = streamChat(passRequest, prefs);
    for await (const chunk of passStream) {
      if (!chunk) continue;
      passRaw += chunk;
      callbacks?.onPartial?.(
        postprocessInfillPartial(
          passRaw,
          activePack.prefix,
          activePack.suffix,
          activePack.blockKind,
          activePack.linePrefix,
          {
            inheritMarker: passInheritMarker,
            directed: passDirected,
            leakContext: activePack.leakContext,
          },
        ),
      );
    }

    const passClipToBlock = !activePack.userInstruction;
    const passTrace: string[] = [];
    const passProcessed = postprocessInfill(
      passRaw,
      activePack.prefix,
      activePack.suffix,
      activePack.blockKind,
      activePack.linePrefix,
      {
        clipToBlock: passClipToBlock,
        inheritMarker: passInheritMarker,
        directed: passDirected,
        leakContext: activePack.leakContext,
        trace: passTrace,
      },
    );
    const passText = chooseInfillResult(
      passProcessed,
      passRaw,
      activePack.prefix,
      activePack.suffix,
      passDirected,
      activePack.blockKind,
      activePack.leakContext,
    );
    return { text: passText, raw: passRaw, processed: !!passProcessed, trace: passTrace };
  };

  log.info('Inline infill start', {
    block: pack.blockKind,
    prefixChars: pack.prefix.length,
    suffixChars: pack.suffix.length,
    relatedN: pack.relatedSnippets.length,
    maxTokens: pack.maxTokens,
    temperature: INFILL_TEMPERATURE,
    hasInstruction: !!pack.userInstruction,
  });

  const directed = !!pack.userInstruction;
  const firstPass = await runPass(pack);
  let text = firstPass.text;
  const raw = firstPass.raw;
  const processed = firstPass.processed;
  let dropTrace = firstPass.trace.join('>');
  if (!text && pack.blockKind === 'TokenList' && !directed) {
    text = unclosedBacktickCloser(pack.prefix);
  }
  if (
    !text &&
    !directed &&
    !signal?.aborted &&
    NULL_RETRY_BLOCKS.includes(pack.blockKind) &&
    (pack.suffix === '' || pack.suffix.startsWith('\n'))
  ) {
    // The guards ate everything (usually pure context echo). Retry ONCE with
    // direction — but never when the raw output tripped the safety guards
    // (wrong language or foreign-context leak), where a retry could make
    // things worse instead of better.
    const stripped = stripMeta(raw);
    if (
      stripped &&
      !languageJump(stripped, pack.prefix) &&
      !resumesForeignContext(stripped, pack.prefix, pack.leakContext)
    ) {
      log.info('Inline infill null-retry', { block: pack.blockKind, rawChars: raw.length });
      const retryPack: CompletionPack = {
        ...pack,
        userInstruction: NULL_RETRY_INSTRUCTION,
        maxTokens: Math.max(pack.maxTokens, 512),
      };
      const retryRes = await runPass(retryPack);
      text = retryRes.text;
      dropTrace += `|retry>${retryRes.trace.join('>')}`;
    }
  }
  log.info('Inline infill done', {
    block: pack.blockKind,
    rawChars: raw.length,
    rawHead: raw.slice(0, 120),
    chars: text?.length ?? 0,
    lines: text ? text.split('\n').length : 0,
    usedFallback: !processed && !!text,
    drop: dropTrace,
  });
  return text;
}

export async function streamRewrite(
  pack: RewritePack,
  prefs: AiPreferences,
  modelId: string,
  signal: AbortSignal | undefined,
  callbacks?: InlineStreamCallbacks,
): Promise<string | null> {
  const request = buildRewriteChatRequest(pack, modelId, signal);
  log.info('Inline rewrite start', {
    selectionChars: pack.selection.length,
    maxTokens: request.maxTokens,
    temperature: REWRITE_TEMPERATURE,
    hasInstruction: !!pack.userInstruction,
  });

  let raw = '';
  const stream = streamChat(request, prefs);
  for await (const chunk of stream) {
    if (!chunk) continue;
    raw += chunk;
    callbacks?.onPartial?.(postprocessRewrite(raw));
  }

  const text = postprocessRewrite(raw).trim();
  log.info('Inline rewrite done', { chars: text.length });
  return text || null;
}

/**
 * Streaming rewrite for hosts that render tokens progressively (e.g. the
 * Crepe AI feature): yields raw markdown chunks as they arrive. The final
 * document state is the accumulated raw text — structural post-processing
 * (fence stripping) is intentionally not applied per-chunk because it is not
 * chunk-stable.
 */
export async function* streamRewriteChunks(
  pack: RewritePack,
  prefs: AiPreferences,
  modelId: string,
  signal: AbortSignal | undefined,
): AsyncGenerator<string> {
  const request = buildRewriteChatRequest(pack, modelId, signal);
  log.info('Inline rewrite stream start', {
    selectionChars: pack.selection.length,
    maxTokens: request.maxTokens,
    temperature: REWRITE_TEMPERATURE,
    hasInstruction: !!pack.userInstruction,
  });
  let yieldedChars = 0;
  for await (const chunk of streamChat(request, prefs)) {
    if (!chunk) continue;
    yieldedChars += chunk.length;
    yield chunk;
  }
  log.info('Inline rewrite stream done', { chars: yieldedChars });
}
