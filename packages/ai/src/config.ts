/**
 * AI provider & model configuration — adapted from Terax's design.
 *
 * Architecture:
 *   Providers (API sources) contain models (specific LLM instances).
 *   Each provider has an id, label, console URL for key management, and
 *   optionally a base URL for self-hosted / local endpoints.
 *
 *   The MODELS registry is the single source of truth for known model
 *   configurations. Each model is tagged with capability ratings and
 *   feature flags (vision, reasoning, tools, coding).
 *
 *   Local / freeform providers (Ollama, LM Studio, custom endpoints)
 *   use placeholder entries in MODELS with the actual model id supplied
 *   at runtime by the user.
 */

// ── Provider identity ──────────────────────────────────────────────

export type ProviderId =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'xai'
  | 'cerebras'
  | 'groq'
  | 'deepseek'
  | 'mistral'
  | 'openrouter'
  | 'openai-compatible'
  | 'lmstudio'
  | 'ollama';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  /** Keyring account name for OS keychain storage. Empty = keyless (local). */
  keyringAccount: string;
  /** Expected prefix for the API key, or null if no prefix convention. */
  keyPrefix: string | null;
  /** URL to the provider's console for key generation. */
  consoleUrl: string;
  /** True if the provider accepts but does not require an API key. */
  keyOptional?: boolean;
  /** For local providers, the default base URL suggestion. */
  defaultBaseURL?: string;
}

export const PROVIDERS: readonly ProviderInfo[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    keyringAccount: 'openai-api-key',
    keyPrefix: 'sk-',
    consoleUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    keyringAccount: 'anthropic-api-key',
    keyPrefix: 'sk-ant-',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'google',
    label: 'Google (Gemini)',
    keyringAccount: 'google-api-key',
    keyPrefix: null,
    consoleUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    keyringAccount: 'xai-api-key',
    keyPrefix: 'xai-',
    consoleUrl: 'https://console.x.ai/',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    keyringAccount: 'cerebras-api-key',
    keyPrefix: 'csk-',
    consoleUrl: 'https://cloud.cerebras.ai/',
  },
  {
    id: 'groq',
    label: 'Groq',
    keyringAccount: 'groq-api-key',
    keyPrefix: 'gsk_',
    consoleUrl: 'https://console.groq.com/keys',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    keyringAccount: 'deepseek-api-key',
    keyPrefix: 'sk-',
    consoleUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    keyringAccount: 'mistral-api-key',
    keyPrefix: null,
    consoleUrl: 'https://console.mistral.ai/api-keys/',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    keyringAccount: 'openrouter-api-key',
    keyOptional: true,
    keyPrefix: 'sk-or-',
    consoleUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'openai-compatible',
    label: 'OpenAI Compatible',
    keyringAccount: 'openai-compatible-api-key',
    keyPrefix: null,
    keyOptional: true,
    consoleUrl: 'https://platform.openai.com/docs/api-reference',
    defaultBaseURL: 'https://api.example.com/v1',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    keyringAccount: '',
    keyPrefix: null,
    consoleUrl: 'https://lmstudio.ai/docs/basics/server',
    defaultBaseURL: 'http://localhost:1234/v1',
  },
  {
    id: 'ollama',
    label: 'Ollama',
    keyringAccount: '',
    keyPrefix: null,
    consoleUrl: 'https://ollama.com/download',
    defaultBaseURL: 'http://localhost:11434/v1',
  },
] as const;

