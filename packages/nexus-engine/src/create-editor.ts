/**
 * Create a Milkdown Crepe editor and return an EditorHandle.
 */

import { Crepe } from '@milkdown/crepe';
import { runAICmd, abortAICmd } from '@milkdown/crepe/feature/ai';
import { languages } from '@codemirror/language-data';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  editorViewCtx,
  parserCtx,
  prosePluginsCtx,
} from '@milkdown/kit/core';
import {
  replaceAll,
  insert,
  callCommand,
  outline,
  getMarkdown,
} from '@milkdown/kit/utils';
import { undoCommand, redoCommand } from '@milkdown/kit/plugin/history';
import {
  toggleStrongCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
} from '@milkdown/kit/preset/commonmark';
import {
  paragraphSchema,
  headingSchema,
  blockquoteSchema,
  bulletListSchema,
  orderedListSchema,
  listItemSchema,
  codeBlockSchema,
  hrSchema,
  setBlockTypeCommand,
  wrapInBlockTypeCommand,
  addBlockTypeCommand,
  toggleLinkCommand,
  updateLinkCommand,
} from '@milkdown/kit/preset/commonmark';
import {
  createTable,
  insertTableCommand,
  toggleStrikethroughCommand,
  addRowBeforeCommand,
  addRowAfterCommand,
  addColBeforeCommand,
  addColAfterCommand,
  setAlignCommand,
  exitTable,
} from '@milkdown/kit/preset/gfm';
import { imageBlockSchema } from '@milkdown/kit/component/image-block';
import { liftListItem, wrapInList } from '@milkdown/kit/prose/schema-list';
import { deleteRow, deleteColumn } from '@milkdown/kit/prose/tables';
import type { Ctx } from '@milkdown/kit/ctx';
import { TextSelection } from '@milkdown/kit/prose/state';
import { NodeSelection } from '@milkdown/kit/prose/state';
import type { ResolvedPos } from '@milkdown/kit/prose/model';
import { Fragment, Slice, type Node as PMNode, type Schema } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { getLogger, errorFields, journalInfo } from '@nexus-note/logger';
import { normalizeDocumentText } from '@nexus-note/nexus-utils';
import { createGhostPlugin } from './ghost-plugin';
import {
  createSearchMatchPlugin,
  searchMatchPluginKey,
  type SearchMatchState,
} from './search-plugin';
import { splitFrontmatter, joinFrontmatter } from './frontmatter';
import { closeUnclosedFences } from './fence-repair';
import type { CrepeLocaleStrings } from './locale-strings';
import { collectTextMatches, slugifyHeading } from './find';
import {
  remarkWikiLinkPlugin,
  wikiLinkSchema,
  createWikiClickPlugin,
} from './wiki-plugin';
import { lineRangeInMarkdown } from './line-range';
import type {
  CreateMdEditorOptions,
  EditorHandle,
  GhostState,
  MdSelection,
  OutlineHeading,
} from './types';
import {
  canTurnInto,
  cycleHeadingLevel,
  headingLevelOf,
  type BlockInfo,
  type BlockTarget,
} from './block-format';

const log = getLogger('MdEngine');

/**
 * Exact 1-based Markdown line of a collapsed caret: serialize the doc prefix
 * with the same remark serializer and count newlines. A collapsed selection
 * has no text to locate via lineRangeInMarkdown (which defaults to line 1),
 * so without this every bare Ctrl+Space built its pack at document offset 0
 * (observed in production logs as prefixChars 0 + wrong blockKind).
 * Slightly more expensive than indexOf — callers already serialize the full
 * document per selection event, and selection notifications are throttled.
 */
function caretLineInMarkdown(
  view: EditorView,
  getMdRange: (from?: number, to?: number) => string,
): { startLine: number; endLine: number } {
  try {
    const pos = Math.max(0, Math.min(view.state.selection.from, view.state.doc.content.size));
    if (pos === 0) return { startLine: 1, endLine: 1 };
    // The remark serializer terminates blocks with '\n', which is
    // indistinguishable from a real line break by string inspection alone:
    // a caret at a textblock start sits AFTER a break (line = nl + 1),
    // while a mid-block caret only passed (nl - terminator) breaks.
    const atBlockStart = view.state.doc.resolve(pos).parentOffset === 0;
    const before = getMdRange(0, pos);
    const nl = (before.match(/\n/g) || []).length;
    const line = atBlockStart ? nl + 1 : before.endsWith('\n') ? nl : nl + 1;
    const safe = Math.max(1, line);
    return { startLine: safe, endLine: safe };
  } catch {
    return { startLine: 1, endLine: 1 };
  }
}

/** Newline count of the raw frontmatter block (0 when absent). */
function fmLineCount(yaml: string): number {
  if (!yaml) return 0;
  return yaml.split('\n').length - 1;
}

// ── Block-format helpers (MarkText paragraph-front-menu parity) ──────────

interface OutmostBlock {
  from: number;
  to: number;
  index: number;
  count: number;
  node: PMNode;
}

/** Top-level PM child holding the selection (MarkText "outmost block"). */
function outmostBlockAt(view: EditorView, $pos: ResolvedPos): OutmostBlock | null {
  try {
    const index = $pos.index(0);
    const count = view.state.doc.childCount;
    if (index < 0 || index >= count) return null;
    let pos = 0;
    for (let i = 0; i < index; i++) pos += view.state.doc.child(i).nodeSize;
    const node = view.state.doc.child(index);
    return { from: pos, to: pos + node.nodeSize, index, count, node };
  } catch (e) {
    log.debug('outmostBlockAt failed', { ...errorFields(e) });
    return null;
  }
}

/**
 * Top-level child at an absolute doc position. First child with
 * start <= pos < end wins; doc-end clamps to the last child. Used for
 * coordinate probes and NodeSelections where caret-index semantics are
 * ambiguous at node boundaries.
 */
function outmostBlockAtPos(view: EditorView, pos: number): OutmostBlock | null {
  try {
    const doc = view.state.doc;
    const count = doc.childCount;
    if (count === 0) return null;
    const safe = Math.max(0, Math.min(pos, doc.content.size));
    let p = 0;
    for (let i = 0; i < count; i++) {
      const child = doc.child(i);
      const end = p + child.nodeSize;
      if ((safe >= p && safe < end) || i === count - 1) {
        return { from: p, to: end, index: i, count, node: child };
      }
      p = end;
    }
    return null;
  } catch (e) {
    log.debug('outmostBlockAtPos failed', { ...errorFields(e) });
    return null;
  }
}

function outmostBlockOf(view: EditorView): OutmostBlock | null {
  try {
    const sel = view.state.selection;
    // NodeSelection sits exactly on a node boundary where caret-index
    // semantics are ambiguous — resolve by absolute position instead.
    if (sel instanceof NodeSelection) return outmostBlockAtPos(view, sel.from);
    return outmostBlockAt(view, sel.$from);
  } catch (e) {
    log.debug('outmostBlockOf failed', { ...errorFields(e) });
    return null;
  }
}

function isTaskListNode(node: PMNode): boolean {
  let task = false;
  try {
    node.descendants((n) => {
      if (n.type.name === 'list_item' && n.attrs['checked'] != null) {
        task = true;
        return false;
      }
      return undefined;
    });
  } catch {
    /* ignore */
  }
  return task;
}

/**
 * Describe the outmost block at the caret. Nested caret contexts (table cell,
 * code fence) report their container kind with the inTable/inCode flag, so
 * menus can hide Turn-Into and show type-specific tools (MarkText parity:
 * WHOLE blocks are never converted in place).
 */
function blockInfoOf(view: EditorView): BlockInfo | null {
  try {
    return blockInfoAtPos(view, view.state.selection.$from);
  } catch (e) {
    log.debug('blockInfoOf failed', { ...errorFields(e) });
    return null;
  }
}

function blockInfoAtPos(view: EditorView, $pos: ResolvedPos): BlockInfo | null {
  try {
    for (let d = $pos.depth; d > 0; d--) {
      const ancestor = $pos.node(d);
      if (ancestor.type.name === 'table') return { kind: 'table', inTable: true };
      if (ancestor.type.name === 'code_block') {
        const lang = String(ancestor.attrs['language'] ?? '');
        return lang.toLowerCase() === 'latex'
          ? { kind: 'mathBlock', lang, inCode: true }
          : { kind: 'codeBlock', lang, inCode: true };
      }
    }
    // NodeSelection anchor sits on a boundary — resolve the outmost node by
    // absolute position so atoms (hr/table/image) still report correctly.
    const sel = view.state.selection;
    const out =
      sel instanceof NodeSelection
        ? outmostBlockAtPos(view, sel.from)
        : outmostBlockAt(view, $pos);
    if (!out) return null;
    return blockInfoFromOutmostNode(out.node);
  } catch (e) {
    log.debug('blockInfoAtPos failed', { ...errorFields(e) });
    return null;
  }
}

