/**
 * Cursor-style inline completion / rewrite orchestration for Milkdown EditorHandle.
 */

import {
  buildCompletionPack,
  buildRewritePack,
  cacheKeyForPack,
  completionLengthFromSetting,
  currentSectionSlice,
  extractOutlineFromMarkdown,
  extractWikiLinkTargets,
  isDocumentTaskInstruction,
  isModelReady,
  snippetDuplicatesPrefix,
  streamInfill,
  streamRewrite,
} from '@nexus-note/ai';
import { extractFrontmatter, lineRangeOffsets } from '@nexus-note/nexus-utils';
import type { EditorHandle } from '@nexus-note/nexus-engine';
import {
  configureGhostAcceptHandler,
  configureGhostDismissHandler,
  configureInlineCompleteHandler,
} from '@nexus-note/cm-ghost';
import { t } from '@nexus-note/i18n';
import { invoke } from '@nexus-note/ipc';
import { getLogger, journalInfo } from '@nexus-note/logger';
import { getActiveTab, getTabs } from '../stores/doc-model.svelte';
import { getEditorHandle, setEditorHandle } from '../stores/editor-view.svelte';
import { getHandlerMarkdownHandle } from '../stores/editor-handles.svelte';
import { getAiPreferences, getKeyPresence, initAiStore } from '../stores/ai.svelte';
import { showUserError } from '../stores/ui.svelte';
import hostExtension from '@nexus-note/host-extension';
import {
  closeInlinePrompt,
  getInlinePrompt,
  openInlinePromptState,
  setInlinePending,
  setInlineReviewOpen,
} from '../stores/inline-ai.svelte';
import type { EditorSelectionInfo } from '../editor/selection-utils';
import { getEditorSelectionInfo } from '../editor/selection-utils';
import { findWikiPathInLoadedTree, resolveWikiLinkPath } from '../stores/wiki-link-navigator.svelte';
import { getActiveWorkspace } from '../stores/file-system.svelte';

const log = getLogger('AI:InlineUi');

const rejectedKeys = new Set<string>();
const REJECT_CAP = 64;
let lastAccepted = '';
let lastInfillCacheKey = '';
let activeAbort: AbortController | null = null;
let requestSeq = 0;

export interface PendingInlineRewrite {
  pmFrom: number;
  pmTo: number;
  original: string;
  proposed: string;
  pending: boolean;
}

let pendingRewrite: PendingInlineRewrite | null = null;

export function getPendingInlineRewrite(): PendingInlineRewrite | null {
  return pendingRewrite;
}

function newRequestId(): string {
  requestSeq += 1;
  return `infill-${Date.now()}-${requestSeq}`;
}

export function rememberRejectedCacheKey(key: string): void {
  if (!key) return;
  rejectedKeys.add(key);
  if (rejectedKeys.size > REJECT_CAP) {
    const first = rejectedKeys.values().next().value;
    if (first) rejectedKeys.delete(first);
  }
}

export function wasRejectedCacheKey(key: string): boolean {
  return rejectedKeys.has(key);
}

function extraStyleFromPrefs(): string {
  const prefs = getAiPreferences();
  const parts: string[] = [];
  const tone = prefs.completionTone?.trim();
  if (tone) parts.push(`User writing tone: ${tone}`);
  const banned = prefs.bannedWords?.trim();
  if (banned) parts.push(`Do not use these words or phrases: ${banned}`);
  return parts.join('\n');
}

export function cancelInlineAiRequest(): void {
  activeAbort?.abort();
  activeAbort = null;
}

function rejectVisibleGhost(handle?: EditorHandle | null): void {
  const ed = handle ?? getEditorHandle();
  const ghost = ed?.getGhost() ?? null;
  if (ghost?.text && lastInfillCacheKey) rememberRejectedCacheKey(lastInfillCacheKey);
}

