import type { ChatDocContext } from '../stores/ai-chat.svelte';
import { t } from '@nexus-note/i18n';

export function fileTypeBadge(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) return 'TXT';
  return fileName
    .slice(dot + 1)
    .toUpperCase()
    .slice(0, 4);
}

export function formatComposerContextChip(ctx: ChatDocContext): string {
  const range =
    ctx.startLine === ctx.endLine ? String(ctx.startLine) : `${ctx.startLine}-${ctx.endLine}`;
  return `${fileTypeBadge(ctx.fileName)} ${ctx.fileName} (${range})`;
}

export function formatChatContextLabel(ctx: ChatDocContext): string {
  const lineLabel =
    ctx.startLine === ctx.endLine
      ? t('ai.chat.selectionLineSingle', { line: ctx.startLine })
      : t('ai.chat.selectionLineRange', { start: ctx.startLine, end: ctx.endLine });
  return t('ai.chat.selectionContext', { file: ctx.fileName, lines: lineLabel });
}
