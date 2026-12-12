<script lang="ts">
  import { t } from '@nexus-note/i18n';
</script>

<div class="byok-hint" data-testid="oss-byok-hint">
  <p class="byok-hint-title">{t('ai.byokHint.title')}</p>
  <p class="byok-hint-desc">{t('ai.byokHint.desc')}</p>
  <a
    class="byok-hint-link"
    href="https://nexustools.tech/apps/nexusnote?utm_source=oss-app&utm_medium=ai-empty-state&utm_campaign=byok-hint"
    target="_blank"
    rel="noopener noreferrer"
  >
    {t('ai.byokHint.officialLink')} →
  </a>
</div>

<style>
  .byok-hint {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-md, 6px);
    border: 1px solid color-mix(in srgb, var(--wb-border, #3c3c3c) 80%, transparent);
    background: color-mix(in srgb, var(--wb-editor-background, transparent) 55%, transparent);
    font-size: 12px;
    line-height: 1.5;
  }

  .byok-hint-title {
    margin: 0 0 4px;
    font-weight: 600;
    color: var(--wb-editor-foreground);
  }

  .byok-hint-desc {
    margin: 0 0 6px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.82;
  }

  .byok-hint-link {
    display: inline-block;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--wb-accent, #3b82f6);
    text-decoration: none;
  }

  .byok-hint-link:hover {
    text-decoration: underline;
  }
</style>