export function dismissInlineUi(handle?: EditorHandle | null): void {
  cancelInlineAiRequest();
  closeInlinePrompt();
  setInlinePending(false);
  setInlineReviewOpen(false);
  pendingRewrite = null;
  const ed = handle ?? getEditorHandle();
  if (ed) {
    // Abort a Crepe AI streaming/diff session first (Esc contract); fall
    // through to ghost cleanup so Ctrl+Space state never leaks.
    try {
      ed.abortAi();
    } catch {
      /* no active AI session — ignore */
    }
    rejectVisibleGhost(ed);
    ed.clearGhost();
  }
}

export function handleInlineAiEscape(): boolean {
  const handle = getEditorHandle();
  if (getInlinePrompt()) {
    dismissInlineUi(handle);
    return true;
  }
  if (handle) {
    // Give the Crepe AI session (streaming indicator / diff review) the
    // first chance to consume Esc via abortAICmd.
    let aborted = false;
    try {
      aborted = handle.abortAi();
    } catch {
      aborted = false;
    }
    if (aborted) {
      dismissInlineUi(handle);
      return true;
    }
  }
  if (handle && (handle.getGhost() || pendingRewrite)) {
    dismissInlineUi(handle);
    return true;
  }
  return false;
}

/**
 * Real caret geometry for the inline prompt: below the cursor, never
 * overlapping the line being edited. The previous fixed offset
 * (root.left+32, root.top+48) parked the box over unrelated text.
 */
function caretCoords(handle: EditorHandle): {
  x: number;
  y: number;
  anchorTop: number;
} {
  const rect = handle.getRoot().getBoundingClientRect();
  const fallback = { x: rect.left + 32, y: rect.top + 48, anchorTop: rect.top + 48 };
  try {
    const c = handle.getCaretCoords();
    if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.top) || !Number.isFinite(c.bottom)) {
      return fallback;
    }
    return { x: c.x, y: c.bottom + 8, anchorTop: c.top };
  } catch {
    return fallback;
  }
}

/** Approximate markdown string index from 1-based line number. */
function markdownIndexFromLine(md: string, startLine: number): number {
  if (startLine <= 1) return 0;
  const lines = md.split('\n');
  let idx = 0;
  for (let i = 0; i < Math.min(startLine - 1, lines.length); i++) {
    idx += lines[i]!.length + 1;
  }
  return Math.min(idx, md.length);
}

function markdownCursorIndex(
  md: string,
  pmFrom: number,
  sel: EditorSelectionInfo | null,
): number {
  // Caret infill: PM positions and markdown string indices are different
  // spaces — never derive one from the other by ratio. Best-effort mapping:
  // 1) line-anchored offset from MdSelection.startLine (enriched by
  //    nexus-engine via lineRangeInMarkdown), 2) start of document.
  // The pack builder only needs an approximate cursor for context slicing;
  // the ghost itself is anchored by the PM position (cursorPm), not this.
  void pmFrom;
  if (sel && sel.startLine >= 1) {
    return markdownIndexFromLine(md, sel.startLine);
  }
  return 0;
}

function markdownRangeForSelection(
  md: string,
  selection: EditorSelectionInfo,
): { from: number; to: number } {
  // Primary: line-anchored range from MdSelection (enriched by nexus-engine).
  // lineRangeOffsets never guesses via indexOf, so repeated text cannot
  // land on the wrong occurrence. indexOf is only a last-resort fallback
  // for selections without line metadata (e.g. synthetic prompts).
  if (selection.startLine >= 1 && selection.endLine >= selection.startLine) {
    const r = lineRangeOffsets(md, selection.startLine, selection.endLine);
    if (r.to > r.from) return r;
    const from = markdownIndexFromLine(md, selection.startLine);
    const snippet = selection.markdown || selection.text;
    const lineBased = { from, to: Math.min(md.length, from + snippet.length) };
    if (lineBased.to > lineBased.from) return lineBased;
  }
  if (selection.markdown?.trim()) {
    const idx = md.indexOf(selection.markdown);
    if (idx >= 0) return { from: idx, to: idx + selection.markdown.length };
  }
  if (selection.text?.trim()) {
    const idx = md.indexOf(selection.text);
    if (idx >= 0) return { from: idx, to: idx + selection.text.length };
  }
  const from = markdownIndexFromLine(md, selection.startLine);
  const snippet = selection.markdown || selection.text;
  return { from, to: Math.min(md.length, from + snippet.length) };
}

