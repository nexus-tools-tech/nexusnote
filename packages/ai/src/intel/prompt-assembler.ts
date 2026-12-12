import type { ChatMessage } from '../transport/types';
import type { AiPreferences } from '../types';
import { estimateTokens } from './context-budget';
import { getIntelIntent } from './intent-registry';
import { getLogger } from '@nexus-note/logger';
import type {
  AssembledPrompt,
  BudgetedContext,
  IntelIntentId,
  ScopeResolution,
  WorkbenchSnapshot,
} from './types';

const log = getLogger('PromptAssembler');

import { detectTargetLanguage, type TargetLanguage } from './language-detector';

const BASE_SYSTEM_ZH = `你是 NexusNote 的文档智能助手，专注于 Markdown 写作与阅读场景。
回答要求：
- 直击问题核心，只写必要信息；禁止客套开场（如「好的」「以下是」）、重复用户问题、堆砌废话或空洞总结。
- 语言规则（最高原则）：
  请全程使用简体中文回答全部内容（包括所有小标题、分析、说明和结论）。
  无论参考文档、代码或历史对话使用何种语言，你的回答都必须严格使用简体中文输出。所有小标题与正文语言必须与回答语言严格保持一致。
- 仅在有助于阅读时使用 Markdown，避免过多标题层级、分隔线（---）与空行。
- 能一句说清就不要一段；列表保持短句，条目之间不要插空行。`;

const BASE_SYSTEM_EN = `You are NexusNote's AI assistant, focused on Markdown writing and reading.
Requirements:
- Answer directly and concisely. Avoid polite preambles (e.g. "Sure!", "Here is"), do not repeat the user question.
- LANGUAGE RULE (HIGHEST PRIORITY):
  Output your entire response, all explanations, headings, and lists strictly in English.
  Even if the referenced document, codebase, or previous conversation is in Chinese or another language, you MUST respond entirely in English. Do NOT output Chinese words or Chinese headings.
- Use Markdown only when helpful; avoid unnecessary heading levels, excessive dividers, and blank lines.
- Be concise: a single sentence is better than a paragraph.`;

const BASE_SYSTEM_JA = `あなたはNexusNoteのドキュメントインテリジェントアシスタントです。
回答要件：
- 結論から簡潔に記述してください。前置きや質問の反復は不要です。
- 言語指示（最優先）：すべての見出し、分析、説明を日本語で記述してください。
- 参照ドキュメントが他の言語であっても、必ず日本語で回答してください。`;

function truncationNotice(truncated: boolean, lang: TargetLanguage): string {
  if (!truncated) return '';
  if (lang === 'en') {
    return `\n\nNotice: Only a portion of the document was loaded. If the question relates to omitted parts, state that it cannot be confirmed from the provided context; do not fabricate.`;
  }
  if (lang === 'ja') {
    return `\n\n注意：現在読み込まれているドキュメントの一部のみに基づいています。`;
  }
  return `\n\n注意：当前仅注入了文档的部分内容（或未完全载入大文件）。若问题涉及未提供的部分，请明确说明无法从已给上下文中确认，不要编造。`;
}

