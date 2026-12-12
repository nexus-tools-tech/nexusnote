import { t } from '@nexus-note/i18n';
import type { ToolStep } from '@nexus-note/ai';

const TOOL_IDS = [
  'list_dir',
  'read_file',
  'glob_files',
  'grep_content',
  'search_workspace',
  'write_file',
  'edit_file',
  'apply_patch',
  'run_shell',
  'submit_plan',
  'delegate_task',
] as const;

export function friendlyToolLabel(toolName: string, status: ToolStep['status']): string {
  const base = TOOL_IDS.includes(toolName as (typeof TOOL_IDS)[number])
    ? `ai.tool.${toolName}`
    : null;

  if (!base) {
    if (status === 'running') return t('ai.tool.generic.running');
    if (status === 'error') return t('ai.tool.generic.error');
    return t('ai.tool.generic.done');
  }

  if (status === 'running') return t(`${base}.running`);
  if (status === 'error') return t(`${base}.error`);
  return t(`${base}.done`);
}

export function withFriendlyLabel(step: ToolStep): ToolStep {
  const toolName = step.toolName || step.label;
  return {
    ...step,
    label: friendlyToolLabel(toolName, step.status),
  };
}
