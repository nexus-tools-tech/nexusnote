/**
 * Chat message Markdown → safe HTML via marked + DOMPurify.
 */

import { marked } from 'marked';
import { sanitize } from '@nexus-note/sanitize';

marked.use({
  gfm: true,
  breaks: true,
  hooks: {
    postprocess(html) {
      return html.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ');
    },
  },
});

/** Collapse excessive blank lines from model output before rendering. */
function normalizeChatMarkdown(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

/** Render assistant message Markdown to sanitized HTML. */
export function renderChatMarkdown(text: string): string {
  const normalized = normalizeChatMarkdown(text);
  if (!normalized) return '';
  const html = marked.parse(normalized, { async: false }) as string;
  return sanitize(html);
}

/** Escape plain user text (preserve line breaks). */
export function renderPlainText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');
}
