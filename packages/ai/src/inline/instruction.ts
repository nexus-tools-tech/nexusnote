/**
 * Classify Ctrl+K / infill user instructions.
 *
 * Completions without an instruction continue PREFIX. Once the user types an
 * instruction, that task wins — especially document-level asks like 总结.
 */

const DOCUMENT_TASK_RE =
  /(?:总结|概括|梳理|摘要|大纲|要点|全文|整篇|这篇文章|本文|这篇|tldr|tl;dr|summarize|summary|outline|analyse|analyze)/i;

export function isDocumentTaskInstruction(text: string | undefined): boolean {
  return !!text && DOCUMENT_TASK_RE.test(text.trim());
}

export function hasUserInstruction(text: string | undefined): boolean {
  return !!text?.trim();
}
