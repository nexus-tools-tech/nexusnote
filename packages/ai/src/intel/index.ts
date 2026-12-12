export type {
  IntelRequest,
  IntelEvent,
  IntelMode,
  IntelIntentHint,
  IntelIntentId,
  WorkbenchSnapshot,
  AttachedContextItem,
  WorkbenchDocument,
  WorkbenchSelection,
  WorkbenchWorkspace,
  ScopeResolution,
  IntelIntentDefinition,
  AssembledPrompt,
  BudgetedContext,
  ActionDescriptor,
  ActionResult,
  RunAssistantParams,
  DocIntelEvent,
} from './types';

export { resolveScope } from './scope-router';
export { isAgentIntent, resolveAgentRole } from './types';
export { estimateTokens, budgetDocumentContext } from './context-budget';
export { assemblePrompt, estimateHistoryTokens } from './prompt-assembler';
export { getIntelIntent, listIntelIntents } from './intent-registry';
export { listActions, getAction, executeAction } from './action-registry';
export { runAssistant, extractOutlineFromMarkdown } from './assistant-runner';
export { runIntel } from './run-intel';
export { runAgent, replyPermission } from '../agent/agent-runner';
export type {
  AgentRole,
  AgentEvent,
  ToolStep,
  EditProposal,
  PatchFileProposal,
  PermissionRequestEvent,
  PermissionReply,
} from '../agent/types';
export { isWriteToolResult } from '../agent/write-preview';
