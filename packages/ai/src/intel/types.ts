import type { ChatMessage } from '../transport/types';
import type { AiPreferences } from '../types';
import type { AgentEvent, AgentRole, PermissionRequestEvent } from '../agent/types';

export type IntelMode = 'auto' | 'document' | 'general' | 'agent';

export type IntelIntentHint = 'ask' | 'analyze' | 'task';

export type IntelIntentId =
  | 'general.chat'
  | 'document.ask'
  | 'document.analyze'
  | 'document.rewrite'
  | 'workspace.analyze'
  | 'workspace.edit'
  | 'task.execute';

export type IntelScope = 'document' | 'selection' | 'outline' | 'document-meta' | 'workspace';

export interface IntelRequest {
  userText: string;
  modelId?: string;
  signal?: AbortSignal;
  mode?: IntelMode;
  intent?: IntelIntentHint;
  agentRole?: AgentRole;
  /** Set when chat target is a workspace */
  isWorkspaceTarget?: boolean;
  /** Stable agent session id for snapshot revert */
  sessionId?: string;
}

export interface WorkbenchDocument {
  path: string;
  fileName: string;
  text: string;
  loadedBytes: number;
  totalBytes: number;
  truncated: boolean;
}

export interface WorkbenchSelection {
  text: string;
  from: number;
  to: number;
  startLine?: number;
  endLine?: number;
}

export interface WorkbenchWorkspace {
  rootPath: string;
  label: string;
  fileCount?: number;
  indexReady?: boolean;
}

export interface AttachedContextItem {
  id: string;
  type: 'file' | 'folder';
  path: string;
  name: string;
  relativePath?: string;
  content?: string;
}

export interface WorkbenchSnapshot {
  attachedContexts?: AttachedContextItem[];
  document?: WorkbenchDocument;
  selection?: WorkbenchSelection;
  outline?: string;
  workspaceRoot?: string;
  workspace?: WorkbenchWorkspace;
}

export interface ScopeResolution {
  intentId: IntelIntentId;
  lightDocumentContext: boolean;
  label: string;
  agentRole?: AgentRole;
  useAgent?: boolean;
}

export interface IntelIntentDefinition {
  id: IntelIntentId;
  label: string;
  requiredScopes: IntelScope[];
  systemDirective: string;
  buildUserMessage: (args: {
    userText: string;
    contextBlock: string;
    truncated: boolean;
  }) => string;
}

export type DocIntelEvent =
  | { type: 'scope-resolved'; resolution: ScopeResolution }
  | { type: 'text-delta'; text: string }
  | { type: 'context-truncated'; truncated: boolean; loadedBytes?: number; totalBytes?: number }
  | { type: 'edit-proposal'; original: string; proposed: string; range?: WorkbenchSelection }
  | { type: 'done' }
  | { type: 'error'; message: string };

export type IntelEvent = DocIntelEvent | AgentEvent;

export interface AssembledPrompt {
  system: string;
  messages: ChatMessage[];
  truncated: boolean;
}

export interface BudgetedContext {
  contextBlock: string;
  truncated: boolean;
  lightDocumentContext: boolean;
}

export interface ActionResult {
  ok: boolean;
  output?: string;
  error?: string;
}

export interface ActionDescriptor {
  name: string;
  description: string;
  risk: 'read' | 'write';
  execute: (ctx: WorkbenchSnapshot, input: unknown) => Promise<ActionResult>;
}

export interface RunAssistantParams {
  request: IntelRequest;
  snapshot: WorkbenchSnapshot;
  prefs: AiPreferences;
  history: ChatMessage[];
  modelId: string;
  onPermissionRequest?: (request: PermissionRequestEvent) => void;
}

export function isAgentIntent(intentId: IntelIntentId): boolean {
  return (
    intentId === 'workspace.analyze' ||
    intentId === 'workspace.edit' ||
    intentId === 'task.execute'
  );
}

export function resolveAgentRole(resolution: ScopeResolution): AgentRole {
  if (resolution.agentRole) return resolution.agentRole;
  if (resolution.intentId === 'workspace.analyze') return 'analyst';
  if (resolution.intentId === 'workspace.edit') return 'editor';
  if (resolution.intentId === 'task.execute') return 'editor';
  return 'editor';
}
