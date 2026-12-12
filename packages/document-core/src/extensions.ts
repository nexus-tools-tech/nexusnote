/**
 * Supported file extensions — shared whitelist (TS mirror of Rust extensions.rs).
 */

export const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx']);
export const PLAIN_EXTENSIONS = new Set(['txt', 'text', 'log', 'csv', 'tsv']);
export const CODE_EXTENSIONS = new Set([
  'py',
  'rs',
  'ts',
  'tsx',
  'js',
  'jsx',
  'json',
  'yaml',
  'yml',
  'xml',
  'toml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'sql',
  'sh',
  'bash',
  'zsh',
  'go',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'php',
  'rb',
  'swift',
  'kt',
  'lua',
  'r',
  'dockerfile',
  'makefile',
  'ini',
  'cfg',
  'conf',
]);
export const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico']);
export const PDF_EXTENSIONS = new Set(['pdf']);

export const ALL_DOCUMENT_EXTENSIONS = new Set([
  ...MARKDOWN_EXTENSIONS,
  ...PLAIN_EXTENSIONS,
  ...CODE_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
  ...PDF_EXTENSIONS,
]);

const EXT_TO_LANGUAGE: Record<string, string> = {
  py: 'python',
  rs: 'rust',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  toml: 'toml',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'css',
  less: 'css',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  go: 'go',
  java: 'java',
  c: 'cpp',
  cpp: 'cpp',
  h: 'cpp',
  hpp: 'cpp',
  cs: 'java',
  php: 'php',
  rb: 'ruby',
  swift: 'swift',
  kt: 'java',
  lua: 'lua',
  r: 'r',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
};

export function extensionFromPath(filePath: string): string {
  const name = filePath.split(/[/\\]/).pop() ?? filePath;
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return '';
  return name.slice(dot + 1).toLowerCase();
}

export function languageFromExtension(ext: string): string | undefined {
  return EXT_TO_LANGUAGE[ext.toLowerCase()];
}

export function isSupportedExtension(ext: string): boolean {
  return ALL_DOCUMENT_EXTENSIONS.has(ext.toLowerCase());
}

export function kindFromExtension(ext: string): import('./kinds.js').DocumentKind | null {
  const e = ext.toLowerCase();
  if (e === 'mdx') {
    return { family: 'text', subtype: 'markdown', language: 'mdx' };
  }
  if (MARKDOWN_EXTENSIONS.has(e)) {
    return { family: 'text', subtype: 'markdown' };
  }
  if (PLAIN_EXTENSIONS.has(e)) {
    return { family: 'text', subtype: 'plain' };
  }
  if (CODE_EXTENSIONS.has(e)) {
    return { family: 'text', subtype: 'code', language: languageFromExtension(e) };
  }
  if (PDF_EXTENSIONS.has(e)) {
    return { family: 'binary', subtype: 'pdf', mime: 'application/pdf' };
  }
  if (IMAGE_EXTENSIONS.has(e)) {
    const mime =
      e === 'svg'
        ? 'image/svg+xml'
        : e === 'jpg' || e === 'jpeg'
          ? 'image/jpeg'
          : `image/${e === 'ico' ? 'x-icon' : e}`;
    return { family: 'binary', subtype: 'image', mime };
  }
  return null;
}

/** Native file-dialog filters grouped by document family. */
export interface DocumentDialogFilterLabels {
  allDocuments: string;
  markdown: string;
  plainText: string;
  code: string;
  pdf: string;
  images: string;
}

export function documentDialogFilters(
  labels: DocumentDialogFilterLabels,
): Array<{ name: string; extensions: string[] }> {
  return [
    { name: labels.allDocuments, extensions: [...ALL_DOCUMENT_EXTENSIONS] },
    { name: labels.markdown, extensions: [...MARKDOWN_EXTENSIONS] },
    { name: labels.plainText, extensions: [...PLAIN_EXTENSIONS] },
    { name: labels.code, extensions: [...CODE_EXTENSIONS] },
    { name: labels.pdf, extensions: [...PDF_EXTENSIONS] },
    { name: labels.images, extensions: [...IMAGE_EXTENSIONS] },
  ];
}
