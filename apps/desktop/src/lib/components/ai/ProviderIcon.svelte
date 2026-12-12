<script lang="ts">
  import type { ProviderId } from '@nexus-note/ai';
  import Codicon from '../../ui/Codicon.svelte';

  interface Props {
    provider: ProviderId;
    size?: number;
  }

  let { provider, size = 16 }: Props = $props();

  const brandColors: Record<ProviderId, string> = {
    openai: '#10a37f',
    anthropic: '#d97757',
    google: '#4285f4',
    xai: '#1a1a2e',
    cerebras: '#6c5ce7',
    groq: '#f97316',
    deepseek: '#4f46e5',
    mistral: '#dc2626',
    openrouter: '#8b5cf6',
    'openai-compatible': '#6b7280',
    lmstudio: '#0891b2',
    ollama: '#059669',
  };

  const iconSize = $derived(Math.max(10, Math.round(size * 0.55)));
</script>

<span
  class="provider-icon"
  style="width: {size}px; height: {size}px; --brand-color: {brandColors[provider]};"
  aria-hidden="true"
  title={provider}
>
  <Codicon name="server" size={iconSize} />
  <span class="brand-dot"></span>
</span>

<style>
  .provider-icon {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-sm, 4px);
    background: color-mix(in srgb, var(--brand-color) 12%, var(--wb-editor-background));
    border: 1px solid color-mix(in srgb, var(--brand-color) 28%, var(--wb-border));
    color: var(--wb-sidebar-foreground);
    flex-shrink: 0;
  }

  .brand-dot {
    position: absolute;
    right: 1px;
    bottom: 1px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--brand-color);
    box-shadow: 0 0 0 1px var(--wb-editor-background);
  }
</style>
