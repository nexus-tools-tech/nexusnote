/**
 * Keyboard shortcut registration — generates bindings from the command registry.
 *
 * Called once in main.ts after the Svelte app mounts.
 * Listens for keydown events on the window and executes matching commands.
 */

import { ALL_COMMANDS } from './registry';
import type { CommandDef } from './types';
import { getLogger } from '@nexus-note/logger';
import { eventToKey, isInlineCompleteHotkey, normalizeChord, normalizeShortcut } from './keyboard-util';
import { handleInlineComplete, handleAcceptInlineGhost } from './handlers';
import { getEditorHandle } from '../stores/editor-view.svelte';
import { getInlinePrompt } from '../stores/inline-ai.svelte';

const log = getLogger('Keybindings');

interface KeyBinding {
  /** Normalized key combination string (e.g., 'ctrl+n', 'ctrl+shift+f'). */
  normalized: string;
  /** The command to execute. */
  command: CommandDef;
}

let bindings: KeyBinding[] = [];
let chordBindings: KeyBinding[] = [];
let handlerRegistered = false;

const CHORD_LEADER = 'ctrl+q';
const CHORD_TIMEOUT_MS = 1500;
let pendingChordLeader = false;
let chordTimer: ReturnType<typeof setTimeout> | null = null;

const INLINE_AI_COMMANDS = new Set([
  'edit.inlineComplete',
  'edit.inlineCompleteAlias',
  'edit.inlineCompleteFallback',
  'edit.inlinePrompt',
]);

function clearPendingChord(): void {
  pendingChordLeader = false;
  if (chordTimer) {
    clearTimeout(chordTimer);
    chordTimer = null;
  }
}

function armChordLeader(): void {
  pendingChordLeader = true;
  if (chordTimer) clearTimeout(chordTimer);
  chordTimer = setTimeout(() => {
    clearPendingChord();
  }, CHORD_TIMEOUT_MS);
}

function runBinding(binding: KeyBinding, e: KeyboardEvent): boolean {
  if (binding.command.when && !binding.command.when()) return false;
  const disabled = !!(binding.command.enabled && !binding.command.enabled());
  // Inline AI still runs when the tab looks non-editable so ensureReady can toast
  // instead of the shortcut appearing to do nothing.
  if (disabled && !INLINE_AI_COMMANDS.has(binding.command.id)) return false;

  e.preventDefault();
  e.stopPropagation();
  log.info('Keybinding triggered', {
    shortcut: binding.command.shortcut,
    command: binding.command.id,
    key: e.key,
    code: e.code,
  });
  binding.command.run();
  return true;
}

/**
 * Register global keyboard shortcuts from the command registry.
 * Should be called once during app initialization.
 */