function isMarkdownHandleReady(handle: EditorHandle | null): handle is EditorHandle {
  const tab = getActiveTab();
  if (!handle || !tab?.editable) return false;
  if (tab.kind.family !== 'text') return false;
  return true;
}

/**
 * Mount-in-flight window: on first visit / post-eviction remount the pool
 * clears the global handle and the async Crepe mount hasn't registered yet,
 * so Ctrl+Space / Ctrl+K fired in that window wrongly reported "no editor".
 * Wait briefly for the active tab's handle (per-tab registration first,
 * global fallback), promoting it when found. Pure wait — no DOM/behavior
 * change on the happy path.
 */
const HANDLE_WAIT_MS = 2500;
const HANDLE_POLL_MS = 50;

async function waitForActiveHandle(): Promise<EditorHandle | null> {
  const tab = getActiveTab();
  if (!tab?.editable || tab.kind.family !== 'text') return null;
  const tabId = tab.id;
  const deadline = Date.now() + HANDLE_WAIT_MS;
  for (;;) {
    if (getActiveTab()?.id !== tabId) return null;
    const perTab = getHandlerMarkdownHandle(tabId);
    const candidate = perTab ?? getEditorHandle();
    if (candidate) {
      if (getEditorHandle() !== candidate) setEditorHandle(candidate);
      return candidate;
    }
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, HANDLE_POLL_MS));
  }
}

async function ensureReady(opts?: {
  requireGhostSetting?: boolean;
}): Promise<{ handle: EditorHandle; modelId: string } | null> {
  const prefs = getAiPreferences();
  if (opts?.requireGhostSetting !== false && prefs.ghostCompletion === false) {
    showUserError(t('ai.inline.disabled'), 'infill:ensureReady:disabled');
    return null;
  }
  let handle = getEditorHandle();
  if (!isMarkdownHandleReady(handle)) {
    // Mount-in-flight (not "no editor"): wait for the active tab's handle
    // before erroring, otherwise Ctrl+Space / Ctrl+K right after switching
    // files always loses the race and wrongly toasts noEditor.
    setInlinePending(true);
    handle = await waitForActiveHandle();
    if (!handle || !isMarkdownHandleReady(handle)) {
      setInlinePending(false);
      showUserError(t('ai.inline.noEditor'), 'infill:ensureReady:noEditor');
      return null;
    }
  }
  let presence = getKeyPresence();
  if (!presence) {
    try {
      await initAiStore();
    } catch {
      /* initAiStore logs */
    }
    presence = getKeyPresence();
  }
  if (!presence) {
    showUserError(t('ai.chat.configNotLoaded'), 'infill:ensureReady:noConfig');
    return null;
  }
  const modelId = prefs.selectedModelId;
  if (isModelReady(modelId, presence, prefs, { platformLlmAvailable: false })) {
    return { handle, modelId };
  }
  let platformAvailable = false;
  try {
    platformAvailable = await hostExtension.isPlatformLlmAvailable();
  } catch {
    platformAvailable = false;
  }
  if (!isModelReady(modelId, presence, prefs, { platformLlmAvailable: platformAvailable })) {
    showUserError(t('ai.inline.notReady'), 'infill:ensureReady:notReady');
    return null;
  }
  return { handle, modelId };
}

function packMeta(doc: string) {
  const tab = getActiveTab();
  const isMarkdown = tab?.kind.family === 'text' && tab.kind.subtype === 'markdown';
  const fm = isMarkdown ? extractFrontmatter(doc) : null;
  return {
    fileName: tab?.fileName,
    languageHint: tab?.kind.family === 'text' ? tab.kind.language : undefined,
    isMarkdown,
    outline: isMarkdown ? extractOutlineFromMarkdown(doc).slice(0, 2000) : '',
    title: fm?.title,
    tags: fm?.tags,
  };
}

