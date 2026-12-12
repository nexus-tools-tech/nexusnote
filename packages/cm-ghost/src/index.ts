export {
  ghostTextExtension,
  getGhost,
  setGhost,
  clearGhost,
  dismissGhost,
  acceptGhost,
  isEditorComposing,
  configureGhostDismissHandler,
  configureGhostAcceptHandler,
  configureInlineCompleteHandler,
  ghostField,
  setGhostEffect,
  type GhostState,
} from './ghost-text';

export {
  inlineDiffExtension,
  getInlineDiff,
  setInlineDiff,
  clearInlineDiff,
  acceptInlineDiff,
  configureDiffRejectHandler,
  inlineDiffField,
  setInlineDiffEffect,
  type InlineDiffState,
} from './inline-diff';

export { imeCompositionGuard, compositionState, setComposing, isComposing } from './ime-guard';
export { cmChromeTheme } from './cm-chrome-theme';
export { codeLanguages } from './code-languages';
export { computeInlineDiffMarks, type DiffMark } from './inline-line-diff';
