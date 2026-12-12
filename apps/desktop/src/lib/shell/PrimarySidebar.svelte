<script lang="ts">
  import Panel from '../ui/Panel.svelte';
  import ExplorerView from '../components/ExplorerView.svelte';
  import OutlineView from '../components/OutlineView.svelte';
  import FrontmatterPanel from '../components/FrontmatterPanel.svelte';
  import SearchPanel from '../components/SearchPanel.svelte';
  import { t } from '@nexus-note/i18n';
  import type { SidebarView } from '../stores/ui.svelte';

  interface Props {
    activeView: SidebarView;
  }

  let { activeView }: Props = $props();

  const titleKey = $derived(
    activeView === 'explorer'
      ? 'sidebar.files'
      : activeView === 'outline'
        ? 'sidebar.outline'
        : activeView === 'frontmatter'
          ? 'activityBar.frontmatter'
          : 'sidebar.search',
  );
</script>

<Panel
  width="260px"
  minWidth="180px"
  maxWidth="560px"
  resize="right"
  storageKey="nexusnote-panel-primary"
>
  <div
    class="primary-sidebar"
    style="background: var(--wb-sidebar-background); color: var(--wb-sidebar-foreground);"
  >
    <div class="sidebar-header">
      {t(titleKey)}
    </div>

    <div class="sidebar-content">
      {#if activeView === 'explorer'}
        <ExplorerView />
      {:else if activeView === 'outline'}
        <OutlineView />
      {:else if activeView === 'frontmatter'}
        <FrontmatterPanel />
      {:else if activeView === 'search'}
        <SearchPanel />
      {/if}
    </div>
  </div>
</Panel>