export function getProvider(id: ProviderId): ProviderInfo {
  const p = PROVIDERS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown provider: ${id}`);
  return p;
}

export function providerNeedsKey(id: ProviderId): boolean {
  return !['lmstudio', 'ollama', 'openai-compatible', 'openrouter'].includes(id);
}

// ── Model capabilities ────────────────────────────────────────────

/** 1 (lowest) – 5 (highest). For cost, higher = cheaper. */
export type CapabilityScore = 1 | 2 | 3 | 4 | 5;

export interface ModelCapabilities {
  intelligence: CapabilityScore;
  speed: CapabilityScore;
  cost: CapabilityScore;
}

export type ModelTag = 'vision' | 'reasoning' | 'tools' | 'coding';

export interface ModelInfo {
  id: string;
  provider: ProviderId;
  label: string;
  /** One short word for the dropdown trigger. */
  hint: string;
  /** One-line description shown under the label. */
  description: string;
  capabilities: ModelCapabilities;
  tags?: readonly ModelTag[];
}

export type ModelId = (typeof MODELS)[number]['id'];

// ── Model registry ─────────────────────────────────────────────────

export const MODELS = [
  // OpenAI
  {
    id: 'gpt-5.5',
    provider: 'openai',
    label: 'GPT-5.5',
    hint: 'Flagship',
    description: 'Frontier reasoning and code.',
    capabilities: { intelligence: 5, speed: 3, cost: 1 },
    tags: ['vision', 'reasoning', 'tools', 'coding'] as const,
  },
  {
    id: 'gpt-5.5-pro',
    provider: 'openai',
    label: 'GPT-5.5 Pro',
    hint: 'Max',
    description: 'Highest-accuracy for the hardest professional tasks.',
    capabilities: { intelligence: 5, speed: 2, cost: 1 },
    tags: ['vision', 'reasoning', 'tools', 'coding'] as const,
  },
  {
    id: 'gpt-5.4-mini',
    provider: 'openai',
    label: 'GPT-5.4 mini',
    hint: 'Fast',
    description: 'Snappy default at low cost.',
    capabilities: { intelligence: 4, speed: 4, cost: 4 },
    tags: ['vision', 'tools'] as const,
  },
  {
    id: 'gpt-5.4-nano',
    provider: 'openai',
    label: 'GPT-5.4 nano',
    hint: 'Fastest',
    description: 'Tiny and instant — great for autocomplete.',
    capabilities: { intelligence: 3, speed: 5, cost: 5 },
    tags: ['tools'] as const,
  },
  {
    id: 'gpt-4.1-mini',
    provider: 'openai',
    label: 'GPT-4.1 mini',
    hint: 'Cheap',
    description: 'Ultra-cheap workhorse for bulk tasks.',
    capabilities: { intelligence: 3, speed: 4, cost: 5 },
    tags: ['vision', 'tools'] as const,
  },

  // Anthropic
  {
    id: 'claude-opus-4-8',
    provider: 'anthropic',
    label: 'Claude Opus 4.8',
    hint: 'Best',
    description: 'Most capable model for complex reasoning and coding.',
    capabilities: { intelligence: 5, speed: 2, cost: 1 },
    tags: ['vision', 'reasoning', 'tools', 'coding'] as const,
  },
  {
    id: 'claude-sonnet-4-6',
    provider: 'anthropic',
    label: 'Claude Sonnet 4.6',
    hint: 'Balanced',
    description: 'Sweet spot of quality and speed.',
    capabilities: { intelligence: 4, speed: 4, cost: 3 },
    tags: ['vision', 'tools', 'coding'] as const,
  },
  {
    id: 'claude-haiku-4-5',
    provider: 'anthropic',
    label: 'Claude Haiku 4.5',
    hint: 'Fast',
    description: 'Quick, cheap, multimodal.',
    capabilities: { intelligence: 3, speed: 5, cost: 4 },
    tags: ['vision', 'tools'] as const,
  },

  // Google
  {
    id: 'gemini-3.5-flash',
    provider: 'google',
    label: 'Gemini 3.5 Flash',
    hint: 'Fast',
    description: 'High-intelligence, extremely fast.',
    capabilities: { intelligence: 4, speed: 5, cost: 4 },
    tags: ['vision', 'tools', 'coding'] as const,
  },
  {
    id: 'gemini-3.1-pro-preview',
    provider: 'google',
    label: 'Gemini 3.1 Pro',
    hint: 'Flagship',
    description: 'Strong reasoning, 1M context.',
    capabilities: { intelligence: 5, speed: 3, cost: 2 },
    tags: ['vision', 'reasoning', 'tools', 'coding'] as const,
  },
  {
    id: 'gemini-2.5-pro',
    provider: 'google',
    label: 'Gemini 2.5 Pro',
    hint: 'Stable',
    description: 'Production-stable Gemini.',
    capabilities: { intelligence: 4, speed: 3, cost: 3 },
    tags: ['vision', 'tools', 'coding'] as const,
  },

  // xAI
  {
    id: 'grok-4.3',
    provider: 'xai',
    label: 'Grok 4.3',
    hint: 'Flagship',
    description: 'Strong agentic tool use and 1M context.',
    capabilities: { intelligence: 5, speed: 4, cost: 2 },
    tags: ['vision', 'reasoning', 'tools', 'coding'] as const,
  },
  {
    id: 'grok-4.20-reasoning',
    provider: 'xai',
    label: 'Grok 4.20 Reasoning',
    hint: 'Reasoning',
    description: 'Frontier reasoning with extended thinking.',
    capabilities: { intelligence: 5, speed: 2, cost: 2 },
    tags: ['reasoning', 'tools', 'coding'] as const,
  },

  // DeepSeek
  {
    id: 'deepseek-v4-pro',
    provider: 'deepseek',
    label: 'DeepSeek V4 Pro',
    hint: 'Best',
    description: 'Strong open-weight code model.',
    capabilities: { intelligence: 5, speed: 3, cost: 4 },
    tags: ['reasoning', 'tools', 'coding'] as const,
  },
  {
    id: 'deepseek-v4-flash',
    provider: 'deepseek',
    label: 'DeepSeek V4 Flash',
    hint: 'Fast',
    description: 'Cheap and fast everyday tier.',
    capabilities: { intelligence: 4, speed: 5, cost: 5 },
    tags: ['reasoning', 'tools'] as const,
  },
  {
    id: 'deepseek-reasoner',
    provider: 'deepseek',
    label: 'DeepSeek Reasoner',
    hint: 'Thinking',
    description: 'Chain-of-thought at open-weight prices.',
    capabilities: { intelligence: 5, speed: 2, cost: 4 },
    tags: ['reasoning', 'coding'] as const,
  },

  // Mistral
  {
    id: 'mistral-large-latest',
    provider: 'mistral',
    label: 'Mistral Large 3',
    hint: 'Best',
    description: 'Flagship Mistral model with 128K context.',
    capabilities: { intelligence: 5, speed: 3, cost: 3 },
    tags: ['vision', 'tools', 'coding'] as const,
  },
  {
    id: 'codestral-latest',
    provider: 'mistral',
    label: 'Codestral',
    hint: 'Code',
    description: 'Purpose-built coding model from Mistral.',
    capabilities: { intelligence: 4, speed: 4, cost: 4 },
    tags: ['coding'] as const,
  },

  // Cerebras (ultra-fast inference)
  {
    id: 'gpt-oss-120b',
    provider: 'cerebras',
    label: 'GPT-OSS 120B',
    hint: 'Ultra-fast',
    description: 'Fastest inference on Cerebras silicon.',
    capabilities: { intelligence: 4, speed: 5, cost: 4 },
    tags: ['tools', 'coding'] as const,
  },
  {
    id: 'llama3.3-70b',
    provider: 'cerebras',
    label: 'Llama 3.3 70B',
    hint: 'Fast',
    description: "Meta's open model on wafer-scale silicon.",
    capabilities: { intelligence: 3, speed: 5, cost: 5 },
    tags: ['tools'] as const,
  },

  // Groq (ultra-fast inference)
  {
    id: 'openai/gpt-oss-20b',
    provider: 'groq',
    label: 'GPT-OSS 20B',
    hint: 'Ultra-fast',
    description: 'Sub-second responses on Groq LPU.',
    capabilities: { intelligence: 3, speed: 5, cost: 5 },
    tags: ['tools', 'coding'] as const,
  },
  {
    id: 'llama-3.3-70b-versatile',
    provider: 'groq',
    label: 'Llama 3.3 70B',
    hint: 'Versatile',
    description: 'Fast and broadly capable.',
    capabilities: { intelligence: 4, speed: 5, cost: 5 },
    tags: ['tools'] as const,
  },

  // OpenRouter (model id user-supplied at runtime)
  {
    id: 'openrouter-custom',
    provider: 'openrouter',
    label: 'OpenRouter',
    hint: 'Configurable',
    description: 'Any model on OpenRouter by id.',
    capabilities: { intelligence: 3, speed: 3, cost: 3 },
  },

  // OpenAI Compatible (user-defined endpoint)
  {
    id: 'openai-compatible-custom',
    provider: 'openai-compatible',
    label: 'Custom endpoint',
    hint: 'Configurable',
    description: 'Any OpenAI-compatible endpoint.',
    capabilities: { intelligence: 3, speed: 3, cost: 3 },
  },

  // Local models
  {
    id: 'lmstudio-local',
    provider: 'lmstudio',
    label: 'LM Studio',
    hint: 'Local',
    description: 'Local GGUF models via LM Studio.',
    capabilities: { intelligence: 3, speed: 3, cost: 5 },
  },
  {
    id: 'ollama-local',
    provider: 'ollama',
    label: 'Ollama',
    hint: 'Local',
    description: 'Local models via Ollama.',
    capabilities: { intelligence: 3, speed: 3, cost: 5 },
  },
] as const satisfies readonly ModelInfo[];

export function getModel(id: ModelId): ModelInfo {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown model: ${id}`);
  return m;
}

