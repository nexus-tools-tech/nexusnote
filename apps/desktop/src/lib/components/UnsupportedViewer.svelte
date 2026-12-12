<script lang="ts">
  import type { TabState } from '@nexus-note/document-core';
  import { open } from '@tauri-apps/plugin-shell';
  import { t } from '@nexus-note/i18n';

  interface Props {
    tab: TabState;
  }

  let { tab }: Props = $props();

  async function openExternally() {
    if (!tab.path) return;
    try {
      await open(tab.path);
    } catch {
      /* ignore */
    }
  }
</script>

<div class="unsupported">
  <p>{t('document.unsupportedFormat')}</p>
  {#if tab.path}
    <button type="button" onclick={openExternally}>{t('document.openWithSystem')}</button>
  {/if}
</div>

<style>
  .unsupported {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    flex: 1;
    color: var(--text-muted, #888);
  }

  button {
    padding: 6px 14px;
    border-radius: 4px;
    border: 1px solid var(--border, #444);
    background: var(--bg-secondary, #2a2a2a);
    color: inherit;
    cursor: pointer;
  }
</style>