/** Map a top-level node to its menu identity (no selection needed). */
function blockInfoFromOutmostNode(node: PMNode): BlockInfo {
  switch (node.type.name) {
    case 'paragraph':
      return { kind: 'paragraph', empty: node.textContent.trim() === '' };
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs['level'] ?? 1)));
      return { kind: 'heading', level };
    }
    case 'bullet_list':
      return { kind: isTaskListNode(node) ? 'taskList' : 'bulletList' };
    case 'ordered_list':
      return { kind: 'orderedList' };
    case 'list_item':
      return node.attrs['checked'] != null
        ? { kind: 'taskList', checked: Boolean(node.attrs['checked']) }
        : { kind: 'bulletList' };
    case 'blockquote':
      return { kind: 'blockquote' };
    case 'code_block': {
      const lang = String(node.attrs['language'] ?? '');
      return lang.toLowerCase() === 'latex'
        ? { kind: 'mathBlock', lang }
        : { kind: 'codeBlock', lang };
    }
    case 'table':
      return { kind: 'table', inTable: true };
    case 'image':
    case 'image-block':
      return { kind: 'imageBlock' };
    case 'html':
      return { kind: 'htmlBlock' };
    case 'hr':
      return { kind: 'hr' };
    default:
      return { kind: 'unknown' };
  }
}

/**
 * Find the top-level block rendered at viewport height `y` by comparing DOM
 * rects. Unlike posAtCoords (which resolves nothing inside CodeMirror fences,
 * image widgets, or textless rows), every rendered block has a rect — so
 * tables, code/math fences, images and hrs resolve deterministically.
 */
function outmostBlockAtY(view: EditorView, y: number): OutmostBlock | null {
  try {
    const doc = view.state.doc;
    const count = doc.childCount;
    if (count === 0) return null;
    const tolerance = 8;
    let pos = 0;
    for (let i = 0; i < count; i++) {
      const child = doc.child(i);
      const end = pos + child.nodeSize;
      let el: unknown = null;
      try {
        el = view.nodeDOM(pos);
      } catch {
        el = null;
      }
      if (el instanceof HTMLElement) {
        const rect = el.getBoundingClientRect();
        if (rect.height > 0 && y >= rect.top - tolerance && y <= rect.bottom + tolerance) {
          return { from: pos, to: end, index: i, count, node: child };
        }
      }
      pos = end;
    }
    return null;
  } catch (e) {
    log.debug('outmostBlockAtY failed', { ...errorFields(e) });
    return null;
  }
}

/** Move the selection into an outmost block (text caret or node selection). */
function selectOutmostBlock(view: EditorView, out: OutmostBlock): boolean {
  try {
    // NOTE: deliberately no scrollIntoView/focus here. This runs while a
    // menu is about to open, and any programmatic scroll fires a scroll
    // event that the menu's own capture-phase closer would treat as a
    // dismiss — the menu would open and instantly die for any block that
    // isn't fully in view. The target block is on screen by definition
    // (the user clicked its handle), so no scrolling is needed.
    const tr = view.state.tr;
    const atomic =
      out.node.isAtom ||
      out.node.type.name === 'hr' ||
      out.node.type.name === 'image' ||
      out.node.type.name === 'image-block';
    if (!atomic) {
      try {
        const innerPos = Math.min(out.from + 1, view.state.doc.content.size);
        const $inner = view.state.doc.resolve(innerPos);
        if ($inner.parent.isTextblock) {
          view.dispatch(tr.setSelection(TextSelection.create(view.state.doc, innerPos)));
          return true;
        }
      } catch {
        /* fall through to node selection */
      }
    }
    view.dispatch(tr.setSelection(NodeSelection.create(view.state.doc, out.from)));
    return true;
  } catch {
    return false;
  }
}

/** Caret into `pos` (clamped) with scroll + focus. */
function placeCaret(view: EditorView, pos: number): void {
  const safe = Math.max(0, Math.min(pos, view.state.doc.content.size));
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, safe)).scrollIntoView(),
  );
  view.focus();
}

/** Caret to the nearest valid text position at/after `pos` (tables/images). */
function placeCaretNear(view: EditorView, pos: number): void {
  const doc = view.state.doc;
  const safe = Math.max(0, Math.min(pos, doc.content.size));
  const sel =
    TextSelection.findFrom(doc.resolve(safe), 1, true) ?? TextSelection.create(doc, safe);
  view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
  view.focus();
}

/** Insert `node` right after the outmost block and move the caret into it. */
function insertNodeAfterOutmost(view: EditorView, node: PMNode): boolean {
  try {
    const out = outmostBlockOf(view);
    if (!out) return false;
    const tr = view.state.tr.insert(out.to, node);
    const probe = Math.min(out.to + 1, tr.doc.content.size);
    const sel =
      TextSelection.findFrom(tr.doc.resolve(probe), 1, true) ??
      TextSelection.create(tr.doc, probe);
    tr.setSelection(sel).scrollIntoView();
    view.dispatch(tr);
    view.focus();
    return true;
  } catch {
    return false;
  }
}

/** Replace the outmost block with an empty paragraph (hr / fence delete). */
function replaceOutmostWithParagraph(view: EditorView): boolean {
  try {
    const out = outmostBlockOf(view);
    const p = view.state.schema.nodes['paragraph']?.createAndFill();
    if (!out || !p) return false;
    view.dispatch(view.state.tr.replaceWith(out.from, out.to, p));
    placeCaret(view, out.from + 1);
    return true;
  } catch {
    return false;
  }
}

/** Lift list items level by level until the caret leaves all lists. */
function liftListsFully(view: EditorView): boolean {
  try {
    const itemType = view.state.schema.nodes['list_item'];
    if (!itemType) return false;
    let lifted = false;
    for (let i = 0; i < 32; i++) {
      let ok = false;
      try {
        const cmd = liftListItem(itemType);
        ok = cmd(view.state, (tr) => view.dispatch(tr)) === true;
      } catch {
        break;
      }
      if (!ok) break;
      lifted = true;
    }
    return lifted;
  } catch {
    return false;
  }
}

/**
 * MarkText `resetToParagraph` parity: lists/quote unwrap preserving children,
 * heading/code/math/html leaves become paragraphs, tables/images stay untouched.
 */
/** Run a Milkdown command inside an action callback; false on any failure. */
function runEditorCommand(ctx: Ctx, ...args: Parameters<typeof callCommand>): boolean {
  try {
    return callCommand(...args)(ctx) === true;
  } catch {
    return false;
  }
}

/**
 * True when the selection spans more than one top-level block (MarkText
 * cross-block paragraph path: the whole span wraps into one list).
 */
function selectionSpansBlocks(view: EditorView): boolean {
  try {
    const { from, to } = view.state.selection;
    if (from === to) return false;
    const first = outmostBlockAtPos(view, from);
    const last = outmostBlockAtPos(view, to);
    return !!first && !!last && first.index !== last.index;
  } catch {
    return false;
  }
}

/**
 * Wrap the selected range into one list of `kind` (MarkText
 * `_handleCrossBlockParagraph` parity). Single-block selections keep the
 * legacy wrap path; task items start unchecked like fresh task lists.
 */
function wrapRangeInList(view: EditorView, kind: 'bullet' | 'ordered' | 'task'): boolean {
  try {
    const listType = view.state.schema.nodes[kind === 'ordered' ? 'ordered_list' : 'bullet_list'];
    if (!listType) return false;
    if (!wrapInList(listType)(view.state, (tr) => view.dispatch(tr))) return false;
    if (kind !== 'task') return true;
    // Check every item the wrap just created (fresh task items are unchecked).
    const { $from } = view.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const ancestor = $from.node(d);
      if (ancestor.type.name === 'bullet_list' || ancestor.type.name === 'ordered_list') {
        const from = $from.before(d);
        const to = $from.after(d);
        const targets: number[] = [];
        view.state.doc.nodesBetween(from, to, (node, pos) => {
          if (node.type.name === 'list_item') targets.push(pos);
          return undefined;
        });
        if (targets.length === 0) return true;
        let tr = view.state.tr;
        for (const pos of targets) {
          const node = tr.doc.nodeAt(pos);
          if (node) tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: false });
        }
        view.dispatch(tr);
        view.focus();
        return true;
      }
    }
    return true;
  } catch {
    return false;
  }
}

type WholeBlockTarget = 'divider' | 'table' | 'code' | 'math' | 'image' | 'mermaid';

/** Build the node for a whole-block target (table 3×3, LaTeX math, mermaid…). */
function buildWholeBlockNode(ctx: Ctx, target: WholeBlockTarget): PMNode | null {
  try {
    switch (target) {
      case 'divider':
        return hrSchema.type(ctx).create();
      case 'table':
        return createTable(ctx, 3, 3);
      case 'code': {
        const t = codeBlockSchema.type(ctx);
        return t.createAndFill() ?? t.create();
      }
      case 'math':
        return codeBlockSchema.type(ctx).create({ language: 'LaTeX' });
      case 'mermaid':
        return codeBlockSchema.type(ctx).create({ language: 'mermaid' });
      case 'image': {
        const t = imageBlockSchema.type(ctx);
        return t.createAndFill() ?? t.create();
      }
      default:
        return null;
    }
  } catch (e) {
    log.debug('createWholeBlockNode failed', { ...errorFields(e) });
    return null;
  }
}