function tabMatchesWikiTarget(fileName: string, target: string): boolean {
  const stem = fileName.replace(/\.(md|markdown)$/i, '').toLowerCase();
  const clean = target.replace(/\.(md|markdown)$/i, '').trim().toLowerCase();
  const base = clean.split(/[/\\]/).pop() ?? clean;
  return stem === clean || stem === base || fileName.toLowerCase() === target.toLowerCase();
}

async function readPathExcerpt(path: string): Promise<string> {
  try {
    const chunk = await invoke<{ content: string }>('read_file_chunk_text', {
      path,
      offset: 0,
      size: 800,
    });
    return chunk.content.slice(0, 400);
  } catch {
    return '';
  }
}

async function relatedSnippets(prefix: string, doc: string, cursor: number): Promise<string[]> {
  const tab = getActiveTab();
  const snippets: string[] = [];
  const seen = new Set<string>();

  const pushSnippet = (label: string, excerpt: string) => {
    if (snippets.length >= 2) return;
    if (!excerpt.trim()) return;
    if (snippetDuplicatesPrefix(excerpt, prefix)) return;
    const key = excerpt.slice(0, 80);
    if (seen.has(key)) return;
    seen.add(key);
    snippets.push(`${label}\n${excerpt}`);
  };

  const wikiTargets = extractWikiLinkTargets(currentSectionSlice(doc, cursor));
  const tabs = getTabs();
  const workspaceRoot = getActiveWorkspace()?.rootPath ?? null;

  for (const target of wikiTargets) {
    if (snippets.length >= 2) break;
    const open = tabs.find(
      (other) => other.id !== tab?.id && tabMatchesWikiTarget(other.fileName, target),
    );
    if (open?.text) {
      pushSnippet(open.fileName, open.text.slice(0, 400));
      continue;
    }
    let path = findWikiPathInLoadedTree(target);
    if (!path && workspaceRoot) {
      path = await resolveWikiLinkPath(target, workspaceRoot);
    }
    if (path) {
      const excerpt = await readPathExcerpt(path);
      pushSnippet(path.split(/[/\\]/).pop() ?? target, excerpt);
    }
  }

  return snippets;
}

let lastCompleteKickAt = 0;

