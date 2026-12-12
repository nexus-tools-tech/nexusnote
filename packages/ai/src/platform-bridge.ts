import type { StreamChatRequest } from './transport/types';
import type { AiPreferences } from './types';
import type { PermissionGate } from './agent/permission-gate';
import type { AgentConfig, AgentEvent, AgentToolDefinition, ToolExecuteContext } from './agent/types';
import type { AgentChatMessage } from './transport/agent-message';
import type { RustAgentStepResult } from './transport/rust-agent-transport';

export interface PlatformAgentStepParams {
  modelId: string;
  prefs: AiPreferences;
  system: string;
  messages: AgentChatMessage[];
  tools: AgentToolDefinition[];
  ctx: ToolExecuteContext;
  permissionGate: PermissionGate;
  config: AgentConfig;
  signal?: AbortSignal;
  recentCalls: string[];
}

export type PlatformAgentStepFn = (
  params: PlatformAgentStepParams,
) => AsyncGenerator<AgentEvent, RustAgentStepResult>;

export type PlatformLlmStreamFn = (
  request: StreamChatRequest,
  prefs: AiPreferences,
) => AsyncGenerator<string>;

export type PlatformLlmShouldUseFn = (
  request: StreamChatRequest,
  prefs: AiPreferences,
) => boolean | Promise<boolean>;

export type PlatformLlmStreamEvent =
  | { type: 'text'; text: string }
  | {
      type: 'tool_call_delta';
      index: number;
      id?: string;
      name?: string;
      arguments?: string;
    }
  | { type: 'finish'; reason: string }
  | { type: 'done'; usage?: Record<string, number> };

export type PlatformLlmEventsFn = (
  messages: Array<Record<string, unknown>>,
  options?: {
    tools?: unknown[];
    tool_choice?: unknown;
    signal?: AbortSignal;
    route?: string;
  },
) => AsyncGenerator<PlatformLlmStreamEvent>;

export type PlatformLlmBlockedReasonFn = (
  request: StreamChatRequest,
  prefs: AiPreferences,
) => string | null | Promise<string | null>;

let platformStream: PlatformLlmStreamFn | null = null;
let platformShouldUse: PlatformLlmShouldUseFn | null = null;
let platformEvents: PlatformLlmEventsFn | null = null;
let platformBlockedReason: PlatformLlmBlockedReasonFn | null = null;
let platformAgentStep: PlatformAgentStepFn | null = null;

export function setPlatformLlmHandler(handlers: {
  shouldUse: PlatformLlmShouldUseFn;
  stream: PlatformLlmStreamFn;
  streamEvents?: PlatformLlmEventsFn;
  getBlockedReason?: PlatformLlmBlockedReasonFn;
  runAgentStep?: PlatformAgentStepFn;
}): void {
  platformShouldUse = handlers.shouldUse;
  platformStream = handlers.stream;
  platformEvents = handlers.streamEvents ?? null;
  platformBlockedReason = handlers.getBlockedReason ?? null;
  platformAgentStep = handlers.runAgentStep ?? null;
}

export function clearPlatformLlmHandler(): void {
  platformShouldUse = null;
  platformStream = null;
  platformEvents = null;
  platformBlockedReason = null;
  platformAgentStep = null;
}

export async function* runPlatformAgentStepEvents(
  params: PlatformAgentStepParams,
): AsyncGenerator<AgentEvent, RustAgentStepResult> {
  if (!platformAgentStep) {
    throw new Error('Platform agent transport is not configured');
  }
  return yield* platformAgentStep(params);
}

export async function getPlatformBlockedReason(
  request: StreamChatRequest,
  prefs: AiPreferences,
): Promise<string | null> {
  if (!platformBlockedReason) return null;
  return platformBlockedReason(request, prefs);
}

/**
 * Returns true when the error from the platform LLM is a quota/balance issue
 * that the local transport might be able to recover from.
 */
export function isRecoverablePlatformFailure(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /insufficient[_ ]balance|provider_insufficient_balance|INSUFFICIENT_CREDITS|ANONYMOUS_DAILY_QUOTA_EXHAUSTED|FREE_DAILY_QUOTA_EXHAUSTED|ANONYMOUS_DAYS_EXHAUSTED|REGISTERED_FREE_DAYS_EXHAUSTED|LOGIN_REQUIRED_FOR_LLM|SUBSCRIPTION_REQUIRED|model not exist|platform_provider_not_configured/i.test(
    message,
  );
}

export async function shouldUsePlatformLlm(
  request: StreamChatRequest,
  prefs: AiPreferences,
): Promise<boolean> {
  if (!platformShouldUse) return false;
  return platformShouldUse(request, prefs);
}

export type CloudLlmRouting = 'platform' | 'local';

/**
 * Resolve cloud-model routing after license status is ready.
 * Logged-in users never fall back to local while status is still pending.
 */
export async function waitForCloudRoutingDecision(
  request: StreamChatRequest,
  prefs: AiPreferences,
): Promise<CloudLlmRouting> {
  if (!platformShouldUse) return 'local';
  if (await platformShouldUse(request, prefs)) return 'platform';
  return 'local';
}

export async function* streamChatViaPlatform(
  request: StreamChatRequest,
  prefs: AiPreferences,
): AsyncGenerator<string> {
  if (!platformStream) {
    throw new Error('Platform LLM is not configured');
  }
  yield* platformStream(request, prefs);
}

export async function* streamPlatformLlmEvents(
  messages: Array<Record<string, unknown>>,
  options?: {
    tools?: unknown[];
    tool_choice?: unknown;
    signal?: AbortSignal;
    route?: string;
  },
): AsyncGenerator<PlatformLlmStreamEvent> {
  if (!platformEvents) {
    throw new Error('Platform LLM events stream is not configured');
  }
  yield* platformEvents(messages, options);
}
