import type { ScopeResolution, IntelRequest, WorkbenchSnapshot } from './types';
import type { AgentRole } from '../agent/types';
import { getLogger } from '@nexus-note/logger';

const log = getLogger('ScopeRouter');

const ANALYZE_PATTERN =
  /(?:分析|总结|概括|梳理|要点|大纲|结构|评审|审查|review|summarize|analyze)/i;

const DOCUMENT_REF_PATTERN =
  /(?:本文|这篇|此文|该文|上面|下文|前文|后文|这一段|这部分|选中|所选|上述|这段|第[一二三四五六七八九十\d]+[章节部分节]|当前文档|这份文档|文档中|文中|这个文件|该文件|此文件|当前文件|打开的文件|这份文件|this file|the file)/i;

/** Document selection rewrite hint only — not used for workspace agent role. */
const EDIT_PATTERN =
  /(?:完善|修正|修复|整理|格式|排版|改写|润色|修改|替换|fix|format|reformat|rewrite|edit|modify)/i;

const WORKSPACE_PATTERN =
  /(?:目录|文件夹|工作区|整个|所有文件|全部文件|批量|workspace|directory|folder|all files)/i;

const QUESTION_PATTERN = /[?？]\s*$|^(?:什么|为何|为什么|怎么|如何|是否|能否|请问)/;

const FILE_WRITE_INTENT_PATTERN =
  /(?:更新到文件|写入文件|保存到文件|修改文件|写到文件|同步到文件|替换文件中|应用到文件|并更新|直接改|帮我改|帮我写|更新文件|添加到末尾|追加到|写到末尾|加到末尾|append)/i;

function wantsFileWrite(text: string): boolean {
  return FILE_WRITE_INTENT_PATTERN.test(text.trim());
}

function hasDocument(snapshot: WorkbenchSnapshot): boolean {
  return !!snapshot.document?.text.trim();
}

function hasSelection(snapshot: WorkbenchSnapshot): boolean {
  return !!snapshot.selection?.text.trim();
}

function hasWorkspace(snapshot: WorkbenchSnapshot): boolean {
  return !!snapshot.workspace?.rootPath || !!snapshot.workspaceRoot;
}

/** OpenCode-style: role from UI/settings; write intent always upgrades to editor. */
function resolveWorkspaceAgentRole(request: IntelRequest): AgentRole {
  if (request.intent === 'analyze') return 'analyst';
  if (wantsFileWrite(request.userText)) return 'editor';
  return request.agentRole ?? 'editor';
}

function workspaceAgentResolution(
  request: IntelRequest,
  labelPrefix: string,
): ScopeResolution {
  const role = resolveWorkspaceAgentRole(request);
  const intentId = role === 'analyst' ? 'workspace.analyze' : 'workspace.edit';
  const label =
    role === 'analyst'
      ? `${labelPrefix}分析`
      : role === 'planner'
        ? `${labelPrefix}规划`
        : `${labelPrefix}编辑`;
  return {
    intentId,
    lightDocumentContext: false,
    label,
    useAgent: true,
    agentRole: role,
  };
}

export function resolveScope(request: IntelRequest, snapshot: WorkbenchSnapshot): ScopeResolution {
  const mode = request.mode ?? 'auto';
  const text = request.userText.trim();
  const selectionAttached = hasSelection(snapshot);
  const workspaceTarget =
    request.isWorkspaceTarget
    || !!snapshot.workspace?.rootPath
    || !!snapshot.workspaceRoot;

  const resolution = resolveScopeInner(request, snapshot, mode, text, selectionAttached, workspaceTarget);
  log.info('Scope resolved', {
    intentId: resolution.intentId,
    mode,
    useAgent: resolution.useAgent ?? false,
    agentRole: resolution.agentRole,
    lightDocumentContext: resolution.lightDocumentContext,
    userTextLen: text.length,
  });
  return resolution;
}

function resolveScopeInner(
  request: IntelRequest,
  snapshot: WorkbenchSnapshot,
  mode: IntelRequest['mode'],
  text: string,
  selectionAttached: boolean,
  workspaceTarget: boolean,
): ScopeResolution {
  if (request.intent === 'task') {
    return {
      intentId: 'task.execute',
      lightDocumentContext: false,
      label: 'Agent 任务',
      useAgent: true,
      agentRole: request.agentRole ?? 'editor',
    };
  }

  if (selectionAttached && !wantsFileWrite(text) && !WORKSPACE_PATTERN.test(text)) {
    if (EDIT_PATTERN.test(text) || DOCUMENT_REF_PATTERN.test(text)) {
      return {
        intentId: 'document.rewrite',
        lightDocumentContext: false,
        label: '选区编辑',
      };
    }
    return {
      intentId: 'document.ask',
      lightDocumentContext: true,
      label: '选区问答',
    };
  }

  // Unified Agent mode (OpenCode-style) always uses local tools (read_file / write_file / …).
  // Automatically distinguishes between answering questions and executing tasks.
  if (mode === 'agent' || (request.isWorkspaceTarget && !DOCUMENT_REF_PATTERN.test(text))) {
    const labelPrefix =
      workspaceTarget || hasWorkspace(snapshot) ? '工作区' : hasDocument(snapshot) ? '文档' : 'Agent ';
    if (wantsFileWrite(text)) {
      return workspaceAgentResolution(
        { ...request, agentRole: 'editor' },
        labelPrefix,
      );
    }
    return workspaceAgentResolution(request, labelPrefix);
  }

  if (request.intent === 'analyze') {
    if (workspaceTarget) {
      return workspaceAgentResolution(request, '工作区');
    }
    return {
      intentId: 'document.analyze',
      lightDocumentContext: false,
      label: '文档分析',
    };
  }

  if (request.intent === 'ask') {
    return {
      intentId: selectionAttached ? 'document.rewrite' : 'document.ask',
      lightDocumentContext: selectionAttached,
      label: selectionAttached ? '选区编辑' : '文档问答',
    };
  }

  if (selectionAttached) {
    if (EDIT_PATTERN.test(text) || DOCUMENT_REF_PATTERN.test(text)) {
      return {
        intentId: 'document.rewrite',
        lightDocumentContext: false,
        label: '选区编辑',
      };
    }
    return {
      intentId: 'document.ask',
      lightDocumentContext: true,
      label: '选区问答',
    };
  }

  if (mode === 'general') {
    return {
      intentId: 'general.chat',
      lightDocumentContext: false,
      label: '通用对话',
    };
  }

  if (mode === 'document' || (mode === 'auto' && hasDocument(snapshot))) {
    if (mode === 'document') {
      if (ANALYZE_PATTERN.test(text)) {
        return {
          intentId: 'document.analyze',
          lightDocumentContext: false,
          label: '文档分析',
        };
      }
      return {
        intentId: 'document.ask',
        lightDocumentContext: false,
        label: '文档问答',
      };
    }

    if (!hasDocument(snapshot)) {
      return {
        intentId: 'general.chat',
        lightDocumentContext: false,
        label: '通用对话',
      };
    }

    if (ANALYZE_PATTERN.test(text)) {
      return {
        intentId: 'document.analyze',
        lightDocumentContext: false,
        label: '文档分析',
      };
    }

    if (DOCUMENT_REF_PATTERN.test(text) || QUESTION_PATTERN.test(text)) {
      return {
        intentId: 'document.ask',
        lightDocumentContext: false,
        label: '文档问答',
      };
    }

    return {
      intentId: 'general.chat',
      lightDocumentContext: false,
      label: '通用对话',
    };
  }

  return {
    intentId: 'general.chat',
    lightDocumentContext: false,
    label: '通用对话',
  };
}