/**
 * Menu-bar path (MarkText `_convertOrInsertBelow`): the caret block keeps its
 * text and the new whole block is inserted right below it.
 */
function insertWholeBlockBelow(ctx: Ctx, view: EditorView, target: WholeBlockTarget): boolean {
  try {
    const node = buildWholeBlockNode(ctx, target);
    const out = outmostBlockOf(view);
    if (!node || !out) return false;
    if (target === 'divider') {
      // finishInsertedBlock parity: hr is not editable — trailing paragraph.
      const p = view.state.schema.nodes['paragraph']?.createAndFill();
      if (!p) return false;
      let tr = view.state.tr.insert(out.to, node);
      tr = tr.insert(out.to + node.nodeSize, p);
      view.dispatch(tr);
      placeCaretNear(view, out.to + node.nodeSize + 1);
      return true;
    }
    return insertNodeAfterOutmost(view, node);
  } catch {
    return false;
  }
}

/** Front-menu path: an empty leaf block converts into the target in place. */
function replaceEmptyLeafWithWholeBlock(
  ctx: Ctx,
  view: EditorView,
  target: WholeBlockTarget,
): boolean {
  try {
    const node = buildWholeBlockNode(ctx, target);
    const out = outmostBlockOf(view);
    if (!node || !out) return false;
    if (target === 'code') {
      // Upstream slash-menu path (keeps the caret inside the fence).
      return runEditorCommand(ctx, setBlockTypeCommand.key, {
        nodeType: codeBlockSchema.type(ctx),
      });
    }
    if (target === 'divider') {
      const p = view.state.schema.nodes['paragraph']?.createAndFill();
      if (!p) return false;
      let tr = view.state.tr.replaceWith(out.from, out.to, node);
      tr = tr.insert(out.from + node.nodeSize, p);
      view.dispatch(tr);
      placeCaretNear(view, out.from + node.nodeSize + 1);
      return true;
    }
    view.dispatch(view.state.tr.replaceWith(out.from, out.to, node));
    placeCaretNear(view, out.from + 1);
    return true;
  } catch {
    return false;
  }
}

function unwrapViewToParagraph(ctx: Ctx, view: EditorView): boolean {
  const info = blockInfoOf(view);
  if (!info) return false;
  switch (info.kind) {
    case 'paragraph':
      return true;
    case 'heading':
    case 'codeBlock':
    case 'mathBlock':
    case 'htmlBlock':
      return runEditorCommand(ctx, setBlockTypeCommand.key, {
        nodeType: paragraphSchema.type(ctx),
      });
    case 'hr':
      return replaceOutmostWithParagraph(view);
    case 'blockquote': {
      try {
        const { $from } = view.state.selection;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === 'blockquote') {
            const from = $from.before(d);
            const to = $from.after(d);
            const content = $from.node(d).content;
            view.dispatch(view.state.tr.replaceWith(from, to, content));
            placeCaret(view, from + 1);
            return true;
          }
        }
      } catch {
        return false;
      }
      return replaceOutmostWithParagraph(view);
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return liftListsFully(view);
    default:
      return false;
  }
}

/**
 * Promote Milkdown soft line breaks to real breaks.
 *
 * remark parses a single `\n` as a `hardbreak` node with `isInline: true`,
 * which Crepe renders as a literal SPACE (and serializes back to `\n`) —
 * so accepted ghost text with single-newline lyrics collapses into flowing
 * text even though the ghost preview (pre-wrap) showed real line breaks.
 * Rewriting those atoms to block-level breaks (`<br>`, serialized `\\\n`)
 * makes accepted output match the preview. Runs over both accept paths.
 */
function solidifySoftBreaks(
  fragment: Fragment,
  schema: Schema,
): { fragment: Fragment; upgraded: number } {
  const hardbreakType = schema.nodes['hardbreak'];
  const none = { fragment, upgraded: 0 };
  if (!hardbreakType) return none;
  let upgraded = 0;
  let changed = false;
  const children: PMNode[] = [];
  fragment.forEach((node) => {
    if (node.type.name === 'hardbreak' && node.attrs?.['isInline']) {
      changed = true;
      upgraded += 1;
      children.push(hardbreakType.create({ isInline: false }));
    } else if (node.content.size > 0) {
      const inner = solidifySoftBreaks(node.content, schema);
      if (inner.fragment !== node.content) {
        changed = true;
        upgraded += inner.upgraded;
        children.push(node.copy(inner.fragment));
      } else {
        children.push(node);
      }
    } else {
      children.push(node);
    }
  });
  return changed ? { fragment: Fragment.from(children), upgraded } : none;
}

/**
 * Drop a trailing unclosed fence opener (e.g. ghost text ending with a lone
 * ```text line). Accepting it verbatim creates an empty gray code block at
 * the end of the insertion — pure artifact, never intended content. Only
 * strips when the LAST non-empty line is a fence marker and markers are
 * unbalanced; balanced fences (including a lone closer) pass through.
 */
function stripDanglingFenceOpener(text: string): string {
  const lines = text.split('\n');
  let last = lines.length - 1;
  while (last >= 0) {
    const cur = lines[last];
    if (cur === undefined) break;
    if (cur.trim()) break;
    last -= 1;
  }
  if (last < 0) return text;
  const tail = lines[last] ?? '';
  if (!/^(`{3,}|~{3,})\s*\w*\s*$/.test(tail.trim())) return text;
  let markers = 0;
  for (const line of lines) {
    if (/^(`{3,}|~{3,}).*$/.test(line.trim())) markers += 1;
  }
  if (markers % 2 === 0) return text;
  lines.splice(last, 1);
  return lines.join('\n');
}

function selectionFromView(
  view: EditorView,
  getMdRange: (from?: number, to?: number) => string,
  fullMarkdown: string,
  fmLines = 0,
): MdSelection {
  const { from, to } = view.state.selection;
  const text = from === to ? '' : view.state.doc.textBetween(from, to, '\n');
  const markdown = from === to ? '' : getMdRange(from, to);
  // Caret lines are body-space (the PM doc excludes frontmatter) while the
  // serialized fullMarkdown includes it — shift so both spaces agree.
  const caret = caretLineInMarkdown(view, getMdRange);
  const lines =
    from === to
      ? { startLine: caret.startLine + fmLines, endLine: caret.endLine + fmLines }
      : lineRangeInMarkdown(fullMarkdown, markdown || text);
  return {
    pmFrom: from,
    pmTo: to,
    text,
    markdown: markdown || text,
    startLine: lines.startLine,
    endLine: lines.endLine,
  };
}

export interface FeatureConfigInputs {
  renderMermaid?: (code: string) => Promise<string | null>;
  uploadImage?: (file: File) => Promise<string | null>;
  resolveImageSrc?: (src: string) => string | Promise<string>;
  katexOptions?: Record<string, unknown>;
  enableLatex?: boolean;
  /** Localized Crepe chrome labels (host i18n). Omitted → upstream English. */
  strings?: CrepeLocaleStrings;
  aiProvider?: CreateMdEditorOptions['aiProvider'];
  /** Serialized document body (frontmatter excluded — nexus-engine owns the YAML). */
  getBodyMarkdown: () => string;
  /** Current selection serialized as a Markdown fragment, or null when unavailable. */
  getSelectionFragment: () => {
    markdown: string;
    text: string;
    pmFrom: number;
    pmTo: number;
  } | null;
}

/**
 * Build Crepe feature configs. Exported for unit testing (mermaid preview
 * hook, AI context enrichment, upload / katex wiring).
 */
