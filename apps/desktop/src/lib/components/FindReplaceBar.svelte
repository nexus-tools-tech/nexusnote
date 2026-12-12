<script lang="ts">
  /**
   * Find & Replace bar — locates matches against the rendered ProseMirror
   * text (real selection + scroll), replaces via the editor handle.
   */

  import { onMount } from 'svelte';
  import type { EditorHandle, MdTextMatch } from '@nexus-note/nexus-engine';
  import { journalError, errorFields, journalInfo } from '@nexus-note/logger';
  import Codicon from '../ui/Codicon.svelte';
  import { t } from '@nexus-note/i18n';
  import { getI18nTick } from '../stores/i18n.svelte';
  import { getFindReplaceTick } from '../stores/ui.svelte';

  interface Props {
    editorHandle: EditorHandle | null;
    onClose: () => void;
  }

  let { editorHandle, onClose }: Props = $props();

  let findText = $state('');
  let replaceText = $state('');
  let caseSensitive = $state(false);
  let wholeWord = $state(false);
  let useRegex = $state(false);
  let matchCount = $state(0);
  let currentMatch = $state(0);
  let findInput: HTMLInputElement | undefined = $state();
  let matches: MdTextMatch[] = [];
  let cursor = 0;
  const i18nTick = $derived(getI18nTick());

  function focusAndPrefill() {
    const sel = editorHandle?.getSelection();
    if (sel?.text && !sel.text.includes('\n')) {
      findText = sel.text;
      doFind();
    }
    findInput?.focus();
    findInput?.select();
  }

  onMount(() => {
    focusAndPrefill();
    return () => {
      editorHandle?.clearSearchMatches?.();
    };
  });

  let lastObservedTick = getFindReplaceTick();
  $effect(() => {
    const tick = getFindReplaceTick();
    if (tick !== lastObservedTick) {
      lastObservedTick = tick;
      focusAndPrefill();
    }
  });

  $effect(() => {
    if (editorHandle && findText) {
      refreshMatches(false);
    }
  });

  function buildQueryRegex(global = true): RegExp | null {
    let source = findText;
    if (!source) return null;
    if (!useRegex) {
      source = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    if (wholeWord) {
      const startsWithWordChar = /^[\p{L}\p{N}_]/u.test(findText);
      const endsWithWordChar = /[\p{L}\p{N}_]$/u.test(findText);
      const prefix = startsWithWordChar ? '(?<![\\p{L}\\p{N}_])' : '';
      const suffix = endsWithWordChar ? '(?![\\p{L}\\p{N}_])' : '';
      source = `${prefix}(?:${source})${suffix}`;
    }
    const flags = `${global ? 'g' : ''}${caseSensitive ? '' : 'i'}u`;
    try {
      return new RegExp(source, flags);
    } catch {
      try {
        const fallbackFlags = `${global ? 'g' : ''}${caseSensitive ? '' : 'i'}`;
        const fallbackSource = wholeWord ? `\\b(?:${source})\\b` : source;
        return new RegExp(fallbackSource, fallbackFlags);
      } catch {
        // Invalid regex pattern while typing; disable match highlighting until syntax is valid.
        return null;
      }
    }
  }

  function selectMatchSafely(m: MdTextMatch) {
    if (!editorHandle) return;
    const activeEl = document.activeElement;
    editorHandle.setSelection(m.pmFrom, m.pmTo, { focus: false });
    if (activeEl instanceof HTMLElement && document.activeElement !== activeEl) {
      activeEl.focus();
    }
    requestAnimationFrame(() => {
      const activeDeco = editorHandle?.getRoot().querySelector('.search-match-active');
      activeDeco?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  /** Recompute matches over the rendered document text. */
  function refreshMatches(selectCurrent = false) {
    if (!editorHandle || !findText) {
      matches = [];
      matchCount = 0;
      currentMatch = 0;
      cursor = 0;
      editorHandle?.clearSearchMatches?.();
      return;
    }
    const re = buildQueryRegex();
    if (!re) {
      matches = [];
      matchCount = 0;
      currentMatch = 0;
      cursor = 0;
      editorHandle?.clearSearchMatches?.();
      return;
    }
    try {
      matches = editorHandle.findMatchesInText(re);
      matchCount = matches.length;
      if (matches.length > 0) {
        cursor = Math.min(cursor, matches.length - 1);
        currentMatch = cursor + 1;
        editorHandle.setSearchMatches?.(matches, cursor);
        if (selectCurrent) {
          const m = matches[cursor];
          selectMatchSafely(m);
        }
      } else {
        currentMatch = 0;
        cursor = 0;
        editorHandle.clearSearchMatches?.();
      }
    } catch (e) {
      journalError('findReplace.dispatchFailed', { op: 'find', ...errorFields(e) });
    }
  }

  function doFind() {
    cursor = 0;
    refreshMatches(true);
  }

  function selectCursor() {
    if (!editorHandle || !matches[cursor]) return;
    const m = matches[cursor];
    editorHandle.setSearchMatches?.(matches, cursor);
    selectMatchSafely(m);
  }

  function findNext() {
    if (matchCount === 0) {
      doFind();
      return;
    }
    cursor = (cursor + 1) % matches.length;
    currentMatch = cursor + 1;
    selectCursor();
  }

  function findPrev() {
    if (matchCount === 0) {
      doFind();
      return;
    }
    cursor = (cursor - 1 + matches.length) % matches.length;
    currentMatch = cursor + 1;
    selectCursor();
  }

  function replaceOne() {
    if (!editorHandle || !findText) return;
    try {
      const sel = editorHandle.getSelection();
      const re = buildQueryRegex(false);
      if (!re) return;
      // Replace the current selection when it matches; otherwise jump to the
      // next match first (standard editor behaviour).
      if (sel && re.test(sel.text)) {
        const replacement = useRegex ? sel.text.replace(re, replaceText) : replaceText;
        editorHandle.replaceRange(sel.pmFrom, sel.pmTo, replacement);
        // Refresh matches, then land on the first hit at/after the edit point.
        refreshMatches(false);
        const next = matches.find((m) => m.pmFrom >= sel.pmFrom);
        if (next) {
          cursor = matches.indexOf(next);
          currentMatch = cursor + 1;
          selectCursor();
        }
      } else {
        findNext();
      }
    } catch (e) {
      journalError('findReplace.dispatchFailed', { op: 'replace', ...errorFields(e) });
    }
  }

  function replaceAll() {
    if (!editorHandle || !findText) return;
    const re = buildQueryRegex();
    if (!re) return;
    try {
      const rep = useRegex ? replaceText : replaceText.replace(/\$/g, '$$$$');
      const replaced = editorHandle.replaceAllInMarkdown(re, rep);
      journalInfo('findReplace.replacedAll', { count: replaced });
      cursor = 0;
      refreshMatches(false);
    } catch (e) {
      journalError('findReplace.dispatchFailed', { op: 'replaceAll', ...errorFields(e) });
    }
  }

  function handleClose() {
    editorHandle?.clearSearchMatches?.();
    editorHandle?.focus();
    onClose();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      handleClose();
    }
  }

  function onFindInputKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) findPrev();
      else findNext();
    }
  }

  function onReplaceInputKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      replaceOne();
    }
  }