export function assemblePrompt(
  intentId: IntelIntentId,
  resolution: ScopeResolution,
  snapshot: WorkbenchSnapshot,
  budgeted: BudgetedContext,
  userText: string,
  history: ChatMessage[],
  prefs?: AiPreferences,
): AssembledPrompt {
  const intent = getIntelIntent(intentId);
  const includeDocument =
    intentId !== 'general.chat' && !!snapshot.document?.text.trim();
  const hasSelection = !!snapshot.selection?.text.trim();
  const selectionFocused =
    hasSelection &&
    (intentId === 'document.rewrite' || resolution.lightDocumentContext);

  const contextBlock =
    includeDocument || hasSelection ? budgeted.contextBlock : '';

  const langDecision = detectTargetLanguage(userText, prefs?.languagePreference);

  let directive = intent.systemDirective;
  if (intentId === 'document.analyze') {
    if (langDecision.lang === 'en') {
      directive = `Please provide a structured analysis of the current Markdown document.
Requirements: Be direct and concise. Omit inapplicable sections based on document content. Do not fabricate facts.
Suggested structure:
- ${langDecision.headings.summary} (1–3 sentences)
- ${langDecision.headings.structure}
- ${langDecision.headings.keyPoints}
- ${langDecision.headings.improvements}`;
    } else if (langDecision.lang === 'ja') {
      directive = `現在のMarkdownドキュメントの構造化分析を行ってください。
要件：結論から簡潔に記述してください。ドキュメントに存在しない内容を捏造しないでください。
推奨構造：
- ${langDecision.headings.summary}
- ${langDecision.headings.structure}
- ${langDecision.headings.keyPoints}
- ${langDecision.headings.improvements}`;
    } else {
      directive = `请对当前 Markdown 文档做结构化分析。
要求：开门见山给结论；按文档实际内容取舍章节，可省略不适用项；不要编造文档中不存在的内容。
建议结构（用简短小标题或加粗即可，勿用大标题与分隔线）：
- ${langDecision.headings.summary}（1–3 句）
- ${langDecision.headings.structure}
- ${langDecision.headings.keyPoints}
- ${langDecision.headings.improvements}`;
    }
  } else if (intentId === 'document.ask') {
    if (langDecision.lang === 'en') {
      directive = `Based on the provided document context, answer the user's question directly.
Prioritize citing specific details from the document. If context is insufficient, state the missing information in one sentence. Do not preamble or repeat the question.
Language requirement: Output your entire response in English.`;
    } else if (langDecision.lang === 'ja') {
      directive = `提供されたドキュメントのコンテキストに基づいて、直接質問に回答してください。日本語で回答してください。`;
    }
  }

  const baseSystem =
    langDecision.lang === 'en'
      ? BASE_SYSTEM_EN
      : langDecision.lang === 'ja'
        ? BASE_SYSTEM_JA
        : BASE_SYSTEM_ZH;

  const systemParts = [
    baseSystem,
    '',
    directive,
    truncationNotice(budgeted.truncated && includeDocument, langDecision.lang),
    '',
    `【回复语言要求 / Language Directive】\n${langDecision.instruction}`,
  ];

  if (prefs?.languagePreference && prefs.languagePreference !== 'auto') {
    if (prefs.languagePreference === 'zh-CN') {
      systemParts.push(
        '\n用户偏好：请始终使用简体中文回答。（但若用户在当前问题中使用其他语言提问，或明确要求了其他语言，必须优先服从用户的提问语言或明确要求）。',
      );
    } else if (prefs.languagePreference === 'en') {
      systemParts.push(
        '\nUser preference: Always respond in English. (Exception: if the user asks in or explicitly requests another language, honor the user prompt).',
      );
    } else if (prefs.languagePreference === 'app') {
      systemParts.push(
        '\n用户偏好：请使用与当前应用界面一致的语言回答。（但若用户在当前问题中使用其他语言提问，或明确要求了其他语言，必须优先服从用户的提问语言或明确要求）。',
      );
    }
  }

  if (resolution.lightDocumentContext && includeDocument && !selectionFocused) {
    if (langDecision.lang === 'en') {
      systemParts.push('\nLight document context mode: Answer based primarily on the outline and start of the document.');
    } else {
      systemParts.push('\n当前为轻量文档上下文模式：优先依据大纲与文档开头作答。');
    }
  }

  if (selectionFocused) {
    if (langDecision.lang === 'en') {
      systemParts.push('\nSelection mode: Process only the content in the Selection block; do not cite other document sections.');
    } else {
      systemParts.push('\n当前为选区模式：只处理 Selection 代码块中的内容，不要引用文档其他部分。');
    }
  }

  if (snapshot.workspace?.rootPath) {
    const wsLabel = snapshot.workspace.label || snapshot.workspace.rootPath;
    if (langDecision.lang === 'en') {
      systemParts.push(
        `\nWorkspace "${wsLabel}" selected, root path: ${snapshot.workspace.rootPath}. ` +
          `References to "this project/workspace/folder" refer to this path.`,
      );
    } else {
      systemParts.push(
        `\n用户已选择工作区「${wsLabel}」，根路径：${snapshot.workspace.rootPath}。` +
          `用户提到「这个项目/工作区/文件夹」时，指的就是该路径，不要要求用户再次提供项目路径或材料。`,
      );
    }
  }

  const system = systemParts.join('\n').trim();

  const historyMessages = history.filter((m) => m.role === 'user' || m.role === 'assistant');

  let lastUserContent = intent.buildUserMessage({
    userText,
    contextBlock,
    truncated: budgeted.truncated,
  });

  if (langDecision.lang === 'en') {
    lastUserContent +=
      '\n\n[Language requirement: Output your entire response, all headings, and all content strictly in English. Do NOT output Chinese.]';
  } else if (langDecision.lang === 'zh' && (includeDocument || langDecision.explicit)) {
    lastUserContent += '\n\n[语言要求：请全程严格使用简体中文输出全部小标题与内容。]';
  } else if (langDecision.lang === 'ja' && (includeDocument || langDecision.explicit)) {
    lastUserContent += '\n\n[言語指示：日本語で回答してください。]';
  }

  const messages: ChatMessage[] = [
    ...historyMessages.slice(0, -1),
    { role: 'user', content: lastUserContent },
  ];

  log.info('Prompt assembled', {
    intentId,
    systemTokens: estimateTokens(system),
    historyTokens: estimateHistoryTokens(historyMessages),
    contextTokens: estimateTokens(contextBlock),
    truncated: budgeted.truncated,
    userTextLen: userText.length,
  });

  return {
    system,
    messages,
    truncated: budgeted.truncated,
  };
}

export function estimateHistoryTokens(history: ChatMessage[]): number {
  return history.reduce((sum, m) => sum + estimateTokens(m.content), 0);
}

export function estimateSystemTokens(system: string): number {
  return estimateTokens(system);
}