export function registerKeybindings(): void {
  if (handlerRegistered) return;

  const withShortcuts = ALL_COMMANDS.filter((cmd) => cmd.shortcut);
  bindings = withShortcuts
    .filter((cmd) => !cmd.shortcut!.includes(' '))
    .map((cmd) => ({
      normalized: normalizeShortcut(cmd.shortcut!),
      command: cmd,
    }));

  chordBindings = withShortcuts
    .filter((cmd) => cmd.shortcut!.includes(' '))
    .map((cmd) => ({
      normalized: normalizeChord(cmd.shortcut!),
      command: cmd,
    }));

  // Remove duplicates (keep first occurrence = highest priority)
  const seen = new Set<string>();
  bindings = bindings.filter((b) => {
    if (seen.has(b.normalized)) return false;
    seen.add(b.normalized);
    return true;
  });

  const seenChords = new Set<string>();
  chordBindings = chordBindings.filter((b) => {
    if (seenChords.has(b.normalized)) return false;
    seenChords.add(b.normalized);
    return true;
  });

  log.debug('Registered global keybindings', {
    count: bindings.length,
    chords: chordBindings.length,
  });

  /** Shortcuts that must work inside the CodeMirror editor (contenteditable).
   *  Tokens MUST be normalizeShortcut() results — eventToKey() uses the same sort. */
  const EDITOR_ALLOWED_SHORTCUTS = new Set(
    [
      'Ctrl+N',
      'Ctrl+O',
      'Ctrl+S',
      'Ctrl+Shift+S',
      'Ctrl+W',
      'Ctrl+P',
      'Ctrl+,',
      'Ctrl+A',
      'Ctrl+F',
      'Ctrl+H',
      'Ctrl+Shift+F',
      'Ctrl+Shift+A',
      'Ctrl+1',
      'Ctrl+2',
      'Ctrl+3',
      'Ctrl+E',
      "Ctrl+'",
      'Alt+Shift+T',
      'Ctrl+Shift+D',
      'F11',
      'Ctrl+K',
      'Ctrl+Q',
      'Ctrl+Space',
      'Ctrl+.',
      'Ctrl+J',
      'Ctrl+L',
      'Ctrl+Shift+P',
      'Ctrl+Shift+N',
      'Ctrl+Shift+R',
      'Ctrl+Shift+Space',
    ].map(normalizeShortcut),
  );

  const NATIVE_CLIPBOARD_SHORTCUTS = new Set(['ctrl+c', 'meta+c', 'ctrl+x', 'meta+x']);

  function shouldUseNativeClipboard(e: KeyboardEvent): boolean {
    const eventKey = eventToKey(e);
    if (!NATIVE_CLIPBOARD_SHORTCUTS.has(eventKey)) return false;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return false;
    const anchor = sel.anchorNode;
    const parent =
      anchor?.nodeType === Node.TEXT_NODE
        ? anchor.parentElement
        : (anchor as HTMLElement | null);
    if (!parent) return false;
    // CodeMirror handles copy/cut inside the editor surface.
    if (parent.closest('.cm-editor .cm-content')) return false;
    return true;
  }

  const fireInlineComplete = (e: KeyboardEvent): boolean => {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    const typingInChromeField =
      (tag === 'TEXTAREA' ||
        (tag === 'INPUT' &&
          ['text', 'search', 'password', 'url', 'email', ''].includes(
            (target as HTMLInputElement).type ?? '',
          ))) &&
      !target?.closest('.cm-editor');
    if (typingInChromeField) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    log.info('Inline complete hotkey', { key: e.key, code: e.code, type: e.type });
    handleInlineComplete();
    return true;
  };

  let completeKeydownSeen = false;

  // Plain Tab accepts the visible ghost completion (Cursor-style).
  // Never steal from form fields, CodeMirror blocks, IME sessions, or the
  // open inline prompt (the Esc contract owns the keyboard there).
  const tryAcceptGhost = (ev: KeyboardEvent): boolean => {
    if (getInlinePrompt()) return false;
    const target = ev.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
    if (target?.closest?.('.cm-editor')) return false;
    if (!target?.isContentEditable && !target?.closest?.('.ProseMirror')) return false;
    const handle = getEditorHandle();
    if (!handle || handle.isComposing()) return false;
    const ghost = handle.getGhost();
    if (!ghost?.text || ghost.pending) return false;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    log.info('Inline ghost accept hotkey', { key: ev.key });
    handleAcceptInlineGhost();
    return true;
  };

  const handler = (e: KeyboardEvent) => {
    // Steal inline-complete chords before IME / contenteditable / INPUT widgets
    // can swallow them. Do not depend on eventToKey matching the allow-list.
    if (isInlineCompleteHotkey(e)) {
      completeKeydownSeen = true;
      if (fireInlineComplete(e)) return;
    }

    if (
      e.key === 'Tab' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey &&
      tryAcceptGhost(e)
    ) {
      return;
    }

    const target = e.target as HTMLElement;
    const tag = target.tagName;
    const isFormField = tag === 'INPUT' || tag === 'TEXTAREA';
    const isEditor = !!(target.isContentEditable || target.closest?.('.cm-editor'));

    if (isFormField && e.key !== 'Escape') return;

    const eventKey = eventToKey(e);

    if (shouldUseNativeClipboard(e)) return;

    if (pendingChordLeader) {
      const chordKey = `${CHORD_LEADER} ${eventKey}`;
      for (const binding of chordBindings) {
        if (chordKey === binding.normalized && runBinding(binding, e)) {
          clearPendingChord();
          return;
        }
      }
      clearPendingChord();
    }

    if (eventKey === CHORD_LEADER) {
      if (isEditor && e.key !== 'Escape' && !EDITOR_ALLOWED_SHORTCUTS.has(eventKey)) return;
      e.preventDefault();
      e.stopPropagation();
      armChordLeader();
      return;
    }

    if (isEditor && e.key !== 'Escape' && !EDITOR_ALLOWED_SHORTCUTS.has(eventKey)) return;

    for (const binding of bindings) {
      if (eventKey === binding.normalized && runBinding(binding, e)) {
        return;
      }
    }
  };

  window.addEventListener('keydown', handler, true);
  window.addEventListener(
    'keyup',
    (e) => {
      if (!isInlineCompleteHotkey(e)) return;
      if (completeKeydownSeen) {
        completeKeydownSeen = false;
        return;
      }
      fireInlineComplete(e);
    },
    true,
  );
  handlerRegistered = true;
}

/**
 * Get all registered keyboard shortcuts for display in the shortcuts reference modal.
 */
export function getAllKeybindings(): Array<{ command: CommandDef; shortcut: string }> {
  return [...bindings, ...chordBindings].map((b) => ({
    command: b.command,
    shortcut: b.command.shortcut ?? '',
  }));
}