</script>

{#key i18nTick}
  <div class="find-bar" onkeydown={onKeydown} role="search">
    <div class="row">
      <input
        bind:this={findInput}
        bind:value={findText}
        placeholder={t('find.placeholder')}
        oninput={doFind}
        onkeydown={onFindInputKeydown}
      />
      <span class="count">{matchCount > 0 ? `${currentMatch}/${matchCount}` : '0'}</span>
      <button type="button" onclick={findPrev} title={t('find.prev')}
        ><Codicon name="arrow-up" size={14} /></button
      >
      <button type="button" onclick={findNext} title={t('find.next')}
        ><Codicon name="arrow-down" size={14} /></button
      >
      <button type="button" onclick={handleClose} title={t('find.close')}
        ><Codicon name="close" size={14} /></button
      >
    </div>
    <div class="row">
      <input
        bind:value={replaceText}
        placeholder={t('find.replacePlaceholder')}
        onkeydown={onReplaceInputKeydown}
      />
      <button type="button" onclick={replaceOne}>{t('find.replace')}</button>
      <button type="button" onclick={replaceAll}>{t('find.replaceAll')}</button>
      <label><input type="checkbox" bind:checked={caseSensitive} onchange={doFind} /> {t('find.caseSensitive')}</label
      >
      <label><input type="checkbox" bind:checked={wholeWord} onchange={doFind} /> {t('find.wholeWord')}</label>
      <label><input type="checkbox" bind:checked={useRegex} onchange={doFind} /> {t('find.regex')}</label>
    </div>
  </div>
{/key}

<style>
  .find-bar {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--wb-border, #3c3c3c);
    background: var(--wb-editor-background, #1e1e1e);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  input[type='text'],
  input:not([type]) {
    flex: 1;
    min-width: 120px;
    background: var(--wb-input-background, #3c3c3c);
    border: 1px solid var(--wb-border, #3c3c3c);
    color: var(--wb-editor-foreground, #ddd);
    padding: 2px 6px;
    border-radius: 3px;
  }
  button {
    background: transparent;
    border: 1px solid var(--wb-border, #3c3c3c);
    color: inherit;
    padding: 2px 6px;
    border-radius: 3px;
    cursor: pointer;
  }
  .count {
    font-size: 12px;
    opacity: 0.7;
    min-width: 3em;
  }
  label {
    font-size: 12px;
    display: flex;
    align-items: center;
    gap: 4px;
  }
</style>
