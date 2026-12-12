/**
 * @nexus-note/ai — AI integration package for NexusNote.
 *
 * Architecture:
 *   - Provider/model config + LlmClient orchestration (this package)
 *   - Reactive Svelte stores in the desktop app
 *   - API keys in OS keychain via Rust; cloud requests via Rust HTTP proxy
 */

export {
  PROVIDERS,
  MODELS,
  DEFAULT_MODEL_ID,
  KEYLESS_PROVIDERS,
  getProvider,
  getModel,
  resolveModel,
  isKnownModelId,
  providerNeedsKey,
  getModelContextLimit,
  getModelContextLimitWithCompat,
  compatModelIdForEndpoint,
  isCompatModelId,
  endpointIdFromCompatModel,
  isLocalOnlyModelId,
} from './config';

export type {
  ProviderId,
  ProviderInfo,
  ModelInfo,
  ModelCapabilities,
  ModelTag,
  CapabilityScore,
  ModelId,
  CustomEndpoint,
} from './config';

export type { AiPreferences, CompletionLengthTier } from './types';

export {
  classifyBlock,
  completionLengthFromSetting,
  maxTokensFor,
  fenceStateAt,
  FENCE_SCAN_MAX_LINES,
  buildCompletionPack,
  buildRewritePack,
  cacheKeyForPack,
  currentSectionSlice,
  extractWikiLinkTargets,
  snippetDuplicatesPrefix,
  inferStyleSuffix,
  infillMessages,
  rewriteMessages,
  blockKindInstruction,
  isDocumentTaskInstruction,
  postprocessInfill,
  postprocessInfillPartial,
  fallbackInfill,
  postprocessRewrite,
  chooseInfillResult,
  languageJump,
  resumesForeignContext,
  streamInfill,
  streamRewrite,
  streamRewriteChunks,
  buildInfillChatRequest,
  buildRewriteChatRequest,
  INFILL_TEMPERATURE,
  REWRITE_TEMPERATURE,
  type BlockKind,
  type CompletionPack,
  type RewritePack,
  type PackDocumentMeta,
  type InlineStreamCallbacks,
} from './inline';

export {
  getAllKeyPresence,
  setKey,
  clearKey,
  hasAnyKey,
  hasProviderKey,
  EMPTY_KEY_PRESENCE,
  /** @deprecated */ getAllKeys,
  /** @deprecated */ getKey,
  /** @deprecated */ EMPTY_PROVIDER_KEYS,
  type ProviderKeyPresence,
  /** @deprecated */ type ProviderKeys,
} from './keyring';

export {
  buildLanguageModel,
  buildConfiguredLanguageModel,
  isModelReady,
  resolveApiModelId,
  type BuildModelOptions,
} from './provider';

export {
  streamChat,
  collectChatText,
  resolveChatConfig,
  shouldUseDirectTransport,
  type ChatMessage,
  type StreamChatRequest,
  type ResolvedChatConfig,
  type AiStreamEventPayload,
} from './llm-client';

export {
  setPlatformLlmHandler,
  clearPlatformLlmHandler,
  streamPlatformLlmEvents,
  type PlatformLlmStreamEvent,
  type PlatformAgentStepParams,
  type PlatformAgentStepFn,
} from './platform-bridge';

export {
  executeToolCallEvents,
  type RustAgentStepResult,
} from './transport/rust-agent-transport';

export {
  type AgentChatMessage,
  isToolCallsFinish,
  toOpenAiMessages,
} from './transport/agent-message';

export {
  runAssistant,
  runIntel,
  resolveScope,
  isAgentIntent,
  replyPermission,
  runAgent,
  estimateTokens,
  budgetDocumentContext,
  assemblePrompt,
  estimateHistoryTokens,
  getIntelIntent,
  listIntelIntents,
  listActions,
  getAction,
  extractOutlineFromMarkdown,
  isWriteToolResult,
  type IntelRequest,
  type IntelEvent,
  type IntelMode,
  type IntelIntentHint,
  type IntelIntentId,
  type WorkbenchSnapshot,
  type AttachedContextItem,
  type WorkbenchDocument,
  type WorkbenchSelection,
  type WorkbenchWorkspace,
  type ScopeResolution,
  type IntelIntentDefinition,
  type AssembledPrompt,
  type BudgetedContext,
  type ActionDescriptor,
  type ActionResult,
  type RunAssistantParams,
  type AgentRole,
  type AgentEvent,
  type ToolStep,
  type EditProposal,
  type PatchFileProposal,
  type PermissionRequestEvent,
  type PermissionReply,
} from './intel';

export {
  serializeMessage,
  deserializeMessage,
  canonicalWorkspaceKey,
  deriveSessionTitle,
  type HistoryChatMessage,
  type HistorySessionLike,
  type PersistedMessagePayload,
} from './history';
