import type { CustomEndpoint, ProviderId } from './config';
import type { CompletionLengthTier } from './inline/block-kind';

export type { CompletionLengthTier };

export interface PermissionRule {
  permission: string;
  pattern: string;
  action: 'allow' | 'ask' | 'deny';
}

export interface AiPreferences {
  selectedModelId: string;
  enabledProviders: ProviderId[];
  providerBaseURLs: Partial<Record<ProviderId, string>>;
  providerModelIds: Partial<Record<ProviderId, string>>;
  customEndpoints: CustomEndpoint[];
  recentModelIds: string[];
  favoriteModelIds: string[];
  /** Agent: default role */
  agentDefaultRole?: 'analyst' | 'editor' | 'planner';
  /** Agent: max loop steps */
  agentMaxSteps?: number;
  /** Agent: allow shell tool (default false) */
  agentShellEnabled?: boolean;
  /** Agent: custom permission rules */
  agentPermissionRules?: PermissionRule[];
  /** Inline ghost completion (Ctrl+Space / Ctrl+K). Default true. */
  ghostCompletion?: boolean;
  /** Scales infill length budget. Default medium. */
  completionLength?: CompletionLengthTier;
  /** Optional writing tone for inline infill / rewrite (fed as extraStyle). */
  completionTone?: string;
  /** Comma-separated words the model should avoid in inline completions. */
  bannedWords?: string;
  /** Persist per-workspace LLM ask/agent history (default true). */
  chatHistoryEnabled?: boolean;
  /** Response language preference (auto, app, zh-CN, en). */
  languagePreference?: string;
}