export function buildFeatureConfigs(inputs: FeatureConfigInputs): Record<string, unknown> {
  const featureConfigs: Record<string, unknown> = {};

  featureConfigs[Crepe.Feature.CodeMirror] = {
    // Language list + block theme, matching the official Crepe library
    // default (`defaultConfig` in crepe/src/default-config: always oneDark).
    // Without `languages` the picker is empty and there is no highlighting.
    // NOTE: intentionally NOT switched by light/dark — upstream ships
    // oneDark unconditionally; the block surface still follows the Crepe
    // palette via code-mirror.css, so no remount is needed on scheme flip.
    // NOTE: no `previewOnlyByDefault` override either — upstream default is
    // `previewOnlyByDefault ?? readonly` (editable in our editor), so every
    // block with a preview (mermaid included) is editable with an Edit/Hide
    // toggle, exactly like the official demo. Forcing mermaid preview-only
    // would remove the source editing entry point upstream provides.
    languages,
    theme: oneDark,
    renderPreview: (language: string, content: string) => {
      if (
        language?.toLowerCase() !== 'mermaid' ||
        !content.trim() ||
        !inputs.renderMermaid
      ) {
        return null;
      }
      const host = document.createElement('div');
      host.className = 'md-mermaid-preview';
      host.textContent = 'Rendering…';
      void inputs.renderMermaid(content).then((svg) => {
        if (svg) host.innerHTML = svg;
        else host.textContent = 'Mermaid render failed';
      });
      return host;
    },
  };

  const strings = inputs.strings;
  if (strings) {
    const cm = featureConfigs[Crepe.Feature.CodeMirror] as Record<string, unknown>;
    cm['searchPlaceholder'] = strings.codeMirror.searchPlaceholder;
    cm['noResultText'] = strings.codeMirror.noResultText;
    cm['copyText'] = strings.codeMirror.copyText;
    cm['previewLabel'] = strings.codeMirror.previewLabel;
    cm['previewToggleText'] = (previewOnlyMode: boolean) =>
      previewOnlyMode
        ? strings.codeMirror.previewToggleEdit
        : strings.codeMirror.previewToggleHide;

    // Labels-only overrides: every Crepe feature below falls back per-field
    // (`??` defaults), so icons and behavior stay upstream.
    featureConfigs[Crepe.Feature.Placeholder] = { text: strings.placeholderText };
    featureConfigs[Crepe.Feature.BlockEdit] = {
      textGroup: {
        label: strings.textGroup.label,
        text: { label: strings.textGroup.text },
        h1: { label: strings.textGroup.h1 },
        h2: { label: strings.textGroup.h2 },
        h3: { label: strings.textGroup.h3 },
        h4: { label: strings.textGroup.h4 },
        h5: { label: strings.textGroup.h5 },
        h6: { label: strings.textGroup.h6 },
        quote: { label: strings.textGroup.quote },
        divider: { label: strings.textGroup.divider },
      },
      listGroup: {
        label: strings.listGroup.label,
        bulletList: { label: strings.listGroup.bulletList },
        orderedList: { label: strings.listGroup.orderedList },
        taskList: { label: strings.listGroup.taskList },
      },
      advancedGroup: {
        label: strings.advancedGroup.label,
        image: { label: strings.advancedGroup.image },
        codeBlock: { label: strings.advancedGroup.codeBlock },
        table: { label: strings.advancedGroup.table },
        math: { label: strings.advancedGroup.math },
      },
    };
    // ImageBlock labels merge with the uploader wiring below (that block
    // replaces this key, so labels are spread there — see below).
    featureConfigs[Crepe.Feature.LinkTooltip] = {
      inputPlaceholder: strings.linkPlaceholder,
    };
    featureConfigs[Crepe.Feature.Toolbar] = {
      boldLabel: strings.toolbar.bold,
      italicLabel: strings.toolbar.italic,
      strikethroughLabel: strings.toolbar.strikethrough,
      codeLabel: strings.toolbar.code,
      linkLabel: strings.toolbar.link,
      latexLabel: strings.toolbar.latex,
      aiLabel: strings.toolbar.ai,
    };
  }

  if (inputs.katexOptions && inputs.enableLatex !== false) {
    featureConfigs[Crepe.Feature.Latex] = {
      katexOptions: inputs.katexOptions,
    };
  }

  if (inputs.uploadImage || inputs.resolveImageSrc || inputs.strings) {
    const locale = inputs.strings;
    featureConfigs[Crepe.Feature.ImageBlock] = {
      ...(inputs.uploadImage
        ? {
            onUpload: async (file: File) => {
              const url = await inputs.uploadImage!(file);
              return url ?? URL.createObjectURL(file);
            },
          }
        : {}),
      // Relative image sources (e.g. `./assets/pic.png`) resolve against
      // the workspace root via the host's convertFileSrc. Wired to both
      // the block and inline image components (Crepe fans out proxyDomURL
      // to inlineImageConfig + imageBlockConfig — see reference
      // crepe/src/feature/image-block/index.ts).
      ...(inputs.resolveImageSrc ? { proxyDomURL: inputs.resolveImageSrc } : {}),
      // Labels-only: per-field `??` defaults keep icons/behavior upstream.
      ...(locale
        ? {
            inlineUploadButton: locale.imageBlock.uploadInlineButton,
            inlineUploadPlaceholderText: locale.imageBlock.uploadPlaceholder,
            blockUploadButton: locale.imageBlock.uploadButton,
            blockUploadPlaceholderText: locale.imageBlock.uploadPlaceholder,
            blockCaptionPlaceholderText: locale.imageBlock.captionPlaceholder,
            blockConfirmButton: locale.imageBlock.confirmButton,
          }
        : {}),
    };
  }

  if (inputs.aiProvider) {
    featureConfigs[Crepe.Feature.AI] = {
      provider: inputs.aiProvider,
      // Enrich Crepe's default prompt context with precise selection info so
      // providers never have to guess positions via `document.indexOf(sel)`.
      buildContext: (_ctx: unknown, instruction: string) => {
        const docText = inputs.getBodyMarkdown();
        const sel = inputs.getSelectionFragment();
        const selection = sel ? sel.markdown || sel.text : '';
        const lines = lineRangeInMarkdown(docText, selection);
        return {
          document: docText,
          selection,
          instruction,
          pmFrom: sel?.pmFrom ?? 0,
          pmTo: sel?.pmTo ?? 0,
          startLine: selection ? lines.startLine : 1,
          endLine: selection ? lines.endLine : 1,
        };
      },
    };
  }

  // Disable experimental prosemirror-virtual-cursor which mounts a widget <div>
  // at position 0 when selection is collapsed. That widget breaks `:first-child`
  // CSS selectors and causes top padding / heading margin shifts when selecting text.
  featureConfigs[Crepe.Feature.Cursor] = {
    virtual: false,
  };

  return featureConfigs;
}

function setupSlashAiMenu(
  parent: HTMLElement,
  withView: <T>(fn: (view: EditorView) => T) => T | undefined,
  strings?: CrepeLocaleStrings,
  onSlashAiAction?: (action: 'prompt' | 'complete') => void,
): () => void {
  if (typeof document === 'undefined') return () => {};

  let observer: MutationObserver | null = null;

  const attachHeader = (menuEl: HTMLElement) => {
    if (menuEl.querySelector('.nexus-slash-ai-header')) return;

    const header = document.createElement('div');
    header.className = 'nexus-slash-ai-header';

    const promptLabel = strings?.slashAi?.prompt || 'AI Writing & Editing';
    const promptShortcut = strings?.slashAi?.promptShortcut || 'Ctrl+K';
    const completeLabel = strings?.slashAi?.complete || 'Smart Completion';
    const completeShortcut = strings?.slashAi?.completeShortcut || 'Ctrl+Space';

    header.innerHTML = `
      <button type="button" class="nexus-slash-ai-item" data-action="prompt">
        <span class="nexus-slash-ai-icon">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>
            <path d="M5 3v4"/>
            <path d="M19 17v4"/>
            <path d="M3 5h4"/>
            <path d="M17 19h4"/>
          </svg>
        </span>
        <span class="nexus-slash-ai-label">${promptLabel}</span>
        <span class="nexus-slash-ai-badge">${promptShortcut}</span>
      </button>
      <button type="button" class="nexus-slash-ai-item" data-action="complete">
        <span class="nexus-slash-ai-icon">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
            <path d="m15 5 4 4"/>
          </svg>
        </span>
        <span class="nexus-slash-ai-label">${completeLabel}</span>
        <span class="nexus-slash-ai-badge">${completeShortcut}</span>
      </button>
    `;

    header.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    header.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.nexus-slash-ai-item');
      if (!btn) return;
      const action = btn.getAttribute('data-action') as 'prompt' | 'complete' | null;
      if (!action) return;

      withView((view) => {
        try {
          const sel = view.state.selection;
          const from = sel.from;
          const $from = sel.$from;
          const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
          const slashIdx = textBefore.lastIndexOf('/');
          if (slashIdx >= 0) {
            const startPos = $from.start() + slashIdx;
            const tr = view.state.tr.delete(startPos, from);
            view.dispatch(tr);
          }
        } catch (err) {
          log.debug('clear slash text error', { ...errorFields(err) });
        }
        view.focus();
      });

      menuEl.setAttribute('data-show', 'false');
      menuEl.style.removeProperty('display');

      onSlashAiAction?.(action);
    });

    menuEl.insertBefore(header, menuEl.firstChild);
  };

  const scan = () => {
    const el =
      parent.querySelector<HTMLElement>('.milkdown-slash-menu') ||
      document.body.querySelector<HTMLElement>(':scope > .milkdown-slash-menu');
    if (el) attachHeader(el);
  };

  scan();
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(scan);
    observer.observe(parent, { childList: true, subtree: true });
  }

  return () => {
    observer?.disconnect();
    observer = null;
  };
}

