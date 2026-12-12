export {
  classifyBlock,
  completionLengthFromSetting,
  headingPathBeforeCursor,
  inFenceInText,
  fenceStateAt,
  FENCE_SCAN_MAX_LINES,
  inFrontmatterAtDocument,
  lineMarker,
  maxTokensFor,
  openFenceLanguage,
  isBacktickTokenLine,
  refineBlockKind,
  unclosedBacktickCloser,
  type BlockKind,
  type CompletionLengthTier,
} from './block-kind';

export { inferStyleSuffix } from './style';

export {
  PREFIX_WINDOW,
  SUFFIX_WINDOW,
  SURROUND_WINDOW,
  buildCompletionPack,
  buildRewritePack,
  cacheKeyForPack,
  currentSectionSlice,
  currentSectionRange,
  findNextAtxHeading,
  extractWikiLinkTargets,
  snippetDuplicatesPrefix,
  type CompletionPack,
  type RewritePack,
  type PackDocumentMeta,
  type BuildPackOptions,
} from './pack';

export { blockKindInstruction, infillMessages, rewriteMessages } from './prompt';
export { isDocumentTaskInstruction, hasUserInstruction } from './instruction';

export {
  postprocessInfill,
  fallbackInfill,
  chooseInfillResult,
  postprocessRewrite,
  postprocessInfillPartial,
  stripMeta,
  completionRepeatsPrefix,
  languageJump,
  resumesForeignContext,
} from './postprocess';

export { streamInfill, streamRewrite, streamRewriteChunks, type InlineStreamCallbacks, INFILL_TEMPERATURE, REWRITE_TEMPERATURE, buildInfillChatRequest, buildRewriteChatRequest } from './stream';
