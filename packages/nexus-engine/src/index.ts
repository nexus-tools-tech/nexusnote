export { createMdEditor, buildFeatureConfigs, type FeatureConfigInputs } from './create-editor';
export { splitFrontmatter, joinFrontmatter, type SplitDocument } from './frontmatter';
export { closeUnclosedFences } from './fence-repair';
export { buildCrepeLocaleStrings, type CrepeLocaleStrings } from './locale-strings';
export { collectTextMatches, buildPlainTextIndex, slugifyHeading, type TextMatch } from './find';
export {
  createSearchMatchPlugin,
  searchMatchPluginKey,
  type SearchMatchState,
} from './search-plugin';
export { templateCommands } from './templates';
export {
  searchCodeLanguages,
  PINNED_LANGUAGES,
  LANGUAGE_SUGGESTION_LIMIT,
} from './code-languages';
export {
  canTurnInto,
  turnIntoTargets,
  headingLevelOf,
  cycleHeadingLevel,
  HEADING_TARGETS,
  LEAF_TARGETS,
  ALL_TARGETS,
  type BlockKind,
  type BlockTarget,
  type BlockInfo,
} from './block-format';
export { lineRangeInMarkdown } from './line-range';
export type {
  EditorHandle,
  MdSelection,
  MdTextMatch,
  OutlineHeading,
  GhostState,
  CreateMdEditorOptions,
} from './types';
