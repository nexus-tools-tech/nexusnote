/**
 * Framework-agnostic handle for the Milkdown Crepe Markdown editor.
 * Desktop menus / AI / sidebar must only talk through this API.
 */

export type {
  BlockKind,
  BlockTarget,
  BlockInfo,
} from './block-format';

export interface MdSelection {
  /** ProseMirror document positions (NOT Markdown string indices). */
  pmFrom: number;
  pmTo: number;
  /** Plain textContent of the selection. */
  text: string;
  /** Serialized Markdown for the selection range. */
  markdown: string;
  /** Best-effort 1-based line numbers in serialized full document. */
  startLine: number;
  endLine: number;
}

export interface OutlineHeading {
  id: string;
  text: string;
  level: number;
}

export interface MdTextMatch {
  /** ProseMirror range covering the match (including any markup tokens). */
  pmFrom: number;
  pmTo: number;
  /** Plain text of the match. */
  text: string;
}

export interface GhostState {
  text: string;
  from: number;
  pending: boolean;
  requestId: string;
}

export interface EditorHandle {
  /** Full document as Markdown (remark-serialized). */
  getMarkdown(): string;
  /** Replace entire document. Suppresses userEdit feedback when programmatic. */
  setMarkdown(markdown: string, opts?: { programmatic?: boolean }): void;
  /** Replace a ProseMirror range with Markdown (parsed as fragment). */
  replaceRange(pmFrom: number, pmTo: number, markdown: string): void;
  undo(): boolean;
  redo(): boolean;
  focus(): void;
  blur(): void;
  destroy(): void;
  getSelection(): MdSelection | null;
  /** Fast ProseMirror selection bounds without remark AST serialization. */
  getPmSelection?(): { from: number; to: number } | null;
  /** Viewport coords of the caret (selection head) for overlay anchoring. */
  getCaretCoords(): { x: number; top: number; bottom: number } | null;
  setSelection(pmFrom: number, pmTo: number, opts?: { focus?: boolean }): void;
  selectAll(): void;
  insertMarkdown(markdown: string, inline?: boolean): void;
  toggleStrong(): boolean;
  toggleEmphasis(): boolean;
  toggleInlineCode(): boolean;
  toggleStrikethrough(): boolean;
  /**
   * Remove all inline marks (bold/italic/code/strike/link/…) in the selection.
   * Mirrors MarkText inline toolbar "Eliminate". Returns false on empty selection.
   */
  clearInlineFormat(): boolean;
  /** Toggle a link on the selection (collapsed caret inserts `href` as linked text). */
  insertLink(href: string, title?: string): boolean;
  /** Insert an inline image at the caret. */
  insertImage(src: string, alt?: string): boolean;
  // ── Block format (MarkText paragraph-front-menu parity) ──────────────
  /** Describe the outmost block at the caret (null when unavailable). */
  getBlockInfo(): import('./block-format').BlockInfo | null;
  /** Describe the outmost block at viewport coordinates (for handle/right-click). */
  getBlockInfoAtCoords(x: number, y: number): import('./block-format').BlockInfo | null;
  /**
   * Move the caret into the block at viewport coordinates so subsequent
   * block actions target it (MarkText stores the menu block; we retarget
   * the selection). False when no block resolves there.
   */
  selectBlockAtCoords(x: number, y: number): boolean;
  /** Whether the caret block can be turned into `target` in place. */
  canTurnInto(target: import('./block-format').BlockTarget): boolean;
  /**
   * Turn the caret block into `target`, preserving text. Whole-block targets
   * (table/code/math/image/divider) on a non-empty paragraph are inserted
   * *below* instead of replacing (MarkText `insertBlockBelowByLabel` parity).
   */
  turnInto(target: import('./block-format').BlockTarget): boolean;
  /** Clone the outmost block and insert the copy right after it. */
  duplicateBlock(): boolean;
  /** Insert an empty paragraph right after the outmost block and focus it. */
  insertParagraphAfter(): boolean;
  /**
   * Delete the outmost block. Caret falls back to prev-block end, next-block
   * start, or a fresh empty paragraph (mirrors MarkText `_applyMetaAction`). 
   */
  deleteBlock(): boolean;
  /** Heading level cycle (MarkText `_changeHeadingLevel` parity). */
  upgradeHeading(): boolean;
  degradeHeading(): boolean;
  /**
   * Wrap the caret block in a list, convert between list kinds, or unwrap
   * when already that kind (toggle-off parity with MarkText `_turnIntoList`).
   */
  toggleList(kind: 'bullet' | 'ordered' | 'task'): boolean;
  /**
   * Return the caret block to plain paragraph form: lists/quote unwrap
   * preserving children, headings/hr/code-fence leaves become paragraphs,
   * tables stay untouched (MarkText `resetToParagraph` parity).
   */
  unwrapToParagraph(): boolean;
  /** Flip the task-list checkbox at the caret. */
  toggleTaskChecked(): boolean;
  /**
   * Toggle loose/tight on the list at the caret (MarkText `loose-list-item`
   * parity: flips the list `spread` meta, structure and position kept).
   */
  toggleLooseList(): boolean;
  /** Code-fence language switch (mirrors MarkText language selector). */
  setCodeBlockLanguage(lang: string): boolean;
  /** Focus the source of a math/html fenced block (PreviewToolBar Edit). */
  editFencedBlock(): boolean;
  /** Replace a math/html fenced block with an empty paragraph (Delete). */
  removeFencedBlock(): boolean;
  // ── Table (MarkText tableRowColumMenu + tableColumnToolbar parity) ────
  insertTableRowAbove(): boolean;
  insertTableRowBelow(): boolean;
  deleteTableRow(): boolean;
  insertTableColLeft(): boolean;
  insertTableColRight(): boolean;
  deleteTableCol(): boolean;
  alignTableCol(alignment: 'left' | 'center' | 'right'): boolean;
  /** Insert an empty paragraph after the caret table and move into it. */
  exitTableBlock(): boolean;
  /**
   * Insert a rows×cols table (MarkText TableChessboard parity, 1–12 clamped,
   * default 3×3). Empty leaf blocks convert in place, non-empty
   * paragraph/heading keeps text with the table below; elsewhere false.
   */
  insertTable(rows?: number, cols?: number): boolean;
  getOutline(): OutlineHeading[];
  scrollToHeading(id: string): boolean;
  /** Find/replace over serialized Markdown; returns match count. */
  findInMarkdown(query: RegExp): { count: number; firstIndex: number };
  replaceAllInMarkdown(query: RegExp, replacement: string): number;
  /** Find matches against the rendered PM text; returns PM positions for selection/scroll. */
  findMatchesInText(query: RegExp): MdTextMatch[];
  /** Search match decorations overlay. */
  setSearchMatches?(matches: MdTextMatch[], activeIndex: number): void;
  clearSearchMatches?(): void;
  /** Ghost completion overlay (PM decoration). */
  setGhost(ghost: GhostState | null): void;
  getGhost(): GhostState | null;
  clearGhost(): void;
  acceptGhost(): boolean;
  /** True while an IME composition is active (ghost hidden, accept refused). */
  isComposing(): boolean;
  /**
   * Re-run block-handle positioning against the current layout by nudging
   * the editor with a synthetic mousemove. Needed when a pooled tab becomes
   * visible after a hidden mount/resize: floating-ui measurements taken
   * while display:none are garbage and the service otherwise only
   * recomputes on real mouse/selection activity. Best-effort, never throws.
   */
  repositionBlockHandle(): void;
  /**
   * Crepe AI rewrite (Ctrl+K): streams provider tokens into the
   * plugin-streaming + plugin-diff review UI. Returns false when no AI
   * provider is configured or a session/diff is already active (caller
   * should fall back to the custom pendingRewrite path).
   */
  runAiRewrite(instruction: string, label?: string): boolean;
  /** Abort the active Crepe AI session (Esc). */
  abortAi(opts?: { keep?: boolean }): boolean;
  /** Whether an AI provider was configured for this editor. */
  hasAiProvider(): boolean;
  /** Root DOM element hosting Crepe. */
  getRoot(): HTMLElement;
  /** Whether the editor is currently applying a programmatic setMarkdown. */
  isProgrammatic(): boolean;
}