export async function requestInlineComplete(instruction = '', atPm?: number): Promise<void> {
  const now = Date.now();
  if (!instruction && now - lastCompleteKickAt < 80) return;
  lastCompleteKickAt = now;

  const preview = getEditorHandle();
  const previewCursor = atPm ?? preview?.getSelection()?.pmFrom ?? 0;
  if (preview && isMarkdownHandleReady(preview)) {
    preview.setGhost({
      text: '',
      from: previewCursor,
      pending: true,
      requestId: `boot-${now}`,
    });
    setInlinePending(true);
  }

  const ready = await ensureReady();
  if (!ready) {
    preview?.clearGhost();
    setInlinePending(false);
    return;
  }
  const { handle, modelId } = ready;
  const prefs = getAiPreferences();
  closeInlinePrompt();
  pendingRewrite = null;
  cancelInlineAiRequest();

  const sel = handle.getSelection();
  const cursorPm = atPm ?? sel?.pmFrom ?? 0;
  const doc = handle.getMarkdown();
  const cursorMd = markdownCursorIndex(doc, cursorPm, sel);
  const requestId = newRequestId();
  handle.setGhost({ text: '', from: cursorPm, pending: true, requestId });
  setInlinePending(true);
  journalInfo('ai.infill.life', { phase: 'pending', requestId, cursorPm });
  let sawPartial = false;

  const related = isDocumentTaskInstruction(instruction)
    ? []
    : await relatedSnippets(currentSectionSlice(doc, cursorMd), doc, cursorMd);
  const pack = buildCompletionPack(doc, {
    cursor: cursorMd,
    lengthTier: completionLengthFromSetting(prefs.completionLength),
    userInstruction: instruction,
    relatedSnippets: related,
    recentReject: false,
    extraStyle: extraStyleFromPrefs(),
    meta: packMeta(doc),
  });
  const key = cacheKeyForPack(pack);
  lastInfillCacheKey = key;
  pack.recentReject = wasRejectedCacheKey(key);

  const abort = new AbortController();
  activeAbort = abort;
  journalInfo('ai.infill.start', {
    block: pack.blockKind,
    hasInstruction: !!instruction,
    fileName: getActiveTab()?.fileName,
    cursorMd,
  });

  // Prose-scale blocks must yield prose: a <10-char result there (e.g. a
  // bare word echo) is a degenerate stop, not a completion — retry once
  // with an explicit continuation instruction instead of showing 2 chars.
  const PROSE_BLOCKS = ['ParagraphEnd', 'EmptyGap', 'Sentence', 'Quote'];
  const RETRY_MIN_CHARS = 10;
  const RETRY_INSTRUCTION =
    'Continue with a complete, coherent paragraph of several sentences. Output body text only, no explanations.';

  const notePartial = (partial: string): void => {
    if (!sawPartial && partial) {
      sawPartial = true;
      journalInfo('ai.infill.life', {
        phase: 'first-partial',
        requestId,
        chars: [...partial].length,
      });
    }
  };

  try {
    let text = await streamInfill(pack, prefs, modelId, abort.signal, {
      onPartial: (partial) => {
        if (activeAbort !== abort) return;
        if (handle.getGhost()?.requestId !== requestId) return;
        notePartial(partial);
        handle.setGhost({ text: partial, from: cursorPm, pending: true, requestId });
      },
    });
    if (activeAbort !== abort) {
      // A newer request took over with its own pending ghost — clear only
      // if our stale partial is still showing, so short fragments like the
      // reported 2-char ghost can never stick around.
      if (handle.getGhost()?.requestId === requestId) {
        handle.clearGhost();
        journalInfo('ai.infill.life', { phase: 'superseded', requestId });
      }
      return;
    }
    // atEol guard: mid-word 2-char completions (e.g. finishing "歌"→"手")
    // are correct and must NOT be retried into a paragraph.
    const atEol = cursorMd >= doc.length || doc[cursorMd] === '\n';
    if (
      text &&
      [...text].length < RETRY_MIN_CHARS &&
      PROSE_BLOCKS.includes(pack.blockKind) &&
      atEol &&
      !abort.signal.aborted
    ) {
      journalInfo('ai.infill.retry', { block: pack.blockKind, chars: text.length });
      const retryPack = {
        ...pack,
        userInstruction: RETRY_INSTRUCTION,
        maxTokens: Math.max(pack.maxTokens, 512),
      };
      lastInfillCacheKey = cacheKeyForPack(retryPack);
      text = await streamInfill(retryPack, prefs, modelId, abort.signal, {
        onPartial: (partial) => {
          if (activeAbort !== abort) return;
          if (handle.getGhost()?.requestId !== requestId) return;
          notePartial(partial);
          handle.setGhost({ text: partial, from: cursorPm, pending: true, requestId });
        },
      });
      if (activeAbort !== abort) {
        if (handle.getGhost()?.requestId === requestId) {
          handle.clearGhost();
          journalInfo('ai.infill.life', { phase: 'superseded', requestId });
        }
        return;
      }
    }
    if (!text || (lastAccepted && text.trim() === lastAccepted.trim() && lastAccepted.length >= 6)) {
      handle.clearGhost();
      if (!text) {
        journalInfo('ai.infill.life', {
          phase: 'empty',
          requestId,
          block: pack.blockKind,
          cursorMd,
        });
        showUserError(t('ai.inline.empty'), 'infill:empty');
      }
      return;
    }
    handle.setGhost({ text, from: cursorPm, pending: false, requestId });
    journalInfo('ai.infill.life', {
      phase: 'final',
      requestId,
      chars: [...text].length,
    });
  } catch (e) {
    if (abort.signal.aborted) return;
    log.warn('Inline infill failed', { error: e instanceof Error ? e.message : String(e) });
    handle.clearGhost();
    showUserError(e, 'infill:error');
  } finally {
    if (activeAbort === abort) activeAbort = null;
    setInlinePending(false);
  }
}

