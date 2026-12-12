<script lang="ts">
  /**
   * Frontmatter panel ? displays YAML metadata (tags, title, date, author)
   * extracted from the current document's frontmatter block.
   *
   * Product doc ?6.8: "Block ???? / ?? / ?? / ?? / ??"
   * This panel surfaces frontmatter metadata for quick viewing and editing.
   */

  import { getTags, getFrontmatter, getFileName } from '../stores/doc-model.svelte';
  import { getPath } from '../stores/doc-model.svelte';
  import { t } from '@nexus-note/i18n';
  import Codicon from '../ui/Codicon.svelte';
  import type { CodiconName } from '../ui/codicon-map';

  const tags = $derived(getTags());
  const frontmatter = $derived(getFrontmatter());
  const fileName = $derived(getFileName());
  const filePath = $derived(getPath());

  // Computed properties
  const hasFrontmatter = $derived(frontmatter !== null && Object.keys(frontmatter).length > 1);
  const displayFields = $derived(() => {
    if (!frontmatter) return [];
    const fields: Array<{ key: string; value: string; iconName: CodiconName }> = [];
    if (frontmatter.title)
      fields.push({ key: 'Title', value: frontmatter.title, iconName: 'pencil' });
    if (typeof frontmatter.author === 'string' && frontmatter.author)
      fields.push({ key: 'Author', value: frontmatter.author, iconName: 'pencil' });
    if (typeof frontmatter.date === 'string' && frontmatter.date)
      fields.push({ key: 'Date', value: frontmatter.date, iconName: 'calendar' });
    // Show other custom fields except tags (handled separately)
    for (const [key, value] of Object.entries(frontmatter)) {
      if (!['tags', 'title', 'author', 'date'].includes(key) && typeof value === 'string') {
        fields.push({ key, value, iconName: 'clipboard' });
      }
    }
    return fields;
  });

  let isExpanded = $state(true);
</script>

<div class="frontmatter-panel" style="border-bottom: 1px solid var(--wb-border);">
  <button class="panel-toggle" onclick={() => (isExpanded = !isExpanded)}>
    <Codicon name={isExpanded ? 'chevron-down' : 'chevron-right'} size={10} />
    <span>{t('frontmatter.metadata')}</span>
    <span class="file-label">{fileName}</span>
  </button>

  {#if isExpanded}
    <div class="panel-body">
      <!-- File info -->
      <div class="field-row">
        <Codicon name="file" size={12} class="field-icon" />
        <span class="field-key">{t('frontmatter.file')}</span>
        <span class="field-value" title={filePath ?? ''}>{fileName}</span>
      </div>

      <!-- Frontmatter fields -->
      {#if hasFrontmatter}
        {#each displayFields() as field}
          <div class="field-row">
            <Codicon name={field.iconName} size={12} class="field-icon" />
            <span class="field-key">{field.key}</span>
            <span class="field-value">{field.value}</span>
          </div>
        {/each}
      {/if}

      <!-- Tags -->
      {#if tags.length > 0}
        <div class="field-row">
          <Codicon name="tag" size={12} class="field-icon" />
          <span class="field-key">{t('frontmatter.tags')}</span>
          <span class="field-value tags-row">
            {#each tags as tag}
              <span class="tag-chip">{tag}</span>
            {/each}
          </span>
        </div>
      {/if}

      {#if tags.length === 0 && !hasFrontmatter}
        <div class="empty-hint">
          {t('frontmatter.emptyHint')}
          <pre class="hint-code">---
title: My Document
date: 2026-01-01
tags: [tag1, tag2]
---</pre>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .frontmatter-panel {
    flex-shrink: 0;
    user-select: none;
  }

  .panel-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 6px 12px;
    border: none;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
    opacity: 0.7;
    transition: opacity 0.15s;
  }

  .panel-toggle:hover {
    opacity: 1;
  }

  .file-label {
    margin-left: auto;
    font-weight: 400;
    opacity: 0.6;
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-body {
    padding: 4px 12px 10px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .field-row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--wb-sidebar-foreground);
    padding: 2px 4px;
    border-radius: 3px;
  }

  .field-row:hover {
    background: var(--wb-list-hover-background);
  }

  :global(.field-icon) {
    flex-shrink: 0;
    opacity: 0.6;
  }

  .field-key {
    font-weight: 500;
    min-width: 40px;
    opacity: 0.7;
    flex-shrink: 0;
  }

  .field-value {
    flex: 1;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
  }

  .tags-row {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }

  .tag-chip {
    padding: 1px 8px;
    background: var(--wb-accent);
    color: white;
    border-radius: 10px;
    font-size: 10px;
    font-weight: 500;
    white-space: nowrap;
  }

  .empty-hint {
    font-size: 10px;
    opacity: 0.5;
    line-height: 1.5;
    padding: 4px;
  }

  .hint-code {
    font-family: var(--font-mono);
    font-size: 10px;
    background: var(--wb-input-background);
    border-radius: 4px;
    padding: 6px 8px;
    margin: 6px 0 0;
    line-height: 1.5;
  }
</style>
