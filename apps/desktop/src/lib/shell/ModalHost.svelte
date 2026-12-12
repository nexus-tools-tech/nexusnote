<script lang="ts">
  /**
   * ModalHost — centralized lazy-loading modal container.
   *
   * Manages dynamic imports for all modal components and renders them
   * when their respective open state is true.
   *
   * Ported from the old App.svelte modal management.
   */

  import { onMount } from 'svelte';
  import I18nBridge from '../ui/I18nBridge.svelte';

  interface Props {
    isCommandPaletteOpen: boolean;
    onCloseCommandPalette: () => void;
    isPreferencesOpen: boolean;
    onClosePreferences: () => void;
    isExportOpen: boolean;
    onCloseExport: () => void;
    isSnapshotOpen: boolean;
    isKeyboardShortcutsOpen: boolean;
    onCloseKeyboardShortcuts: () => void;
  }

  let {
    isCommandPaletteOpen,
    onCloseCommandPalette,
    isPreferencesOpen,
    onClosePreferences,
    isExportOpen,
    onCloseExport,
    isSnapshotOpen,
    isKeyboardShortcutsOpen,
    onCloseKeyboardShortcuts,
  }: Props = $props();

  // Lazy-loaded modal components
  let CommandPalette: any = $state(null);
  let PreferencesModal: any = $state(null);
  let ExportModal: any = $state(null);
  let SnapshotTimeline: any = $state(null);
  let ConflictResolutionDialog: any = $state(null);
  let KeyboardShortcutsModal: any = $state(null);

  async function loadCommandPalette() {
    if (!CommandPalette)
      CommandPalette = (await import('../components/CommandPalette.svelte')).default;
  }
  async function loadPreferencesModal() {
    if (!PreferencesModal)
      PreferencesModal = (await import('../components/PreferencesModal.svelte')).default;
  }
  async function loadExportModal() {
    if (!ExportModal) ExportModal = (await import('../components/ExportModal.svelte')).default;
  }
  async function loadSnapshotTimeline() {
    if (!SnapshotTimeline)
      SnapshotTimeline = (await import('../components/SnapshotTimeline.svelte')).default;
  }
  async function loadConflictResolutionDialog() {
    if (!ConflictResolutionDialog)
      ConflictResolutionDialog = (await import('../components/ConflictResolutionDialog.svelte'))
        .default;
  }
  async function loadKeyboardShortcutsModal() {
    if (!KeyboardShortcutsModal)
      KeyboardShortcutsModal = (await import('../components/KeyboardShortcutsModal.svelte'))
        .default;
  }

  // Trigger lazy loading when modals open
  $effect(() => {
    if (isCommandPaletteOpen) loadCommandPalette();
  });
  $effect(() => {
    if (isPreferencesOpen) loadPreferencesModal();
  });
  $effect(() => {
    if (isExportOpen) loadExportModal();
  });
  $effect(() => {
    if (isSnapshotOpen) loadSnapshotTimeline();
  });
  $effect(() => {
    if (isKeyboardShortcutsOpen) loadKeyboardShortcutsModal();
  });

  onMount(() => {
    requestAnimationFrame(() => {
      loadConflictResolutionDialog();
      loadPreferencesModal();
    });
  });
</script>

<I18nBridge>
  <div class="modal-host">
  {#if isCommandPaletteOpen && CommandPalette}
    <CommandPalette onClose={onCloseCommandPalette} />
  {/if}

  {#if isPreferencesOpen && PreferencesModal}
    <PreferencesModal onClose={onClosePreferences} />
  {/if}

  {#if isExportOpen && ExportModal}
    <ExportModal onClose={onCloseExport} />
  {/if}

  {#if isSnapshotOpen && SnapshotTimeline}
    <SnapshotTimeline />
  {/if}

  {#if isKeyboardShortcutsOpen && KeyboardShortcutsModal}
    <KeyboardShortcutsModal onClose={onCloseKeyboardShortcuts} />
  {/if}

  <!-- Always-mounted overlays (loaded after first paint) -->
  {#if ConflictResolutionDialog}
    <ConflictResolutionDialog />
  {/if}
  </div>
</I18nBridge>

<style>
  .modal-host {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 10000;
  }
  .modal-host > :global(*) {
    pointer-events: auto;
  }
</style>
