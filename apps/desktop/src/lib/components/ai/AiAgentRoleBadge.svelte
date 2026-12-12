<script lang="ts">
  import type { AgentRole } from '@nexus-note/ai';
  import { t } from '@nexus-note/i18n';

  interface Props {
    role: AgentRole | null;
  }

  let { role }: Props = $props();

  const labelKeys: Record<AgentRole, string> = {
    analyst: 'ai.role.analyst',
    editor: 'ai.role.editor',
    planner: 'ai.role.planner',
  };
</script>

{#if role}
  <span class="role-badge" data-role={role}>{t(labelKeys[role])}</span>
{/if}

<style>
  .role-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-border));
    color: var(--wb-accent);
  }
  .role-badge[data-role='analyst'] {
    color: #60a5fa;
    border-color: color-mix(in srgb, #60a5fa 35%, var(--wb-border));
    background: color-mix(in srgb, #60a5fa 12%, transparent);
  }
  .role-badge[data-role='planner'] {
    color: #a78bfa;
    border-color: color-mix(in srgb, #a78bfa 35%, var(--wb-border));
    background: color-mix(in srgb, #a78bfa 12%, transparent);
  }
</style>