export interface CreateMdEditorOptions {
  parent: HTMLElement;
  doc: string;
  onDocChange?: (markdown: string, meta: { userEdit: boolean }) => void;
  onSelectionChange?: (sel: MdSelection | null) => void;
  /** Resolve wiki link target → open file. */
  onWikiLink?: (target: string) => void;
  /** Paste/upload image files → return Markdown image URL. */
  uploadImage?: (file: File) => Promise<string | null>;
  /** Resolve relative image src for display (wired to ImageBlock proxyDomURL). */
  resolveImageSrc?: (src: string) => string | Promise<string>;
  /** Mermaid preview renderer returning SVG HTML or null. */
  renderMermaid?: (code: string) => Promise<string | null>;
  /** KaTeX options. */
  katexOptions?: Record<string, unknown>;
  /** Enable Latex feature (default true). */
  enableLatex?: boolean;
  /** Dark theme. */
  dark?: boolean;
  /** Localized Crepe chrome labels (placeholder, slash menu, image/link
   * tooltips, code picker, toolbar names). Omitted → upstream English. */
  strings?: import('./locale-strings').CrepeLocaleStrings;
  /** Callback when user selects an AI item in the slash menu. */
  onSlashAiAction?: (action: 'prompt' | 'complete') => void;
  /** AI streaming provider for Crepe Ctrl+K (optional). */
  aiProvider?: (
    context: {
      document: string;
      selection: string;
      instruction: string;
      /** Enriched by nexus-engine: PM positions of the selection (when focused). */
      pmFrom?: number;
      pmTo?: number;
      /** Enriched by nexus-engine: 1-based line range of the selection within `document`. */
      startLine?: number;
      endLine?: number;
    },
    signal: AbortSignal,
  ) => AsyncIterable<string>;
}
