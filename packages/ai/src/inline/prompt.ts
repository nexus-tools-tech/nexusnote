/**
 * FIM infill + selection rewrite chat messages.
 */

import type { ChatMessage } from '../transport/types';
import type { CompletionPack, RewritePack } from './pack';
import { isDocumentTaskInstruction } from './instruction';

export function blockKindInstruction(blockKind: string): string {
  switch (blockKind) {
    case 'EmptyGap':
      return 'Block EmptyGap: open a NEW paragraph at the cursor. Do NOT just continue the single last line — infer what belongs here from the SURROUNDING paragraphs, especially the nearest non-empty blocks above (and the block below, if any): match their format, length and style. When the document shows a repeated pattern (song 8, song 9, …; item 1, item 2, …), continue the pattern with the next item. Mirror the repeated block structure exactly: a heading alone on its own line (never merge a heading with body text on one line), blank lines between blocks, one verse marker (e.g. [Verse 1]) per line, and lyrics in a fenced block when surrounding items do so. Never emit an unclosed fence. If the last line is a keyword/tag list, continue tags — do not write an essay. Stay in the CURRENT section: if SUFFIX starts with a heading, keep the insertion short and do not start a new section. Do not resume an earlier heading.';
    case 'ParagraphEnd':
      return 'Block ParagraphEnd: continue the CURRENT paragraph with 2 to 4 NEW sentences. Do not repeat the last sentence of PREFIX. Do not start a new paragraph.';
    case 'Sentence':
      return 'Block Sentence: finish the current sentence; you may add at most one more sentence.';
    case 'WordMid':
      return 'Block WordMid: finish the current word or short phrase only.';
    case 'Heading':
      return 'Block Heading: finish the current heading line only.';
    case 'ListItem':
      return 'Block ListItem: finish the current list item; one item only.';
    case 'TokenList':
      return 'Block TokenList: continue the backtick-wrapped keyword list (`token` `token`). Output at most one line of additional tags in the same language as the list. Do not write sentences, paragraphs, headings, or a new topic. If the last token is missing a closing backtick, close it first. If SUFFIX already starts a new heading, output only a missing backtick or nothing.';
    case 'Quote':
      return 'Block Quote: continue the current quotation with a full paragraph if the line is empty, otherwise finish the line.';
    case 'TableRow':
      return 'Block TableRow: finish the current table row only.';
    case 'Fence':
      return 'Block Fence: continue the fenced code with a coherent chunk. Match indentation and language.';
    case 'Frontmatter':
      return 'Block Frontmatter: continue the frontmatter fields only.';
    default:
      return 'Continue PREFIX with an appropriate amount of new text. Do not repeat PREFIX.';
  }
}

function packMetaLines(pack: CompletionPack | RewritePack, opts?: { includeOutline?: boolean }): string {
  let user = `Language: ${pack.language}\n`;
  if (pack.fileHint) user += `File: ${pack.fileHint}\n`;
  if (pack.headingPath) user += `Current section:\n${pack.headingPath}\n`;
  if (opts?.includeOutline !== false && pack.outline) user += `\nDocument outline:\n${pack.outline}\n`;
  return user;
}

