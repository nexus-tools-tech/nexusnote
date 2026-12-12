import type { ProviderId } from '../config';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/** JSON-compatible value for API message payloads. */
export type JSONValue = string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue };

export interface StreamChatRequest {
  modelId: string;
  messages: ChatMessage[];
  system?: string;
  signal?: AbortSignal;
  /** Hard generation cap. Omit to use the provider default. */
  maxTokens?: number;
  /** Sampling temperature. Omit to use the provider default. */
  temperature?: number;
}

export interface ResolvedChatConfig {
  provider: ProviderId;
  apiModelId: string;
  baseURL?: string;
  keyAccount?: string;
  useDirect: boolean;
}

export interface AiStreamEventPayload {
  kind: 'chunk' | 'done' | 'error';
  text: string;
}
