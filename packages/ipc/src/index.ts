export type {
  Commands,
  FilePayload,
  FileChunkText,
  SaveResult,
  ConflictInfo,
  DirEntry,
  WatchedFileCheckInput,
  WatchedFileStatus,
  SearchHit,
  RenderOpts,
  ExportTarget,
  DocumentKind,
  DocumentMeta,
  DocumentOpenResult,
  RenderedPage,
  ThumbnailResult,
  SnapshotSummary,
  SnapshotDetail,
  LogEntry,
  AiChatMessage,
  AiStreamRequest,
  AiStreamEvent,
  PersistedChatMessage,
  PersistedChatSession,
  ChatSessionSummary,
  ChatSearchHit,
  WorkspaceChatStats,
  ChatPatchRecord,
  WorkspaceHistoryEntry,
} from './commands';

export type {
  Events,
  EventName,
  FileChangedPayload,
  AutosaveStatusPayload,
  IndexProgressPayload,
} from './events';

export { invoke, isMockMode, registerHostIpcDriver, getHostIpcDriver } from './invoke';
export type { HostIpcDriver } from './invoke';
export { formatIpcError } from './errors';

// Render Cache IPC — L2 persistent cache bridge (P1-3)
export { get_render_cache, set_render_cache, invalidate_render_cache } from './cache-ipc';

// CSP — single source of truth for Content Security Policy
export { PRODUCTION_CSP, DEV_CSP, isProductionCompliant, parseCsp, cspEquals } from './csp';