export async function requestInlineRewrite(
  selection: EditorSelectionInfo,
  instruction = '',
): Promise<void> {
  const ready = await ensureReady({ requireGhostSetting: false });
  if (!ready) return;
  const { handle, modelId } = ready;
  const prefs = getAiPreferences();
  closeInlinePrompt();
  handle.clearGhost();
  cancelInlineAiRequest();

  // Primary path (plan): Crepe AI streaming + plugin-diff review. The
  // provider + buildContext are wired in nexus-engine (streamRewriteChunks over
  // @nexus-note/ai); runAICmd captures the PM selection, streams tokens, and
  // hands off to the diff review UI with Retry/Accept-all.
  handle.setSelection(selection.pmFrom, selection.pmTo);
  if (handle.hasAiProvider()) {
    const started = handle.runAiRewrite(instruction || 'Rewrite the selection');
    if (started) {
      journalInfo('ai.inline.rewrite.start', {
        chars: selection.text.length,
        hasInstruction: !!instruction,
        via: 'crepe-diff',
      });
      return;
    }
    // runAICmd refused (busy session / active diff) — fall through to the
    // custom review path below so Ctrl+K still does something useful.
    journalInfo('ai.inline.rewrite.fallback', { reason: 'runAICmd-refused' });
  }

  const doc = handle.getMarkdown();
  const mdRange = markdownRangeForSelection(doc, selection);
  const pack = buildRewritePack(doc, mdRange.from, mdRange.to, {
    userInstruction: instruction,
    extraStyle: extraStyleFromPrefs(),
    meta: packMeta(doc),
  });
  handle.setSelection(selection.pmFrom, selection.pmTo);
  pendingRewrite = {
    pmFrom: selection.pmFrom,
    pmTo: selection.pmTo,
    original: selection.markdown || selection.text,
    proposed: '',
    pending: true,
  };
  setInlineReviewOpen(true);
  setInlinePending(true);
  const abort = new AbortController();
  activeAbort = abort;
  journalInfo('ai.inline.rewrite.start', {
    chars: selection.text.length,
    hasInstruction: !!instruction,
  });

  try {
    const text = await streamRewrite(pack, prefs, modelId, abort.signal, {
      onPartial: (partial) => {
        if (activeAbort !== abort) return;
        if (!pendingRewrite) return;
        pendingRewrite = { ...pendingRewrite, proposed: partial, pending: true };
      },
    });
    if (activeAbort !== abort) return;
    if (!text) {
      pendingRewrite = null;
      setInlineReviewOpen(false);
      showUserError(t('ai.inline.empty'), 'rewrite:empty');
      return;
    }
    pendingRewrite = {
      pmFrom: selection.pmFrom,
      pmTo: selection.pmTo,
      original: selection.markdown || selection.text,
      proposed: text,
      pending: false,
    };
  } catch (e) {
    if (abort.signal.aborted) return;
    log.warn('Inline rewrite failed', { error: e instanceof Error ? e.message : String(e) });
    pendingRewrite = null;
    setInlineReviewOpen(false);
    showUserError(e, 'rewrite:error');
  } finally {
    if (activeAbort === abort) activeAbort = null;
    setInlinePending(false);
  }
}

export async function openInlineInfillPrompt(): Promise<void> {
  let handle = getEditorHandle();
  if (!isMarkdownHandleReady(handle)) {
    handle = await waitForActiveHandle();
  }
  if (!handle || !isMarkdownHandleReady(handle)) {
    showUserError(t('ai.inline.noEditor'), 'prompt:noEditor');
    return;
  }
  if (getAiPreferences().ghostCompletion === false) {
    showUserError(t('ai.inline.disabled'), 'prompt:disabled');
    return;
  }
  const pos = handle.getSelection()?.pmFrom ?? 0;
  const coords = caretCoords(handle);
  handle.clearGhost();
  pendingRewrite = null;
  setInlineReviewOpen(false);
  openInlinePromptState({
    kind: 'infill',
    x: coords.x,
    y: coords.y,
    anchorTop: coords.anchorTop,
    from: pos,
    to: pos,
    selectionText: '',
  });
}

