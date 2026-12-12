<script lang="ts">
  import DocumentPane from '../components/DocumentPane.svelte';
  import AgentReviewPane from '../components/AgentReviewPane.svelte';
  import TabBar from '../components/TabBar.svelte';
  import I18nBridge from '../ui/I18nBridge.svelte';
  import { isAgentReviewTabActive } from '../stores/agent-review.svelte';
  import { revertAgentChanges } from '../stores/ai-chat.svelte';

  const showReviewPane = $derived(isAgentReviewTabActive());

  function handleReviewUndo(): void {
    void revertAgentChanges();
  }
</script>

<div class="editor-group">
  <I18nBridge>
    <TabBar />
  </I18nBridge>

  <div class="editor-chrome">
    {#if showReviewPane}
      <I18nBridge>
        <AgentReviewPane onUndo={() => void handleReviewUndo()} />
      </I18nBridge>
    {:else}
      <DocumentPane />
    {/if}
  </div>
</div>

<style>
  .editor-group {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
    min-width: 0;
  }

  .editor-chrome {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
    min-height: 0;
  }
</style>
