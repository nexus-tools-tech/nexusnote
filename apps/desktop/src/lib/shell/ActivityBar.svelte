<script lang="ts">
  import { errorFields } from '@nexus-note/logger';
  import Codicon from '../ui/Codicon.svelte';
  import { t } from '@nexus-note/i18n';
  import {
    openPreferences,
    getPreferencesOpen,
    getCommandPaletteOpen,
  } from '../stores/ui.svelte';
  import { getActiveTab } from '../stores/doc-model.svelte';
  import { supportsOutline, supportsFrontmatter } from '@nexus-note/document-core';
  import type { SidebarView } from '../stores/ui.svelte';
  import { chromeHitLog, chromeHitResult } from '../hooks/chromeHitDebug';

  interface Props {
    activeView: SidebarView;
    onSelectView: (view: SidebarView) => void;
  }

  let { activeView, onSelectView }: Props = $props();

  const activeTab = $derived(getActiveTab());

  const allViews: Array<{ id: SidebarView; icon: string; labelKey: string }> = [
    { id: 'explorer', icon: 'files', labelKey: 'activityBar.explorer' },
    { id: 'outline', icon: 'list-tree', labelKey: 'activityBar.outline' },
    { id: 'frontmatter', icon: 'json', labelKey: 'activityBar.frontmatter' },
    { id: 'search', icon: 'search', labelKey: 'activityBar.search' },
  ];

  const views = $derived(
    allViews.filter((view) => {
      if (view.id === 'outline') {
        return !activeTab || supportsOutline(activeTab.kind);
      }
      if (view.id === 'frontmatter') {
        return !activeTab || supportsFrontmatter(activeTab.kind);
      }
      return true;
    }),
  );

  function openSettings(e: MouseEvent | PointerEvent) {
    const id = chromeHitLog('settings', 'handler-click', e, {
      prefsAlreadyOpen: getPreferencesOpen(),
      paletteOpen: getCommandPaletteOpen(),
    });
    try {
      openPreferences();
      chromeHitResult(id, 'settings', true, {
        prefsOpenAfter: getPreferencesOpen(),
      });
    } catch (err) {
      chromeHitResult(id, 'settings', false, { ...errorFields(err) });
    }
  }
</script>

<div
  class="activity-bar"
  style="background: var(--wb-activitybar-background); color: var(--wb-activitybar-foreground);"
>
  {#each views as view (view.id)}
    <button
      type="button"
      class="activity-bar-item"
      class:active={activeView === view.id}
      data-chrome-action="activityView"
      onpointerdown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        chromeHitLog('activityView', 'handler-pointerdown', e, { view: view.id });
      }}
      onclick={(e) => {
        e.stopPropagation();
        const id = chromeHitLog('activityView', 'handler-click', e, { view: view.id });
        onSelectView(view.id);
        chromeHitResult(id, 'activityView', true, { view: view.id });
      }}
      title={t(view.labelKey)}
      aria-label={t(view.labelKey)}
      aria-pressed={activeView === view.id}
    >
      <Codicon name={view.icon} size={20} />
    </button>
  {/each}

  <div class="activity-spacer"></div>

  <button
    type="button"
    class="activity-bar-item"
    data-chrome-action="settings"
    onpointerdown={(e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      chromeHitLog('settings', 'handler-pointerdown', e, {
        prefsAlreadyOpen: getPreferencesOpen(),
      });
    }}
    onclick={(e) => {
      e.stopPropagation();
      openSettings(e);
    }}
    title={t('activityBar.settings')}
    aria-label={t('activityBar.settings')}
  >
    <Codicon name="settings-gear" size={20} />
  </button>
</div>

<style>
  .activity-spacer {
    flex: 1;
  }

  .activity-bar-item {
    -webkit-app-region: no-drag;
    app-region: no-drag;
    pointer-events: auto;
    position: relative;
    z-index: 1;
    touch-action: manipulation;
  }
</style>
