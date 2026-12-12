<script lang="ts">
  import { t } from '@nexus-note/i18n';
  import Codicon from '../ui/Codicon.svelte';
  import {
    getActiveTabExternalNotice,
    acceptExternalForPath,
    ignoreExternalNoticeForPath,
    dismissExternalNoticeForPath,
    saveDocumentAs,
    closeTabWithConfirm,
    keepLocal,
    setConflictForPath,
    normalizeExternalMtime,
    type TabState,
  } from '../stores/doc-model.svelte';

  interface Props {
    tab: TabState;
  }

  let { tab }: Props = $props();

  const notice = $derived(getActiveTabExternalNotice());

  function handleUpdate() {
    if (tab.path) {
      void acceptExternalForPath(tab.path);
    }
  }

  function handleDiff() {
    if (tab.path && notice) {
      // Ensure conflict object exists so the diff dialog displays
      setConflictForPath(tab.path, {
        externalHash: notice.externalHash,
        externalMtime: normalizeExternalMtime(notice.externalMtime),
      });
    }
  }

  function handleIgnore() {
    if (tab.path) {
      ignoreExternalNoticeForPath(tab.path);
    }
  }

  function handleDismiss() {
    if (tab.path) {
      dismissExternalNoticeForPath(tab.path);
    }
  }

  function handleKeepLocal() {
    void keepLocal();
  }

  function handleSaveAs() {
    void saveDocumentAs(tab.id);
  }

  function handleCloseTab() {
    void closeTabWithConfirm(tab.id);
  }
</script>

{#if notice && notice.path.toLowerCase() === (tab.path ?? '').toLowerCase()}
  <div class="external-change-banner" class:conflict={notice.kind === 'conflict'} class:deleted={notice.kind === 'deleted'}>
    <div class="banner-left">
      <span class="banner-icon">
        {#if notice.kind === 'conflict'}
          <Codicon name="warning" size={16} />
        {:else if notice.kind === 'deleted'}
          <Codicon name="trash" size={16} />
        {:else}
          <Codicon name="info" size={16} />
        {/if}
      </span>
      <span class="banner-text">
        {#if notice.kind === 'conflict'}
          {t('externalChange.fileConflict')}
        {:else if notice.kind === 'deleted'}
          {t('externalChange.fileDeleted')}
        {:else}
          {t('externalChange.fileModified')}
        {/if}
      </span>
    </div>

    <div class="banner-actions">
      {#if notice.kind === 'modified'}
        <button type="button" class="btn btn-primary" onclick={handleUpdate}>
          {t('externalChange.updateContent')}
        </button>
        <button type="button" class="btn" onclick={handleDiff}>
          {t('externalChange.compareDiff')}
        </button>
        <button type="button" class="btn btn-ghost" onclick={handleIgnore}>
          {t('externalChange.ignoreVersion')}
        </button>
      {:else if notice.kind === 'conflict'}
        <button type="button" class="btn btn-primary" onclick={handleDiff}>
          {t('externalChange.resolveConflict')}
        </button>
        <button type="button" class="btn" onclick={handleKeepLocal}>
          {t('conflict.keepLocal')}
        </button>
        <button type="button" class="btn btn-ghost" onclick={handleUpdate}>
          {t('conflict.acceptExternal')}
        </button>
      {:else if notice.kind === 'deleted'}
        <button type="button" class="btn btn-primary" onclick={handleSaveAs}>
          {t('externalChange.saveAs')}
        </button>
        <button type="button" class="btn" onclick={handleCloseTab}>
          {t('externalChange.closeTab')}
        </button>
        <button type="button" class="btn btn-ghost" onclick={handleDismiss}>
          {t('modal.dismiss')}
        </button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .external-change-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 16px;
    background: color-mix(in srgb, #3b82f6 14%, var(--wb-editor-background, #1e1e1e));
    border-bottom: 1px solid color-mix(in srgb, #3b82f6 35%, transparent);
    color: var(--wb-editor-foreground, #ccc);
    font-size: 13px;
    z-index: 20;
    flex-shrink: 0;
    animation: banner-slide-down 0.15s ease-out;
  }

  .external-change-banner.conflict {
    background: color-mix(in srgb, #eab308 14%, var(--wb-editor-background, #1e1e1e));
    border-bottom-color: color-mix(in srgb, #eab308 35%, transparent);
  }

  .external-change-banner.deleted {
    background: color-mix(in srgb, #ef4444 14%, var(--wb-editor-background, #1e1e1e));
    border-bottom-color: color-mix(in srgb, #ef4444 35%, transparent);
  }

  @keyframes banner-slide-down {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .banner-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .banner-icon {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .banner-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .banner-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 3px 10px;
    font-size: 12px;
    border-radius: 4px;
    border: 1px solid var(--wb-border, rgba(128, 128, 128, 0.3));
    background: var(--wb-editor-background, #2d2d2d);
    color: var(--wb-editor-foreground, #e5e5e5);
    cursor: pointer;
    transition: background 0.12s, border-color 0.12s;
    user-select: none;
    white-space: nowrap;
  }

  .btn:hover {
    background: color-mix(in srgb, var(--wb-editor-foreground, #fff) 10%, var(--wb-editor-background, #2d2d2d));
  }

  .btn-primary {
    background: var(--wb-accent, #3b82f6);
    border-color: var(--wb-accent, #3b82f6);
    color: #fff;
  }

  .btn-primary:hover {
    filter: brightness(1.1);
  }

  .btn-ghost {
    background: transparent;
    border-color: transparent;
    color: var(--text-muted, #888);
  }

  .btn-ghost:hover {
    color: var(--wb-editor-foreground, #ccc);
    background: rgba(128, 128, 128, 0.15);
  }
</style>
