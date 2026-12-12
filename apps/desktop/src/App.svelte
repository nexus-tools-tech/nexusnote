<script lang="ts">
  import AppShell from './lib/shell/AppShell.svelte';
  import DefaultHandlerPrompt from './lib/components/DefaultHandlerPrompt.svelte';
  import CrashReportModal from './lib/components/CrashReportModal.svelte';
  import I18nBridge from './lib/ui/I18nBridge.svelte';
</script>

<AppShell />
<I18nBridge>
  <DefaultHandlerPrompt />
  <CrashReportModal />
</I18nBridge>