export function resolveModel(modelId: string): ModelInfo {
  const m = MODELS.find((x) => x.id === modelId);
  if (!m) throw new Error(`Unknown model: ${modelId}`);
  return m;
}

export function isKnownModelId(id: string): id is ModelId {
  return MODELS.some((x) => x.id === id);
}

// ── Model context limits (approximate, in tokens) ─────────────────

export const MODEL_CONTEXT_LIMITS: Record<string, number> = {
  'gpt-5.5': 1_050_000,
  'gpt-5.5-pro': 1_050_000,
  'gpt-5.4-mini': 400_000,
  'gpt-5.4-nano': 400_000,
  'gpt-4.1-mini': 128_000,
  'claude-opus-4-8': 1_000_000,
  'claude-sonnet-4-6': 200_000,
  'claude-haiku-4-5': 200_000,
  'gemini-3.5-flash': 1_000_000,
  'gemini-3.1-pro-preview': 1_000_000,
  'gemini-2.5-pro': 1_000_000,
  'grok-4.3': 1_000_000,
  'grok-4.20-reasoning': 2_000_000,
  'deepseek-v4-pro': 1_000_000,
  'deepseek-v4-flash': 1_000_000,
  'deepseek-reasoner': 128_000,
  'mistral-large-latest': 131_072,
  'codestral-latest': 256_000,
  'gpt-oss-120b': 128_000,
  'llama3.3-70b': 128_000,
  'openai/gpt-oss-20b': 128_000,
  'llama-3.3-70b-versatile': 128_000,
  'openrouter-custom': 256_000,
  'openai-compatible-custom': 128_000,
  'lmstudio-local': 32_000,
  'ollama-local': 32_000,
};

