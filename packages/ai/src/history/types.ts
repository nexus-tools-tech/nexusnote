import type { AttachedContextItem } from '../intel/types';
/**
 * Chat history serialization — pure functions, no Svelte/Tauri deps.
 * Frontend ChatMessage <-> Persisted (opaque JSON for rich fields).
 */

export interface HistoryDocContext {
  fileName: string;
  startLine: number;
  endLine: number;
  text: string;
  from: number;
  to: number;
}

export interface HistoryToolStep {
  id: string;
  toolName: string;
  label?: string;
  status?: string;
  output?: string;
  error?: string;
}

export type HistoryAssistantBlock =
  | { type: 'text'; content: string }
  | { type: 'tools'; steps: HistoryToolStep[] };

export interface HistoryChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  docContext?: HistoryDocContext;
  attachedContexts?: AttachedContextItem[];
  toolSteps?: HistoryToolStep[];
  blocks?: HistoryAssistantBlock[];
}

export interface HistorySessionLike {
  id: string;
  target:
    | { type: 'workspace'; workspaceId: string; rootPath: string; label: string }
    | { type: 'file'; path: string; label: string };
  messages: HistoryChatMessage[];
  agentSessionId: string | null;
  hasAgentWrites: boolean;
}

export interface PersistedMessagePayload {
  id: string;
  role: string;
  content: string;
  docContextJson?: string | null;
  toolStepsJson?: string | null;
  blocksJson?: string | null;
  modelId?: string | null;
  createdAt: string;
  seq: number;
}

import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('ChatHistoryTypes');

function safeStringify(v: unknown): string | null {
  if (v == null) return null;
  try {
    const s = JSON.stringify(v);
    return s ?? null;
  } catch (e) {
    log.debug('safeStringify failed', { ...errorFields(e) });
    return null;
  }
}

function safeParse<T>(raw: string | null | undefined): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch (e) {
    log.debug('safeParse failed', { ...errorFields(e) });
    return undefined;
  }
}

export function serializeMessage(
  m: HistoryChatMessage,
  seq: number,
  modelId?: string,
): PersistedMessagePayload {
  let docContextPayload: unknown = m.docContext ?? null;
  if (m.attachedContexts?.length) {
    if (m.docContext) {
      docContextPayload = { ...m.docContext, _attachedContexts: m.attachedContexts };
    } else {
      docContextPayload = { _attachedContexts: m.attachedContexts };
    }
  }

  return {
    id: m.id,
    role: m.role,
    content: m.content,
    docContextJson: docContextPayload ? safeStringify(docContextPayload) : null,
    toolStepsJson: m.toolSteps?.length ? safeStringify(m.toolSteps) : null,
    blocksJson: m.blocks?.length ? safeStringify(m.blocks) : null,
    modelId: modelId ?? null,
    createdAt: new Date(m.createdAt).toISOString(),
    seq,
  };
}

export function deserializeMessage(p: PersistedMessagePayload): HistoryChatMessage {
  let createdAt = Date.parse(p.createdAt);
  if (Number.isNaN(createdAt)) createdAt = Date.now();
  const rawDoc = safeParse<Record<string, unknown>>(p.docContextJson ?? undefined);
  let docContext: HistoryDocContext | undefined = undefined;
  let attachedContexts: AttachedContextItem[] | undefined = undefined;
  if (rawDoc) {
    if (Array.isArray(rawDoc._attachedContexts)) {
      attachedContexts = rawDoc._attachedContexts as AttachedContextItem[];
    }
    if (rawDoc.fileName && typeof rawDoc.startLine === 'number') {
      const { _attachedContexts, ...pureDoc } = rawDoc;
      docContext = pureDoc as unknown as HistoryDocContext;
    }
  }

  return {
    id: p.id,
    role: p.role === 'assistant' ? 'assistant' : 'user',
    content: p.content,
    createdAt,
    docContext,
    attachedContexts,
    toolSteps: safeParse<HistoryToolStep[]>(p.toolStepsJson ?? undefined),
    blocks: safeParse<HistoryAssistantBlock[]>(p.blocksJson ?? undefined),
  };
}

/** Frontend canonical key — must match Rust canonicalize_workspace_key. */
export function canonicalWorkspaceKey(kind: 'folder' | 'file', path: string): string {
  const norm = path.replace(/\\/g, '/').trim().replace(/\/+$/, '');
  return `${kind}:${norm.toLowerCase()}`;
}

export function deriveSessionTitle(messages: HistoryChatMessage[], fallback = ''): string {
  if (fallback.trim()) return fallback.trim().slice(0, 60);
  for (const m of messages) {
    if (m.role === 'user' && m.content.trim()) {
      const line = (m.content.trim().split('\n')[0] ?? '').trim();
      if (line) return line.slice(0, 32);
    }
  }
  return fallback || 'New Chat';
}
