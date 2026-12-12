<script lang="ts">
  import { invoke } from '@nexus-note/ipc';
  import { getText, getPath, getFileName } from '../stores/doc-model.svelte';
  import { getEffectiveScheme } from '../stores/theme.svelte';
  import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
  import { getLogger, errorFields, beginJournalAction } from '@nexus-note/logger';
  import { t } from '@nexus-note/i18n';
  import { mapAppError } from '../errors/mapAppError';
  import { preprocessMarkdownForExport, mermaidExportContentHash } from '@nexus-note/nexus-utils';
  import { initMermaidHost, scheduleRender } from '@nexus-note/mermaid-host';
  import { sanitizeExportDocument } from '@nexus-note/sanitize';
  import Codicon from '../ui/Codicon.svelte';
  import { save as tauriSave } from '@tauri-apps/plugin-dialog';
  import { open as openExternal } from '@tauri-apps/plugin-shell';

  const log = getLogger('ExportModal');

  interface Props {
    onClose: () => void;
  }

  let { onClose }: Props = $props();

  let activeTab = $state<'html' | 'pdf'>('html');
  let isExporting = $state(false);
  let exportDone = $state(false);
  let exportPath = $state('');
  let exportError = $state('');
  let allowSafeHtml = $state(false);

  const text = $derived(getText());
  const docPath = $derived(getPath());
  const docName = $derived(getFileName());

  function getFolder(filePath: string): string {
    const lastSlash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
    return lastSlash > 0 ? filePath.slice(0, lastSlash) : filePath;
  }

  async function handleOpenFile() {
    if (!exportPath) return;
    try {
      await openExternal(exportPath);
    } catch (e) {
      log.warn('Failed to open exported file', { path: exportPath, ...errorFields(e) });
    }
  }

  async function handleOpenFolder() {
    if (!exportPath) return;
    try {
      await openExternal(getFolder(exportPath));
    } catch (e) {
      log.warn('Failed to open export folder', { path: exportPath, ...errorFields(e) });
    }
  }

  async function prepareExportContent(): Promise<string> {
    return await preprocessMarkdownForExport(text, {
      mermaidRenderer: async (code) => {
        try {
          initMermaidHost();
          return await scheduleRender(code, mermaidExportContentHash(code), { debounceMs: 0 });
        } catch (e) {
          log.debug('Mermaid export render failed', { ...errorFields(e) });
          return null;
        }
      },
    });
  }

  async function buildSanitizedHtml(exportContent: string, theme: string): Promise<string> {
    const fullHtml = await invoke<string>('preview_export_html', {
      content: exportContent,
      theme,
      allowSafeHtml,
    });
    return sanitizeExportDocument(fullHtml);
  }

  async function handlePrintPreview() {
    const action = beginJournalAction('export-print-preview', { docLen: text.length });
    isExporting = true;
    exportError = '';
    const theme = getEffectiveScheme();
    try {
      const exportContent = await prepareExportContent();
      const sanitizedHtml = await buildSanitizedHtml(exportContent, theme);
      const printHtml = sanitizedHtml.replace(
        '</body>',
        `<script>window.onload=function(){setTimeout(function(){window.print();},300);}<\/script>\n</body>`,
      );

      const printLabel = 'print-preview';
      const stale = await WebviewWindow.getByLabel(printLabel);
      if (stale) {
        // @tauri-apps/api v2 has no WebviewWindow.navigate — close the
        // stale window and recreate it with the new URL (same label).
        await stale.close();
      }
      const pw = new WebviewWindow(printLabel, {
        url: `data:text/html,${encodeURIComponent(printHtml)}`,
        title: t('export.printPreviewTitle', { name: docName }),
        width: 800,
        height: 600,
        center: true,
      });
      pw.once('tauri://created', () => {
        log.info('Print window created');
      });
      pw.once('tauri://error', (e) => {
        throw new Error(String(e));
      });
      action.end('done', { target: 'print-preview' });
    } catch (e) {
      exportError = mapAppError(e);
      log.error('Print preview failed', { ...errorFields(e) });
      action.warn('failed', { ...errorFields(e) });
    } finally {
      isExporting = false;
    }
  }

  async function handleExport() {
    const target = activeTab;
    const defaultName = (docName || 'document').replace(/\.[^.]+$/, '');
    let defaultPath: string | undefined;
    if (docPath) {
      const dir = docPath.replace(/[/\\][^/\\]+$/, '');
      defaultPath = `${dir}/${defaultName}.${target}`;
    } else {
      defaultPath = `${defaultName}.${target}`;
    }

    const filters =
      target === 'pdf'
        ? [{ name: `${t('dialog.filter.pdf')} (*.pdf)`, extensions: ['pdf'] }]
        : [{ name: `${t('dialog.filter.html')} (*.html)`, extensions: ['html', 'htm'] }];

    const selectedPath = await tauriSave({
      title: target === 'pdf' ? t('export.pdf') : t('export.html'),
      defaultPath,
      filters,
    });

    if (!selectedPath) {
      return;
    }

    const action = beginJournalAction('export', { target, docLen: text.length, path: selectedPath });
    isExporting = true;
    exportError = '';
    const theme = getEffectiveScheme();
    try {
      const exportContent = await prepareExportContent();
      const sanitizedHtml = await buildSanitizedHtml(exportContent, theme);
      const exportOpts: Record<string, string> = {
        theme,
        allow_safe_html: allowSafeHtml ? 'true' : 'false',
        html_document: sanitizedHtml,
      };

      const filePath = await invoke<string>('export_file', {
        content: exportContent,
        target,
        outPath: selectedPath,
        opts: exportOpts,
      });

      exportPath = filePath;
      exportDone = true;
      action.end('done', { target, path: exportPath });
    } catch (e) {
      exportError = mapAppError(e);
      log.error('Export failed', { target, ...errorFields(e) });
      action.warn('failed', { target, ...errorFields(e) });
    } finally {
      isExporting = false;
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="overlay"
  onclick={onClose}
  onkeydown={(e) => {
    if (e.key === 'Escape') onClose();
  }}
  role="dialog"
  aria-modal="true"
  aria-label={t('export.title')}
>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="modal"
    style="background: var(--wb-editor-background); border: 1px solid var(--wb-border);"
    onclick={(e) => e.stopPropagation()}
  >
    <div class="modal-header">
      <h2>{t('export.title')}</h2>
      <button class="close-btn" onclick={onClose}><Codicon name="close" size={14} /></button>
    </div>

    <div class="tab-bar">
        <button class="tab" class:active={activeTab === 'html'} onclick={() => (activeTab = 'html')}>
          <Codicon name="globe" size={14} />
          {t('export.html')}
        </button>
        <button class="tab" class:active={activeTab === 'pdf'} onclick={() => (activeTab = 'pdf')}>
          <Codicon name="file" size={14} />
          {t('export.pdf')}
        </button>
      </div>

      <div class="modal-body">
        {#if exportDone}
          <div class="success">
            <span class="success-icon"><Codicon name="check-circle" size={32} /></span>
            <div class="success-title">{t('notification.exportComplete')}</div>
            <p class="export-path">{exportPath}</p>
            <div class="success-actions">
              <button class="btn-action" onclick={handleOpenFile}>
                <Codicon name="file" size={14} />
                <span>{t('export.openFile')}</span>
              </button>
              <button class="btn-action" onclick={handleOpenFolder}>
                <Codicon name="folder" size={14} />
                <span>{t('export.openFolder')}</span>
              </button>
            </div>
          </div>
        {:else if isExporting}
          <div class="exporting">
            <p>{t('common.saving')}</p>
          </div>
        {:else}
          <div class="preview">
            <h3>{docName}</h3>
            <p class="text-preview">{text.slice(0, 300)}{text.length > 300 ? '...' : ''}</p>
          </div>
          {#if exportError}
            <div class="error">{exportError}</div>
          {/if}

          <!-- Sprint 3.2: lezerOnly feature notice — only rendered in editor preview -->
          <div class="lezer-only-notice">
            <Codicon name="info" size={12} />
            <span>{t('export.lezerOnlyNotice')}</span>
          </div>
          <div class="lezer-only-notice math-notice">
            <Codicon name="info" size={12} />
            <span>{t('export.mathRenderNotice')}</span>
          </div>
          <label class="export-option">
            <input type="checkbox" bind:checked={allowSafeHtml} />
            <span>{t('export.allowSafeHtml')}</span>
          </label>
          <p class="export-option-hint">{t('export.allowSafeHtmlHint')}</p>
        {/if}
      </div>

      <div class="modal-footer">
        {#if exportDone}
          <button class="btn-primary" onclick={onClose}>{t('common.close')}</button>
        {:else}
          <button class="btn-secondary" onclick={onClose}>{t('common.cancel')}</button>
          {#if activeTab === 'pdf'}
            <button class="btn-secondary" onclick={handlePrintPreview} disabled={isExporting}>
              {t('export.printPreview')}
            </button>
          {/if}
          <button class="btn-primary" onclick={handleExport} disabled={isExporting}>
            {isExporting ? t('common.saving') : t('export.exportBtn')}
          </button>
        {/if}
      </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    justify-content: center;
    align-items: center;
    background: rgba(0, 0, 0, 0.3);
  }
  .modal {
    width: 480px;
    border-radius: 12px;
    box-shadow: 0 8px 40px rgba(0, 0, 0, 0.2);
    display: flex;
    flex-direction: column;
    animation: slide-up-subtle 0.18s ease-out;
  }
  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    border-bottom: 1px solid var(--wb-border);
  }
  .modal-header h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  .close-btn {
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    font-size: 16px;
    cursor: pointer;
    opacity: 0.5;
  }
  .tab-bar {
    display: flex;
    border-bottom: 1px solid var(--wb-border);
  }
  .tab {
    flex: 1;
    padding: 8px;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    font-size: 12px;
    cursor: pointer;
    border-bottom: 2px solid transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  .tab.active {
    border-bottom-color: var(--wb-accent);
  }
  .modal-body {
    padding: 20px;
  }
  .preview {
    margin-bottom: 16px;
  }
  .preview h3 {
    font-size: 14px;
    margin: 0 0 8px 0;
  }
  .text-preview {
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    background: var(--wb-input-background);
    padding: 12px;
    border-radius: 6px;
    white-space: pre-wrap;
    max-height: 120px;
    overflow: hidden;
  }
  .success {
    text-align: center;
    padding: 16px 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .success-icon {
    color: #10b981;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
  }
  .success-title {
    font-size: 15px;
    font-weight: 600;
  }
  .export-path {
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    background: var(--wb-input-background);
    padding: 8px 12px;
    border-radius: 6px;
    border: 1px solid var(--wb-border);
    word-break: break-all;
    max-width: 100%;
    margin: 4px 0 12px 0;
  }
  .success-actions {
    display: flex;
    gap: 10px;
    justify-content: center;
  }
  .btn-action {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border-radius: 6px;
    border: 1px solid var(--wb-border);
    background: var(--wb-input-background);
    color: var(--wb-editor-foreground);
    font-size: 12px;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
  }
  .btn-action:hover {
    background: var(--wb-hover-background, rgba(255, 255, 255, 0.08));
    border-color: var(--wb-accent);
  }
  .exporting {
    text-align: center;
    padding: 24px;
    font-size: 13px;
    opacity: 0.6;
  }
  .error {
    color: #dc2626;
    font-size: 12px;
    margin-top: 8px;
  }
  .lezer-only-notice {
    margin-top: 12px;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--wb-input-background);
    border: 1px dashed var(--wb-border);
    font-size: 11px;
    color: var(--wb-sidebar-foreground);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .export-option {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
    font-size: 12px;
    cursor: pointer;
  }
  .export-option-hint {
    margin: 4px 0 0 22px;
    font-size: 11px;
    color: var(--wb-sidebar-foreground);
  }
  .modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 20px;
    border-top: 1px solid var(--wb-border);
  }
  .btn-primary,
  .btn-secondary {
    padding: 6px 16px;
    border-radius: 6px;
    font-size: 13px;
    cursor: pointer;
    border: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .btn-primary {
    background: var(--wb-accent);
    color: white;
  }
  .btn-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-secondary {
    background: transparent;
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
  }
</style>
