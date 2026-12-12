import type { AiPreferences } from '../types';
import type { ChatMessage } from '../transport/types';
import type { WorkbenchSnapshot } from '../intel/types';

export type AgentRole = 'analyst' | 'editor' | 'planner';

export type PermissionAction = 'allow' | 'ask' | 'deny';

export type PermissionReply = 'once' | 'always' | 'reject';

export interface PermissionRule {
  permission: string;
  pattern: string;
  action: PermissionAction;
}

export interface AgentConfig {
  role: AgentRole;
  maxSteps: number;
  shellEnabled: boolean;
}

export interface AgentRequest {
  userText: string;
  modelId?: string;
  signal?: AbortSignal;
  role?: AgentRole;
  sessionId?: string;
}

export interface RunAgentParams {
  request: AgentRequest;
  snapshot: WorkbenchSnapshot;
  prefs: AiPreferences;
  history: ChatMessage[];
  modelId: string;
  config?: Partial<AgentConfig>;
  /** Called synchronously when a permission dialog must be shown (avoids generator deadlock). */
  onPermissionRequest?: (request: PermissionRequestEvent) => void;
}

export interface ToolStep {
  id: string;
  toolName: string;
  label: string;
  status: 'running' | 'ok' | 'error';
  output?: string;
  error?: string;
}

export interface EditProposal {
  original: string;
  proposed: string;
  path?: string;
  range?: { from: number; to: number; startLine?: number; endLine?: number };
}

export interface PatchFileProposal {
  path: string;
  before: string;
  after: string;
  diff: string;
  accepted?: boolean;
}

export interface PermissionRequestEvent {
  id: string;
  permission: string;
  pattern: string;
  description: string;
  diff?: string;
  metadata?: Record<string, unknown>;
}

export type AgentEvent =
  | { type: 'agent-started'; role: AgentRole; sessionId: string }
  | { type: 'text-delta'; text: string }
  | { type: 'tool-call'; stepId: string; toolName: string; args: unknown }
  | { type: 'tool-result'; stepId: string; output: string; truncated?: boolean }
  | { type: 'tool-step-start'; step: ToolStep }
  | { type: 'tool-step-end'; stepId: string; status: 'ok' | 'error'; output?: string; error?: string }
  | { type: 'permission-request'; request: PermissionRequestEvent }
  | { type: 'permission-resolved'; id: string; granted: boolean }
  | { type: 'edit-proposal'; proposal: EditProposal }
  | { type: 'patch-proposal'; files: PatchFileProposal[] }
  | { type: 'context-truncated'; message?: string; truncated?: boolean }
  | { type: 'step-finish'; stepNumber: number; finishReason?: string }
  | { type: 'plan-ready'; plan: string }
  | { type: 'done'; steps: number; usage?: { promptTokens?: number; completionTokens?: number } }
  | { type: 'error'; message: string };

export interface ToolExecuteContext {
  workspaceRoot?: string;
  sessionId: string;
  shellEnabled: boolean;
  askPermission: (input: Omit<PermissionRequestEvent, 'id'>) => Promise<PermissionReply>;
  onAgentEvent?: (event: AgentEvent) => void;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  risk: 'read' | 'write' | 'shell' | 'task';
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>, ctx: ToolExecuteContext) => Promise<string>;
}
