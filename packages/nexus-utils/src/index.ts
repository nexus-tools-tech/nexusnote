export {
  extractFrontmatter,
  stripFrontmatter,
  type Frontmatter,
} from './frontmatter';
export { AutosaveManager, type AutosaveOptions, type AutosaveState } from './autosave';
export {
  normalizeDocumentText,
  stripInvisibleCharacters,
  containsInvisibleCharacters,
  MARKDOWN_PREFIX_SPACE_RE,
} from './normalize';
export {
  preprocessMarkdownForExport,
  mermaidExportContentHash,
  type ExportPreprocessOptions,
  type MermaidExportRenderer,
} from './export-preprocess';
export {
  buildOutlineFromText,
  findHeadingOffset,
  type OutlineItem,
} from './outline';
export { stripMarkdownCodeFences } from './strip-fences';
export { lineRangeOffsets } from './line-offsets';