export function getModelContextLimit(modelId: string): number {
  return MODEL_CONTEXT_LIMITS[modelId] ?? 128_000;
}

// ── Defaults ──────────────────────────────────────────────────────

/** Default chat model selected on first launch. */
export const DEFAULT_MODEL_ID: ModelId = 'gpt-5.4-mini';

/** Providers that do not require an API key. */
export const KEYLESS_PROVIDERS: readonly ProviderId[] = [
  'lmstudio',
  'ollama',
  'openai-compatible',
  'openrouter',
] as const;

// ── Custom endpoint type ──────────────────────────────────────────

export interface CustomEndpoint {
  id: string;
  name: string;
  baseURL: string;
  modelId: string;
  contextLimit: number;
}

const COMPAT_MODEL_PREFIX = 'compat-';

export function compatModelIdForEndpoint(endpointId: string): string {
  return `${COMPAT_MODEL_PREFIX}${endpointId}`;
}

export function isCompatModelId(modelId: string): boolean {
  return modelId.startsWith(COMPAT_MODEL_PREFIX);
}

export function endpointIdFromCompatModel(modelId: string): string {
  return isCompatModelId(modelId) ? modelId.slice(COMPAT_MODEL_PREFIX.length) : '';
}

export function getModelContextLimitWithCompat(modelId: string, compatOverride?: number): number {
  if (!modelId) return 128_000;
  if (isCompatModelId(modelId)) return compatOverride ?? 128_000;
  return MODEL_CONTEXT_LIMITS[modelId] ?? 128_000;
}

export function isLocalOnlyModelId(modelId: string): boolean {
  if (isCompatModelId(modelId)) return true;
  try {
    const m = resolveModel(modelId as Parameters<typeof resolveModel>[0]);
    return m.provider === 'lmstudio' || m.provider === 'ollama';
  } catch {
    return false;
  }
}

export { type ProviderId as ProviderIdPublic, type ModelId as ModelIdPublic };