export async function createMdEditor(
  options: CreateMdEditorOptions,
): Promise<EditorHandle> {
  // Frontmatter is split off before mount and re-attached verbatim on every
  // readback — Milkdown has no frontmatter node and would mangle the YAML.
  // A dangling fenced block would additionally swallow the rest of the
  // document into one code node (page renders a single viewport), so the
  // fence is auto-closed append-only before parsing.
  const initial = splitFrontmatter(options.doc);
  let fmYaml = initial.yaml;
  const repairedInitial = closeUnclosedFences(initial.body);
  if (repairedInitial !== initial.body) {
    log.debug('auto-closed a dangling fenced block at mount');
  }
  const doc = normalizeDocumentText(repairedInitial);
  let programmatic = false;
  let ghost: GhostState | null = null;
  let searchMatches: SearchMatchState | null = null;
  let destroyed = false;
  // Last markdown string the host has been notified about (initial mount
  // counts as notified). Used to distinguish "editor already in sync AND
  // host already in sync" (true no-op) from "editor in sync but host is
  // stale after a suppressed programmatic write" (must still notify).
  let lastNotified = joinFrontmatter(initial.yaml, doc);
  // Bodies written via setMarkdown that must not echo back through the
  // debounced (200ms) markdownUpdated listener. Both paths add here: the
  // programmatic flush path to silence any delayed event, the manual-notify
  // path to silence the debounced duplicate of the synchronous notification.
  const suppressedBodies = new Set<string>();

  const featureConfigs = buildFeatureConfigs({
    renderMermaid: options.renderMermaid,
    uploadImage: options.uploadImage,
    resolveImageSrc: options.resolveImageSrc,
    katexOptions: options.katexOptions,
    enableLatex: options.enableLatex,
    strings: options.strings,
    aiProvider: options.aiProvider,
    getBodyMarkdown: () => crepe.getMarkdown(),
    getSelectionFragment: () =>
      withView((view) => {
        const sel = selectionFromView(
          view,
          readMd,
          joinFrontmatter(fmYaml, crepe.getMarkdown()),
          fmLineCount(fmYaml),
        );
        return {
          markdown: sel.markdown,
          text: sel.text,
          pmFrom: sel.pmFrom,
          pmTo: sel.pmTo,
        };
      }) ?? null,
  });

  const crepe = new Crepe({
    root: options.parent,
    defaultValue: doc,
    features: {
      [Crepe.Feature.TopBar]: false,
      [Crepe.Feature.AI]: Boolean(options.aiProvider),
      [Crepe.Feature.Toolbar]: true,
      [Crepe.Feature.BlockEdit]: true,
      [Crepe.Feature.Table]: true,
      [Crepe.Feature.Latex]: options.enableLatex !== false,
      [Crepe.Feature.CodeMirror]: true,
      [Crepe.Feature.ImageBlock]: true,
      [Crepe.Feature.ListItem]: true,
      [Crepe.Feature.LinkTooltip]: true,
      [Crepe.Feature.Placeholder]: true,
      [Crepe.Feature.Cursor]: true,
    },
    featureConfigs: featureConfigs as never,
  });

  crepe.editor
    .config((ctx) => {
      ctx.update(prosePluginsCtx, (prev) => [
        ...prev,
        createGhostPlugin(() => ghost, () => composing),
        createSearchMatchPlugin(() => searchMatches),
      ]);
    })
    .use(remarkWikiLinkPlugin)
    .use(wikiLinkSchema)
    .use(createWikiClickPlugin(options.onWikiLink));

  // IME composition flag (CJK input) — listeners are attached after
  // refreshGhost is defined (see below); the ghost plugin reads it live.
  let composing = false;

  // Selection-notification throttle state. Declared BEFORE the listener
  // registration below: Crepe fires selectionUpdated synchronously during
  // create(), so `let` declarations placed after `crepe.on(...)` would be
  // in TDZ when the first event arrives.
  let selTimer: ReturnType<typeof setTimeout> | null = null;
  let selPending = false;

  const readMd = (from?: number, to?: number) => {
    if (from != null && to != null) {
      return crepe.editor.action(getMarkdown({ from, to }));
    }
    return crepe.getMarkdown();
  };

  crepe.on((api) => {
    api.markdownUpdated((_ctx, markdown, prev) => {
      if (destroyed || programmatic) return;
      // Swallow the debounced echo of a setMarkdown write (see
      // suppressedBodies). One-shot: only the next matching event is skipped
      // so a genuine user re-type of identical content still notifies.
      if (suppressedBodies.has(markdown)) {
        suppressedBodies.delete(markdown);
        return;
      }
      if (markdown === prev) return;
      const full = joinFrontmatter(fmYaml, markdown);
      lastNotified = full;
      options.onDocChange?.(full, { userEdit: true });
    });
    api.selectionUpdated(() => {
      if (destroyed || !options.onSelectionChange) return;
      if (selTimer) {
        selPending = true;
        return;
      }
      emitSelection();
      selTimer = setTimeout(() => {
        selTimer = null;
        if (!selPending) return;
        selPending = false;
        emitSelection();
      }, 120);
    });
  });

  await crepe.create();

  options.parent.classList.add('md-crepe-host');
  if (options.dark) options.parent.classList.add('md-crepe-dark');

  const withView = <T>(fn: (view: EditorView) => T): T | undefined => {
    try {
      return fn(crepe.editor.ctx.get(editorViewCtx));
    } catch (e) {
      log.debug('editor view unavailable', { ...errorFields(e) });
      return undefined;
    }
  };

  const destroySlashAiMenu = setupSlashAiMenu(
    options.parent,
    withView,
    options.strings,
    options.onSlashAiAction,
  );

  const refreshGhost = () => {
    withView((view) => {
      view.dispatch(view.state.tr.setMeta('nexus-ghost', Date.now()));
    });
  };

  const refreshSearchMatches = () => {
    withView((view) => {
      view.dispatch(view.state.tr.setMeta(searchMatchPluginKey, Date.now()));
    });
  };

  // IME composition tracking (CJK input): ghost decorations stay hidden
  // while composing (see ghost-plugin) and acceptGhost refuses, so Tab
  // mid-composition never corrupts the candidate session. Capture-phase on
  // the host so events targeted at the inner ProseMirror/CodeMirror DOMs
  // are seen; removed on destroy.
  const onCompositionStart = () => {
    composing = true;
  };
  const onCompositionEnd = () => {
    if (!composing) return;
    composing = false;
    refreshGhost();
  };
  options.parent.addEventListener('compositionstart', onCompositionStart, true);
  options.parent.addEventListener('compositionend', onCompositionEnd, true);

  // Selection emission (leading + trailing edge, 120ms — see throttle
  // state declared above). Each emission fully serializes the document.
  // Function declaration (hoisted): the listener below can fire
  // synchronously during create(), before later `const`s initialize.
  function emitSelection(): void {
    if (destroyed || !options.onSelectionChange) return;
    try {
      const view = crepe.editor.ctx.get(editorViewCtx);
      options.onSelectionChange(
        selectionFromView(
          view,
          readMd,
          joinFrontmatter(fmYaml, crepe.getMarkdown()),
          fmLineCount(fmYaml),
        ),
      );
    } catch (e) {
      log.debug('selectionUpdated failed', { ...errorFields(e) });
    }
  }

  const handle: EditorHandle = {
    getMarkdown: () => joinFrontmatter(fmYaml, crepe.getMarkdown()),

    setMarkdown(markdown, opts) {
      const { yaml, body } = splitFrontmatter(markdown);
      const normalizedBody = normalizeDocumentText(closeUnclosedFences(body));
      const nextFull = joinFrontmatter(yaml, normalizedBody);
      const currentFull = joinFrontmatter(fmYaml, crepe.getMarkdown());
      // True no-op only when the editor AND the host are both in sync.
      // A programmatic write updates the editor but suppresses the host
      // notification, so a later non-programmatic set of the same content
      // must still notify once to bring the host up to date.
      if (nextFull === currentFull && lastNotified === nextFull) return;
      programmatic = true;
      try {
        fmYaml = yaml;
        // Register before the action so the debounced (200ms) listener echo
        // is swallowed for both the silent programmatic flush path and the
        // manually-notified non-programmatic dispatch path.
        suppressedBodies.add(normalizedBody);
        if (suppressedBodies.size > 8) {
          const first = suppressedBodies.values().next().value as string | undefined;
          if (first !== undefined) suppressedBodies.delete(first);
        }
        crepe.editor.action(replaceAll(normalizedBody, Boolean(opts?.programmatic)));
        // NOTE on flush semantics: `replaceAll(md, flush=true)` re-creates
        // the whole editor state (undo history + selection are reset).
        // External sync (file reload / conflict recovery / late content)
        // deliberately takes that path — the on-disk truth changed under
        // us, so the old undo stack no longer applies. In-editor paths
        // (typing, AI replaceRange, non-programmatic setMarkdown) use
        // flush=false and keep undo.
        if (!opts?.programmatic) {
          const full = joinFrontmatter(fmYaml, normalizedBody);
          lastNotified = full;
          options.onDocChange?.(full, {
            userEdit: false,
          });
        }
      } finally {
        // Reset synchronously: the dispatch itself is synchronous. Deferring
        // via microtask would swallow a user edit (e.g. insertMarkdown)
        // issued right after setMarkdown. The debounced listener echo is
        // handled separately via suppressedBodies.
        programmatic = false;
      }
    },

    replaceRange(pmFrom, pmTo, markdown) {
      withView((view) => {
        try {
          const from = Math.max(0, Math.min(pmFrom, view.state.doc.content.size));
          const to = Math.max(from, Math.min(pmTo, view.state.doc.content.size));
          const $from = view.state.doc.resolve(from);
          const $to = view.state.doc.resolve(to);
          const sameBlock = $from.sameParent($to) && $from.parent.isTextblock;

          crepe.editor.action((ctx) => {
            const parse = ctx.get(parserCtx);
            let parsed: ReturnType<typeof parse> | null = null;
            try {
              parsed = parse(markdown);
            } catch {
              parsed = null;
            }
            if (
              sameBlock &&
              parsed &&
              parsed.childCount === 1 &&
              parsed.firstChild?.isTextblock
            ) {
              const inlineSlice = new Slice(parsed.firstChild.content, 0, 0);
              view.dispatch(view.state.tr.replace(from, to, inlineSlice));
              return;
            }
            if (!parsed) {
              view.dispatch(view.state.tr.insertText(markdown, from, to));
              return;
            }
            view.dispatch(
              view.state.tr.replace(from, to, new Slice(parsed.content, 0, 0)),
            );
          });
        } catch {
          withView((v) => {
            v.dispatch(v.state.tr.insertText(markdown, pmFrom, pmTo));
          });
        }
      });
    },

    undo() {
      try {
        crepe.editor.action(callCommand(undoCommand.key));
        return true;
      } catch {
        return false;
      }
    },

    redo() {
      try {
        crepe.editor.action(callCommand(redoCommand.key));
        return true;
      } catch {
        return false;
      }
    },

    focus() {
      withView((v) => v.focus());
    },

    blur() {
      withView((v) => (v.dom as HTMLElement).blur());
    },

    destroy() {
      destroyed = true;
      ghost = null;
      composing = false;
      if (selTimer) {
        clearTimeout(selTimer);
        selTimer = null;
      }
      selPending = false;
      options.parent.removeEventListener('compositionstart', onCompositionStart, true);
      options.parent.removeEventListener('compositionend', onCompositionEnd, true);
      try {
        void crepe.destroy();
      } catch (e) {
        log.debug('crepe.destroy failed', { ...errorFields(e) });
      }
      destroySlashAiMenu?.();
      options.parent.classList.remove('md-crepe-host', 'md-crepe-dark');
      options.parent.replaceChildren();
    },

    getSelection() {
      return (
        withView((view) =>
          selectionFromView(
            view,
            readMd,
            joinFrontmatter(fmYaml, crepe.getMarkdown()),
            fmLineCount(fmYaml),
          ),
        ) ?? null
      );
    },

    getPmSelection() {
      return (
        withView((view) => ({
          from: view.state.selection.from,
          to: view.state.selection.to,
        })) ?? null
      );
    },

    setSelection(pmFrom, pmTo, opts) {
      withView((view) => {
        const from = Math.max(0, Math.min(pmFrom, view.state.doc.content.size));
        const to = Math.max(from, Math.min(pmTo, view.state.doc.content.size));
        const tr = view.state.tr.setSelection(
          TextSelection.create(view.state.doc, from, to),
        );
        tr.scrollIntoView();
        view.dispatch(tr);
        // Tab-switch state restore must not steal focus (e.g. from the
        // sidebar search); explicit user reveals keep the default focus.
        if (opts?.focus !== false) view.focus();
      });
    },

    selectAll() {
      withView((view) => {
        const sel = TextSelection.create(
          view.state.doc,
          0,
          view.state.doc.content.size,
        );
        view.dispatch(view.state.tr.setSelection(sel));
        view.focus();
      });
    },

    insertMarkdown(markdown, inline = false) {
      crepe.editor.action(insert(markdown, inline));
    },

    toggleStrong() {
      try {
        crepe.editor.action(callCommand(toggleStrongCommand.key));
        return true;
      } catch {
        return false;
      }
    },

    toggleEmphasis() {
      try {
        crepe.editor.action(callCommand(toggleEmphasisCommand.key));
        return true;
      } catch {
        return false;
      }
    },

    toggleInlineCode() {
      try {
        crepe.editor.action(callCommand(toggleInlineCodeCommand.key));
        return true;
      } catch {
        return false;
      }
    },

    toggleStrikethrough() {
      try {
        return crepe.editor.action(callCommand(toggleStrikethroughCommand.key)) === true;
      } catch {
        return false;
      }
    },

    clearInlineFormat() {
      return (
        withView((view) => {
          try {
            const { from, to } = view.state.selection;
            if (from === to) return false;
            const marks = Object.values(view.state.schema.marks);
            if (marks.length === 0) return false;
            let tr = view.state.tr;
            let changed = false;
            for (const mark of marks) {
              if (view.state.doc.rangeHasMark(from, to, mark)) {
                tr = tr.removeMark(from, to, mark);
                changed = true;
              }
            }
            if (!changed) return false;
            view.dispatch(tr);
            view.focus();
            return true;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    insertLink(href, title) {
      const url = (href ?? '').trim();
      if (!url) return false;
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            const { from, to } = view.state.selection;
            if (from === to) {
              // Collapsed caret: insert the URL itself as linked text.
              const markType = view.state.schema.marks['link'];
              if (!markType) return false;
              const mark = markType.create({ href: url, title: title ?? null });
              const textNode = view.state.schema.text(url, [mark]);
              view.dispatch(view.state.tr.replaceSelectionWith(textNode, false).scrollIntoView());
              view.focus();
              return true;
            }
            const linkType = view.state.schema.marks['link'];
            const hasLink =
              linkType != null && view.state.doc.rangeHasMark(from, to, linkType);
            if (hasLink) {
              return runEditorCommand(ctx, updateLinkCommand.key, { href: url, title });
            }
            return runEditorCommand(ctx, toggleLinkCommand.key, { href: url, title });
          }) === true
        );
      } catch {
        return false;
      }
    },

    insertImage(src, alt = '') {
      const url = (src ?? '').trim();
      if (!url) return false;
      try {
        const safeAlt = alt.replace(/[[\]]/g, '');
        handle.insertMarkdown(`![${safeAlt}](${url})`, true);
        handle.focus();
        return true;
      } catch {
        return false;
      }
    },

    getBlockInfo() {
      return withView((view) => blockInfoOf(view)) ?? null;
    },

    getBlockInfoAtCoords(x, y) {
      return (
        withView((view) => {
          try {
            const hit = view.posAtCoords({ left: x, top: y });
            if (hit) {
              const safe = Math.max(0, Math.min(hit.pos, view.state.doc.content.size));
              const info = blockInfoAtPos(view, view.state.doc.resolve(safe));
              if (info) return info;
            }
          } catch {
            /* fall through to the row scan */
          }
          // posAtCoords resolves nothing inside CodeMirror fences, image
          // widgets or textless rows — scan rendered row rects instead.
          try {
            const out = outmostBlockAtY(view, y);
            return out ? blockInfoFromOutmostNode(out.node) : null;
          } catch {
            // Probe missed the document (stale layout, hidden pool tab).
            return null;
          }
        }) ?? null
      );
    },

    selectBlockAtCoords(x, y) {
      return (
        withView((view) => {
          try {
            const hit = view.posAtCoords({ left: x, top: y });
            if (hit) {
              const out = outmostBlockAtPos(
                view,
                Math.max(0, Math.min(hit.pos, view.state.doc.content.size)),
              );
              if (out && selectOutmostBlock(view, out)) return true;
            }
          } catch {
            /* fall through to the row scan */
          }
          try {
            const out = outmostBlockAtY(view, y);
            return out ? selectOutmostBlock(view, out) : false;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    canTurnInto(target: BlockTarget) {
      return canTurnInto(
        withView((view) => blockInfoOf(view)),
        target,
      );
    },

    turnInto(target: BlockTarget) {
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            const run = (...args: Parameters<typeof callCommand>): boolean =>
              runEditorCommand(ctx, ...args);
            const info = blockInfoOf(view);
            if (!info) return false;

            // Whole-block targets follow the menu-bar path
            // (MarkText `_convertOrInsertBelow`): empty leaf blocks convert in
            // place, non-empty ones keep their text and the new block goes
            // below. The front-menu submenu hides these targets for non-empty
            // blocks (canTurnInto), so the menu form stays MarkText-faithful
            // while palette/shortcut invocations still do something sane.
            if (
              target === 'divider' ||
              target === 'table' ||
              target === 'code' ||
              target === 'math' ||
              target === 'image' ||
              target === 'mermaid'
            ) {
              if (info.kind !== 'paragraph' && info.kind !== 'heading') return false;
              const out = outmostBlockOf(view);
              const sourceEmpty =
                info.kind === 'paragraph'
                  ? !!info.empty
                  : (out?.node.textContent.trim() ?? '') === '';
              if (!sourceEmpty) return insertWholeBlockBelow(ctx, view, target);
              return replaceEmptyLeafWithWholeBlock(ctx, view, target);
            }

            if (!canTurnInto(info, target)) return false;

            const level = headingLevelOf(target);
            if (target === 'paragraph') {
              if (info.kind === 'paragraph') return true;
              if (info.kind === 'hr') return replaceOutmostWithParagraph(view);
              if (
                info.kind === 'heading' ||
                info.kind === 'codeBlock' ||
                info.kind === 'mathBlock' ||
                info.kind === 'htmlBlock'
              ) {
                return run(setBlockTypeCommand.key, {
                  nodeType: paragraphSchema.type(ctx),
                });
              }
              return unwrapViewToParagraph(ctx, view);
            }
            if (level != null) {
              if (info.kind === 'heading' && info.level === level) return true;
              return run(setBlockTypeCommand.key, {
                nodeType: headingSchema.type(ctx),
                attrs: { level },
              });
            }
            switch (target) {
              case 'quote':
                return run(wrapInBlockTypeCommand.key, {
                  nodeType: blockquoteSchema.type(ctx),
                });
              case 'bullet':
              case 'ordered':
              case 'task': {
                const want =
                  target === 'bullet'
                    ? 'bulletList'
                    : target === 'ordered'
                      ? 'orderedList'
                      : 'taskList';
                if (info.kind === want) return unwrapViewToParagraph(ctx, view);
                if (selectionSpansBlocks(view)) {
                  if (info.kind !== 'paragraph' && info.kind !== 'heading') return false;
                  return wrapRangeInList(view, target);
                }
                if (
                  info.kind === 'bulletList' ||
                  info.kind === 'orderedList' ||
                  info.kind === 'taskList'
                ) {
                  liftListsFully(view);
                }
                if (target === 'bullet') {
                  return run(wrapInBlockTypeCommand.key, {
                    nodeType: bulletListSchema.type(ctx),
                  });
                }
                if (target === 'ordered') {
                  return run(wrapInBlockTypeCommand.key, {
                    nodeType: orderedListSchema.type(ctx),
                  });
                }
                return run(wrapInBlockTypeCommand.key, {
                  nodeType: listItemSchema.type(ctx),
                  attrs: { checked: false },
                });
              }
              default:
                // Whole-block targets are handled before the canTurnInto gate.
                return false;
            }
          }) === true
        );
      } catch {
        return false;
      }
    },

    duplicateBlock() {
      return (
        withView((view) => {
          try {
            const out = outmostBlockOf(view);
            if (!out) return false;
            // NOTE: Node.copy() with no args yields an EMPTY node — pass the
            // content explicitly (PM nodes are immutable, sharing is safe).
            const copy = out.node.copy(out.node.content);
            view.dispatch(view.state.tr.insert(out.to, copy));
            placeCaret(view, out.to + 1);
            return true;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    insertParagraphAfter() {
      return (
        withView((view) => {
          try {
            const out = outmostBlockOf(view);
            const p = view.state.schema.nodes['paragraph']?.createAndFill();
            if (!out || !p) return false;
            view.dispatch(view.state.tr.insert(out.to, p));
            placeCaret(view, out.to + 1);
            return true;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    deleteBlock() {
      return (
        withView((view) => {
          try {
            const out = outmostBlockOf(view);
            if (!out) return false;
            const { from, to, count } = out;
            let tr = view.state.tr.delete(from, to);
            let caret: number;
            if (count <= 1) {
              // Last block removed: keep the document editable with a fresh
              // empty paragraph (MarkText `_applyMetaAction` parity).
              const p = view.state.schema.nodes['paragraph']?.createAndFill();
              if (!p) return false;
              tr = tr.insert(0, p);
              caret = 1;
            } else {
              // Post-delete `from` is both prev-block end and next-block start.
              caret = from;
            }
            caret = Math.max(0, Math.min(caret, tr.doc.content.size));
            tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView();
            view.dispatch(tr);
            view.focus();
            return true;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    upgradeHeading() {
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            const info = blockInfoOf(view);
            if (!info || (info.kind !== 'paragraph' && info.kind !== 'heading')) return false;
            const current = info.kind === 'heading' ? (info.level ?? 1) : 0;
            const next = cycleHeadingLevel(current, 'upgrade');
            if (next == null) return false;
            const nodeType =
              next === 0 ? paragraphSchema.type(ctx) : headingSchema.type(ctx);
            const attrs = next === 0 ? undefined : { level: next };
            return runEditorCommand(ctx, setBlockTypeCommand.key, { nodeType, attrs });
          }) === true
        );
      } catch {
        return false;
      }
    },

    degradeHeading() {
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            const info = blockInfoOf(view);
            if (!info || (info.kind !== 'paragraph' && info.kind !== 'heading')) return false;
            const current = info.kind === 'heading' ? (info.level ?? 1) : 0;
            const next = cycleHeadingLevel(current, 'degrade');
            if (next == null) return false;
            const nodeType =
              next === 0 ? paragraphSchema.type(ctx) : headingSchema.type(ctx);
            const attrs = next === 0 ? undefined : { level: next };
            return runEditorCommand(ctx, setBlockTypeCommand.key, { nodeType, attrs });
          }) === true
        );
      } catch {
        return false;
      }
    },

    toggleList(kind) {
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            const run = (...args: Parameters<typeof callCommand>): boolean =>
              runEditorCommand(ctx, ...args);
            const info = blockInfoOf(view);
            if (!info) return false;
            const want =
              kind === 'bullet' ? 'bulletList' : kind === 'ordered' ? 'orderedList' : 'taskList';
            if (info.kind === want) return unwrapViewToParagraph(ctx, view);
            if (selectionSpansBlocks(view)) {
              if (info.kind !== 'paragraph' && info.kind !== 'heading') return false;
              return wrapRangeInList(view, kind);
            }
            if (
              info.kind === 'bulletList' ||
              info.kind === 'orderedList' ||
              info.kind === 'taskList'
            ) {
              liftListsFully(view);
            } else if (info.kind !== 'paragraph' && info.kind !== 'heading') {
              return false;
            }
            if (kind === 'bullet') {
              return run(wrapInBlockTypeCommand.key, {
                nodeType: bulletListSchema.type(ctx),
              });
            }
            if (kind === 'ordered') {
              return run(wrapInBlockTypeCommand.key, {
                nodeType: orderedListSchema.type(ctx),
              });
            }
            return run(wrapInBlockTypeCommand.key, {
              nodeType: listItemSchema.type(ctx),
              attrs: { checked: false },
            });
          }) === true
        );
      } catch {
        return false;
      }
    },

    unwrapToParagraph() {
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            return unwrapViewToParagraph(ctx, view);
          }) === true
        );
      } catch {
        return false;
      }
    },

    toggleLooseList() {
      return (
        withView((view) => {
          try {
            const { $from } = view.state.selection;
            for (let d = $from.depth; d > 0; d--) {
              const node = $from.node(d);
              if (
                (node.type.name === 'bullet_list' || node.type.name === 'ordered_list') &&
                typeof node.attrs['spread'] === 'boolean'
              ) {
                const tr = view.state.tr.setNodeMarkup($from.before(d), undefined, {
                  ...node.attrs,
                  spread: !node.attrs['spread'],
                });
                view.dispatch(tr);
                view.focus();
                return true;
              }
            }
            return false;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    toggleTaskChecked() {
      return (
        withView((view) => {
          try {
            const { $from } = view.state.selection;
            for (let d = $from.depth; d > 0; d--) {
              const node = $from.node(d);
              if (node.type.name === 'list_item' && node.attrs['checked'] != null) {
                const tr = view.state.tr.setNodeMarkup($from.before(d), undefined, {
                  ...node.attrs,
                  checked: !node.attrs['checked'],
                });
                view.dispatch(tr);
                view.focus();
                return true;
              }
            }
            return false;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    setCodeBlockLanguage(lang) {
      const language = (lang ?? '').trim();
      return (
        withView((view) => {
          try {
            const { $from } = view.state.selection;
            for (let d = $from.depth; d > 0; d--) {
              const node = $from.node(d);
              if (node.type.name === 'code_block') {
                const tr = view.state.tr.setNodeMarkup($from.before(d), undefined, {
                  ...node.attrs,
                  language,
                });
                view.dispatch(tr);
                view.focus();
                return true;
              }
            }
            return false;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    editFencedBlock() {
      return (
        withView((view) => {
          try {
            const info = blockInfoOf(view);
            if (
              !info ||
              (info.kind !== 'mathBlock' &&
                info.kind !== 'codeBlock' &&
                info.kind !== 'htmlBlock')
            ) {
              return false;
            }
            const out = outmostBlockOf(view);
            if (!out) return false;
            placeCaret(view, out.from + 1);
            return true;
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    removeFencedBlock() {
      return (
        withView((view) => {
          try {
            const info = blockInfoOf(view);
            if (
              !info ||
              (info.kind !== 'mathBlock' &&
                info.kind !== 'codeBlock' &&
                info.kind !== 'htmlBlock')
            ) {
              return false;
            }
            return replaceOutmostWithParagraph(view);
          } catch {
            return false;
          }
        }) ?? false
      );
    },

    insertTableRowAbove() {
      try {
        return crepe.editor.action(callCommand(addRowBeforeCommand.key)) === true;
      } catch {
        return false;
      }
    },

    insertTableRowBelow() {
      try {
        return crepe.editor.action(callCommand(addRowAfterCommand.key)) === true;
      } catch {
        return false;
      }
    },

    deleteTableRow() {
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            return deleteRow(view.state, (tr) => view.dispatch(tr)) === true;
          }) === true
        );
      } catch {
        return false;
      }
    },

    insertTableColLeft() {
      try {
        return crepe.editor.action(callCommand(addColBeforeCommand.key)) === true;
      } catch {
        return false;
      }
    },

    insertTableColRight() {
      try {
        return crepe.editor.action(callCommand(addColAfterCommand.key)) === true;
      } catch {
        return false;
      }
    },

    deleteTableCol() {
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            return deleteColumn(view.state, (tr) => view.dispatch(tr)) === true;
          }) === true
        );
      } catch {
        return false;
      }
    },

    alignTableCol(alignment) {
      try {
        return (
          crepe.editor.action(callCommand(setAlignCommand.key, alignment)) === true
        );
      } catch {
        return false;
      }
    },

    exitTableBlock() {
      try {
        return crepe.editor.action(callCommand(exitTable.key)) === true;
      } catch {
        return false;
      }
    },

    insertTable(rows = 3, cols = 3) {
      const r = Math.min(12, Math.max(1, Math.round(rows) || 3));
      const c = Math.min(12, Math.max(1, Math.round(cols) || 3));
      try {
        return (
          crepe.editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            const info = blockInfoOf(view);
            if (!info || (info.kind !== 'paragraph' && info.kind !== 'heading')) return false;
            const emptyLeaf =
              info.kind === 'paragraph'
                ? !!info.empty
                : (outmostBlockOf(view)?.node.textContent.trim() ?? '') === '';
            if (emptyLeaf) {
              return runEditorCommand(ctx, insertTableCommand.key, { row: r, col: c });
            }
            return insertNodeAfterOutmost(view, createTable(ctx, r, c));
          }) === true
        );
      } catch {
        return false;
      }
    },

    getOutline(): OutlineHeading[] {
      try {
        return crepe.editor.action(outline()).map((h) => ({
          id: h.id,
          text: h.text,
          level: h.level,
        }));
      } catch {
        return [];
      }
    },

    scrollToHeading(id: string) {
      return (
        withView((view) => {
          let found = false;
          const wantedSlug = slugifyHeading(id);
          view.state.doc.descendants((node, pos) => {
            if (found) return false;
            if (node.type.name !== 'heading') return undefined;
            // Match the outline id attr first; fall back to slugified heading
            // text for the text-based cold-start outline ids.
            const matches =
              node.attrs.id === id ||
              (wantedSlug && slugifyHeading(node.textContent) === wantedSlug);
            if (matches) {
              const sel = TextSelection.create(view.state.doc, pos + 1);
              view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
              found = true;
              return false;
            }
            return undefined;
          });
          return found;
        }) ?? false
      );
    },

    findInMarkdown(query: RegExp) {
      const md = joinFrontmatter(fmYaml, crepe.getMarkdown());
      const flags = query.flags.includes('g') ? query.flags : `${query.flags}g`;
      const re = new RegExp(query.source, flags);
      const matches = md.match(re);
      return { count: matches?.length ?? 0, firstIndex: md.search(query) };
    },

    replaceAllInMarkdown(query: RegExp, replacement: string) {
      const md = joinFrontmatter(fmYaml, crepe.getMarkdown());
      const flags = query.flags.includes('g') ? query.flags : `${query.flags}g`;
      const re = new RegExp(query.source, flags);
      const matches = md.match(re);
      const next = md.replace(re, replacement);
      if (next !== md) {
        handle.setMarkdown(next);
      }
      return matches?.length ?? 0;
    },

    findMatchesInText(query: RegExp) {
      return withView((view) => collectTextMatches(view.state.doc, query)) ?? [];
    },

    setSearchMatches(matches, activeIndex) {
      searchMatches = { matches, activeIndex };
      refreshSearchMatches();
    },

    clearSearchMatches() {
      if (!searchMatches) return;
      searchMatches = null;
      refreshSearchMatches();
    },

    setGhost(g) {
      ghost = g;
      refreshGhost();
    },

    getGhost() {
      return ghost;
    },

    clearGhost() {
      if (!ghost) return;
      ghost = null;
      refreshGhost();
    },

    acceptGhost() {
      // Refuse mid-IME-composition: inserting text now would corrupt the
      // candidate session (the widget is hidden for the same reason).
      if (composing) return false;
      if (!ghost?.text || ghost.pending) return !!ghost?.pending;
      const rawText = ghost.text;
      const from = ghost.from;
      ghost = null;
      // A dangling trailing fence opener would accept as an empty gray code
      // block; drop that single line (balanced fences pass through).
      const text = stripDanglingFenceOpener(rawText);
      withView((view) => {
        const pos = Math.max(0, Math.min(from, view.state.doc.content.size));
        try {
          crepe.editor.action((ctx) => {
            const parse = ctx.get(parserCtx);
            let parsed: ReturnType<typeof parse> | null = null;
            try {
              parsed = parse(text);
            } catch {
              parsed = null;
            }
            const parent = view.state.doc.resolve(pos).parent;
            const schema = view.state.schema;
            const solidified = parsed ? solidifySoftBreaks(parsed.content, schema) : null;
            const content = solidified?.fragment ?? null;
            const upgraded = solidified?.upgraded ?? 0;
            const blocks = parsed?.content.childCount ?? 0;
            const first = content?.firstChild ?? null;
            if (
              content &&
              first &&
              content.childCount === 1 &&
              first.isTextblock &&
              parent.isTextblock
            ) {
              // Inline continuation (the common infill case): splice the
              // parsed inline nodes — marks included — into the surrounding
              // textblock via node inserts (the same path typing takes), so
              // `**bold**` becomes bold instead of splitting the paragraph
              // (closed-slice replace) or staying literal (insertText).
              // Soft breaks were already solidified above, so single-\n
              // lyrics keep their line breaks instead of flowing together.
              let tr = view.state.tr;
              let p = pos;
              first.content.forEach((node) => {
                tr = tr.insert(p, node);
                p += node.nodeSize;
              });
              tr.setSelection(
                TextSelection.create(tr.doc, Math.min(p, tr.doc.content.size)),
              );
              view.dispatch(tr);
              try {
                journalInfo('ai.infill.acceptShape', {
                  route: 'inline',
                  chars: [...text].length,
                  blocks,
                  upgraded,
                });
              } catch {
                /* journal unavailable (tests) — accept still counts */
              }
              return;
            }
            if (content) {
              // Block content (headings, lists, multi-paragraph): replace
              // with a closed slice — same path as replaceRange accept.
              const slice = new Slice(content, 0, 0);
              view.dispatch(view.state.tr.replace(pos, pos, slice));
              const end = Math.min(
                pos + slice.content.size,
                view.state.doc.content.size,
              );
              view.dispatch(
                view.state.tr.setSelection(TextSelection.create(view.state.doc, end)),
              );
              try {
                journalInfo('ai.infill.acceptShape', {
                  route: 'block',
                  chars: [...text].length,
                  blocks,
                  upgraded,
                });
              } catch {
                /* journal unavailable (tests) — accept still counts */
              }
              return;
            }
            const tr = view.state.tr.insertText(text, pos);
            tr.setSelection(TextSelection.create(tr.doc, pos + text.length));
            view.dispatch(tr);
            try {
              journalInfo('ai.infill.acceptShape', {
                route: 'literal',
                chars: [...text].length,
                blocks,
                upgraded,
              });
            } catch {
              /* journal unavailable (tests) — accept still counts */
            }
          });
        } catch {
          // Parser unavailable — literal fallback so content is never lost.
          const tr = view.state.tr.insertText(text, pos);
          tr.setSelection(TextSelection.create(tr.doc, pos + text.length));
          view.dispatch(tr);
        }
      });
      // Guarantee the gray widget is gone even if the view vanished.
      refreshGhost();
      return true;
    },

    getCaretCoords() {
      return (
        withView((view) => {
          try {
            const sel = view.state.selection;
            const pos = Math.max(0, Math.min(sel.head, view.state.doc.content.size));
            const coords = view.coordsAtPos(pos);
            if (!coords) return null;
            return { x: coords.left, top: coords.top, bottom: coords.bottom };
          } catch (e) {
            log.debug('coordsAtPos failed', { ...errorFields(e) });
            return null;
          }
        }) ?? null
      );
    },

    runAiRewrite(instruction: string, label?: string) {
      if (!options.aiProvider) return false;
      try {
        return crepe.editor.action(
          callCommand(runAICmd.key, { instruction, label }),
        );
      } catch (e) {
        log.debug('runAICmd failed', { ...errorFields(e) });
        return false;
      }
    },

    abortAi(opts?: { keep?: boolean }) {
      try {
        return crepe.editor.action(callCommand(abortAICmd.key, opts));
      } catch (e) {
        log.debug('abortAICmd failed', { ...errorFields(e) });
        return false;
      }
    },

    hasAiProvider() {
      return Boolean(options.aiProvider);
    },

    isComposing() {
      return composing;
    },

    repositionBlockHandle() {
      withView((view) => {
        try {
          if (!view.editable || view.composing) return;
          const rect = view.dom.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const vh =
            typeof window !== 'undefined' && window.innerHeight > 0
              ? window.innerHeight
              : rect.bottom;
          const clientX = rect.left + rect.width / 2;
          const clientY = Math.min(Math.max(rect.top + 240, 8), Math.max(vh - 8, 8));
          view.dom.dispatchEvent(
            new MouseEvent('mousemove', { bubbles: true, clientX, clientY }),
          );
        } catch {
          /* best-effort positioning nudge — never throw */
        }
      });
    },

    getRoot() {
      return options.parent;
    },

    isProgrammatic() {
      return programmatic;
    },
  };

  return handle;
}