export async function openInlinePrompt(): Promise<void> {
  let handle = getEditorHandle();
  if (!isMarkdownHandleReady(handle)) {
    handle = await waitForActiveHandle();
  }
  if (!handle || !isMarkdownHandleReady(handle)) {
    showUserError(t('ai.inline.noEditor'), 'prompt:noEditor');
    return;
  }
  const selection = getEditorSelectionInfo(handle);
  if (selection) {
    await openInlineRewritePrompt(selection);
    return;
  }
  await openInlineInfillPrompt();
}

export async function openInlineRewritePrompt(selection: EditorSelectionInfo): Promise<void> {
  let handle = getEditorHandle();
  if (!isMarkdownHandleReady(handle)) {
    handle = await waitForActiveHandle();
  }
  if (!handle || !isMarkdownHandleReady(handle)) {
    showUserError(t('ai.inline.noEditor'), 'prompt:noEditor');
    return;
  }
  const coords = caretCoords(handle);
  handle.clearGhost();
  openInlinePromptState({
    kind: 'rewrite',
    x: coords.x,
    y: coords.y,
    anchorTop: coords.anchorTop,
    from: selection.pmFrom,
    to: selection.pmTo,
    selectionText: selection.markdown || selection.text,
    startLine: selection.startLine,
    endLine: selection.endLine,
  });
}

export async function submitInlinePrompt(instruction: string): Promise<void> {
  const prompt = getInlinePrompt();
  if (!prompt) return;
  closeInlinePrompt();
  const handle = getEditorHandle();
  if (handle && prompt.kind === 'infill') {
    handle.focus();
    await requestInlineComplete(instruction, prompt.from);
    return;
  }
  if (prompt.kind === 'rewrite') {
    // Preserve the live line numbers captured when the prompt opened so the
    // fallback pack path can resolve exact markdown offsets via
    // lineRangeOffsets instead of indexOf guessing.
    const live = handle?.getSelection();
    await requestInlineRewrite(
      {
        pmFrom: prompt.from,
        pmTo: prompt.to,
        text: prompt.selectionText,
        markdown: prompt.selectionText,
        startLine: prompt.startLine ?? live?.startLine ?? 1,
        endLine: prompt.endLine ?? live?.endLine ?? prompt.startLine ?? 1,
      },
      instruction,
    );
    return;
  }
  await requestInlineComplete(instruction);
}

export function acceptInlineGhost(): boolean {
  const handle = getEditorHandle();
  if (!handle) return false;
  // Never accept mid-IME-composition: Tab during CJK candidate selection
  // must feed the IME, not splice ghost text into the document.
  if (handle.isComposing()) return false;
  const ghost = handle.getGhost();
  if (!ghost?.text || ghost.pending) return false;
  lastAccepted = ghost.text;
  const ok = handle.acceptGhost();
  if (ok) journalInfo('ai.infill.accept', { chars: ghost.text.length });
  return ok;
}

export function acceptInlineRewrite(): boolean {
  const handle = getEditorHandle();
  if (!handle || !pendingRewrite) return false;
  if (pendingRewrite.pending || !pendingRewrite.proposed) return false;
  handle.replaceRange(pendingRewrite.pmFrom, pendingRewrite.pmTo, pendingRewrite.proposed);
  journalInfo('ai.inline.rewrite.accept', { chars: pendingRewrite.proposed.length });
  pendingRewrite = null;
  setInlineReviewOpen(false);
  return true;
}

export function rejectInlineRewrite(): void {
  pendingRewrite = null;
  setInlineReviewOpen(false);
  cancelInlineAiRequest();
  journalInfo('ai.inline.rewrite.reject', {});
}

export function wireInlineAiEditorHost(): void {
  configureInlineCompleteHandler(() => {
    void requestInlineComplete();
  });
  configureGhostAcceptHandler((text) => {
    lastAccepted = text;
    journalInfo('ai.infill.accept', { chars: text.length });
  });
  configureGhostDismissHandler((ghost) => {
    if (ghost.requestId) {
      cancelInlineAiRequest();
      rememberRejectedCacheKey(ghost.requestId);
    }
  });
}