function directedInfillMessages(pack: CompletionPack): ChatMessage[] {
  const documentTask = isDocumentTaskInstruction(pack.userInstruction);
  let system =
    'You insert new text at the cursor in an existing document. ' +
    'Output ONLY the text to insert. No explanations, quotes around the whole answer, or extra markdown fences unless the instruction asks for them. ' +
    'The USER INSTRUCTION is the primary task. Do not ignore it in order to continue PREFIX. ' +
    'PREFIX, SUFFIX, and DOCUMENT are context for that instruction, not a command to keep writing the previous paragraph.';
  if (documentTask) {
    system +=
      ' The user asked for a document-level result (summary, outline, analysis, Q&A, etc.). ' +
      'Write that result as new paragraphs at the cursor. Do not continue the last sentence of PREFIX. ' +
      'If PREFIX ends inside a blockquote or list, the insertion is a NEW paragraph AFTER that block, not more of the same block.';
  } else {
    system +=
      ' Follow the user instruction while matching the document language and style. Insert only NEW text; do not repeat PREFIX.';
  }
  if (pack.styleSuffix) {
    system += `\n\n${pack.styleSuffix}`;
  }

  let user = packMetaLines(pack, { includeOutline: documentTask });
  if (pack.relatedSnippets.length > 0) {
    user += 'Optional related notes:\n';
    pack.relatedSnippets.forEach((snip, i) => {
      user += `--- file ${i} ---\n${snip}\n`;
    });
  }
  user += `\nUser instruction (MUST follow):\n${pack.userInstruction}\n`;
  if (pack.documentContext) {
    user += `\n<DOCUMENT>\n${pack.documentContext}\n</DOCUMENT>\n`;
  }
  user += `\n<PREFIX>\n${pack.prefix}\n</PREFIX>\n<SUFFIX>\n${pack.suffix}\n</SUFFIX>\n\n`;
  user += documentTask
    ? 'Write the result of the user instruction at the cursor. Do not continue PREFIX as if no instruction existed.'
    : 'Insert text that fulfills the user instruction at the cursor.';

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function infillMessages(pack: CompletionPack): ChatMessage[] {
  if (pack.userInstruction.trim()) {
    return directedInfillMessages(pack);
  }

  let system =
    'You are an in-document text completion engine. ' +
    'Output ONLY the text that should be inserted at the cursor. ' +
    'Do not repeat any text from PREFIX or SUFFIX. ' +
    'Do not copy recent sentences that already appear in PREFIX. ' +
    'Do not add explanations, quotes, markdown fences, or meta commentary. ' +
    'Continue the CURRENT SECTION and the text immediately before the cursor. ' +
    'Do not resume an earlier heading, appendix, or paragraph even if BACKGROUND mentions it. ' +
    'Match the local format (prose vs list vs backtick tags vs table). ' +
    'Ignore optional examples or related notes unless they clearly continue this PREFIX. ' +
    'Never start a new subject that is absent from the current section.\n' +
    blockKindInstruction(pack.blockKind);

  if (pack.styleSuffix) {
    system += `\n\n${pack.styleSuffix}`;
  }

  let user = packMetaLines(pack, { includeOutline: false });
  user += `Block: ${pack.blockKind}\n`;

  if (pack.relatedSnippets.length > 0) {
    user += 'Optional related notes (ignore unless they continue PREFIX\'s topic):\n';
    pack.relatedSnippets.forEach((snip, i) => {
      user += `--- file ${i} ---\n${snip}\n`;
    });
  }
  if (pack.recentReject) {
    user += 'Do not repeat the last rejected insertion.\n';
  }
  if (pack.backgroundPrefix.trim()) {
    user += `\n<BACKGROUND>\n${pack.backgroundPrefix}\n</BACKGROUND>\n`;
    user += 'BACKGROUND is earlier material. Do not continue or resume it.\n';
  }
  user += `\n<PREFIX>\n${pack.prefix}\n</PREFIX>\n<SUFFIX>\n${pack.suffix}\n</SUFFIX>\n\n`;
  user +=
    'The cursor is immediately after PREFIX, inside the current section. Insert only NEW text that continues PREFIX\'s last line/paragraph. Never repeat PREFIX. If SUFFIX starts with a heading, stay in the current block. Follow the Block instruction above.';

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function rewriteMessages(pack: RewritePack): ChatMessage[] {
  let system =
    'You rewrite a user-selected excerpt in place. ' +
    'Output ONLY the replacement text for the selection. ' +
    'Do not wrap in markdown fences. Do not explain. ' +
    'Preserve facts, names, numbers, links, and structure unless the instruction says otherwise. ' +
    'Match the surrounding document language and style. ' +
    'IMPORTANT: Unless the user instruction explicitly requests translation to another language, you MUST preserve the original language of the SELECTION (for example, if SELECTION is in English, output the rewritten text in English even if the user instruction is written in Chinese).';
  if (pack.styleSuffix) {
    system += `\n\n${pack.styleSuffix}`;
  }

  const instruction = pack.userInstruction || 'Polish the selection: improve clarity and flow without changing meaning.';
  let user = packMetaLines(pack);
  user += `\nUser instruction:\n${instruction}\n`;
  user += `\n<BEFORE>\n${pack.prefix}\n</BEFORE>\n<SELECTION>\n${pack.selection}\n</SELECTION>\n<AFTER>\n${pack.suffix}\n</AFTER>\n`;
  user += '\nReplace SELECTION only. Do not repeat BEFORE or AFTER.';

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}
