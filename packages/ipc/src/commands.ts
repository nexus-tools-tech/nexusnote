/**
 * IPC command type definitions — the single cross-process contract.
 * These types must exactly match the Rust command signatures in src-tauri/src/commands/.
 */

export type ExportTarget = 'html' | 'pdf' | 'docx' | 'latex';

export type TextSubtype = 'markdown' | 'plain' | 'code';
export type BinarySubtype = 'pdf' | 'image';

export type DocumentKind =
  | { family: 'text'; subtype: TextSubtype; language?: string }
  | { family: 'binary'; subtype: BinarySubtype; mime: string };

export interface PdfBookmark {
  title: string;
  page: number;
  level: number;
}

export interface DocumentMeta {
  mime?: string;
  encoding?: string;
  pageCount?: number;
  width?: number;
  height?: number;
  bookmarks?: PdfBookmark[];
}

export interface DocumentOpenResult {
  kind: DocumentKind;
  path: string;
  hash: string;
  mtime: number;
  totalSize: number;
  content?: string;
  encoding?: string;
  isLargeFile: boolean;
  loadedBytes: number;
  mime?: string;
  meta?: DocumentMeta;
}

export interface RenderedPage {
  cachePath: string;
  width: number;
  height: number;
}

export interface ThumbnailResult {
  cachePath: string;
  width: number;
  height: number;
}

export interface FilePayload {
  path: string;
  content: string;
  hash: string;
  mtime: number;
  /** Total file size in bytes (may be larger than content.length for large files). */
  totalSize: number;
  /** True when the file exceeds the large-file threshold and only the first chunk is returned. */
  isLargeFile: boolean;
  /** Disk bytes represented by `content` (progressive load cursor). */
  loadedBytes: number;
}

/** Progressive read result — byte-accurate offset for the next chunk. */
export interface FileChunkText {
  content: string;
  bytesRead: number;
}

export interface SaveResult {
  ok: boolean;
  newHash: string;
  conflict?: ConflictInfo;
}

export interface ConflictInfo {
  externalHash: string;
  externalMtime: number;
}

export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export interface SearchHit {
  path: string;
  line: number;
  snippet: string;
  score: number;
}

export interface RenderOpts {
  gfm: boolean;
  math: boolean;
  sanitize: boolean;
}

export interface WatchedFileCheckInput {
  path: string;
  knownHash: string;
  knownMtimeMs?: number;
  knownSize?: number;
}

export interface WatchedFileStatus {
  path: string;
  exists: boolean;
  changed: boolean;
  externalHash: string;
  externalMtimeMs: number;
  size: number;
}

/** Snapshot summary (without content) for listing. */
export interface SnapshotSummary {
  id: number;
  path: string;
  content_hash: string;
  size_bytes: number;
  created_at: string;
  label: string;
}

/** Full snapshot detail including content (for restore). */
export interface SnapshotDetail extends SnapshotSummary {
  content: string;
}

/**
 * Command function signatures matching the Rust #[tauri::command] definitions.
 */
export interface Commands {
  open_file: (a: { path: string }) => Promise<FilePayload>;
  save_file: (a: {
    path: string;
    content: string;
    baseHash: string;
    contentHash?: string;
  }) => Promise<SaveResult>;
  read_dir: (a: { path: string }) => Promise<DirEntry[]>;
  show_in_folder: (a: { path: string }) => Promise<void>;
  rename_path: (a: { oldPath: string; newPath: string }) => Promise<void>;
  delete_path: (a: { path: string }) => Promise<void>;
  create_file: (a: { path: string }) => Promise<void>;
  create_dir: (a: { path: string }) => Promise<void>;
  duplicate_file: (a: { path: string }) => Promise<string>;
  watch_path: (a: { path: string }) => Promise<void>;
  unwatch_path: (a: { path: string }) => Promise<void>;
  sync_open_file_watches: (a: { paths: string[] }) => Promise<void>;
  check_watched_files: (a: { files: WatchedFileCheckInput[] }) => Promise<WatchedFileStatus[]>;
  build_index: (a: { root: string }) => Promise<void>;
  search: (a: { query: string; limit: number }) => Promise<SearchHit[]>;
  render_html: (a: {
    content: string;
    gfm: boolean;
    math: boolean;
    sanitize: boolean;
  }) => Promise<string>;
  export_file: (a: {
    content: string;
    target: string;
    outPath: string;
    opts?: Record<string, string>;
  }) => Promise<string>;
  preview_export_html: (a: {
    content: string;
    theme: string;
    allowSafeHtml?: boolean;
  }) => Promise<string>;
  import_asset: (a: { docPath?: string; bytes: number[]; ext?: string }) => Promise<string>;
  /** Read a byte-range chunk from a file (progressive loading for large files). */
  read_file_chunk: (a: { path: string; offset: number; size: number }) => Promise<number[]>;
  /** Read a UTF-8 text chunk from a file at a given byte offset (progressive loading). */
  read_file_chunk_text: (a: {
    path: string;
    offset: number;
    size: number;
  }) => Promise<FileChunkText>;
  /** Get a cached render result by domain and hash (L2 SQLite). */
  get_render_cache: (a: { domain: string; hash: string }) => Promise<string | null>;
  /** Store a render result in the persistent L2 cache. */
  set_render_cache: (a: { domain: string; hash: string; html: string }) => Promise<void>;
  /** Invalidate cached entries for a domain (omit for all). */
  invalidate_render_cache: (a: { domain?: string }) => Promise<number>;
  /** Prune render cache entries older than N days. */
  prune_render_cache: (a: { days: number }) => Promise<number>;
  /** Prune render cache to fit within a size budget (bytes). */
  prune_render_cache_size: (a: { maxSizeBytes: number }) => Promise<number>;
  /** Estimate total size of the render cache in bytes. */
  estimate_cache_size: () => Promise<number>;
  /** Save a snapshot of the document before saving. */
  save_snapshot: (a: {
    path: string;
    contentHash: string;
    content: string;
    label: string;
  }) => Promise<number>;
  /** List snapshots for a document, newest first. */
  list_snapshots: (a: { path: string; limit: number }) => Promise<SnapshotSummary[]>;
  /** Get a full snapshot by ID (for restore). */
  get_snapshot: (a: { id: number }) => Promise<SnapshotDetail | null>;
  /** Delete a snapshot by ID. */
  delete_snapshot: (a: { id: number }) => Promise<boolean>;
  /** Upsert a single document into the FTS5 search index. */
  upsert_index: (a: { path: string; content: string }) => Promise<void>;
  /** Clean up FTS index entries for files that no longer exist on disk. Returns count removed. */
  cleanup_index: (a: { root: string }) => Promise<number>;
  /** Write a log entry from the frontend to the backend tracing system. */
  write_log: (a: { entry: LogEntry }) => Promise<void>;
  /** Batch-write frontend log entries. */
  write_logs: (a: { entries: LogEntry[] }) => Promise<void>;
  /** Register frontend session id for backend correlation. */
  set_log_session_id: (a: { sessionId: string }) => Promise<void>;
  /** Return absolute path to the log directory. */
  get_log_dir: () => Promise<string>;
  /** Open log directory in system file manager. */
  open_log_dir: () => Promise<void>;
  /** Sync backend tracing filter level. */
  set_log_level: (a: { level: string }) => Promise<void>;
  /** Export diagnostics bundle path. */
  export_diagnostics: (a?: {
    sessionId?: string;
    logLevel?: string;
    locale?: string;
    workspaceOpen?: boolean;
    webviewUserAgent?: string;
    updaterMetrics?: unknown;
  }) => Promise<string>;
  /** Get a secret value by service + account. */
  secrets_get: (a: { service: string; account: string }) => Promise<string | null>;
  /** Set a secret value by service + account. */
  secrets_set: (a: { service: string; account: string; password: string }) => Promise<void>;
  /** Delete a secret by service + account. */
  secrets_delete: (a: { service: string; account: string }) => Promise<void>;
  /** Batch-get secrets for multiple accounts under the same service. */
  secrets_get_all: (a: { service: string; accounts: string[] }) => Promise<(string | null)[]>;
  /** Batch-check key presence without returning key material. */
  secrets_has_all: (a: { service: string; accounts: string[] }) => Promise<boolean[]>;
  /** Stream chat completion via Rust HTTP proxy (keys stay in backend). */
  ai_stream_chat: (a: { request: AiStreamRequest; onEvent: unknown }) => Promise<void>;
  /** Cancel an in-flight ai_stream_chat request. */
  ai_stream_cancel: (a: { streamId: string }) => Promise<void>;
  /** Set the agent sandbox root — single-workspace model, always bound to current. */
  agent_set_workspace_root: (a: { root: string }) => Promise<void>;
  /** Get the current agent sandbox root. */
  agent_get_workspace_root: () => Promise<string | null>;
  detect_document_kind: (a: { path: string }) => Promise<DocumentKind>;
  open_document: (a: { path: string }) => Promise<DocumentOpenResult>;
  save_document: (a: {
    path: string;
    content: string;
    baseHash: string;
    contentHash?: string;
    totalSize?: number;
    loadedBytes?: number;
  }) => Promise<SaveResult>;
  read_document_chunk: (a: {
    path: string;
    byteOffset: number;
    maxBytes: number;
  }) => Promise<FileChunkText>;
  render_pdf_page: (a: {
    path: string;
    page: number;
    dpi: number;
    width?: number;
  }) => Promise<RenderedPage>;
  get_image_thumbnail: (a: { path: string; maxEdge: number }) => Promise<ThumbnailResult>;
  get_image_info: (a: { path: string }) => Promise<DocumentMeta>;
  extract_document_text: (a: { path: string }) => Promise<string>;
  extract_pdf_text: (a: { path: string; page?: number }) => Promise<string>;
  /** List persisted chat sessions for a workspace (newest first). */
  chat_list_sessions: (a: {
    workspaceKey: string;
    limit?: number;
    offset?: number;
  }) => Promise<ChatSessionSummary[]>;
  /** Get a full persisted session including messages. */
  chat_get_session: (a: { sessionId: string }) => Promise<PersistedChatSession | null>;
  /** Insert or replace a full session + messages atomically. */
  chat_upsert_session: (a: { session: PersistedChatSession }) => Promise<void>;
  /** Delete one session (messages + patches cascade). */
  chat_delete_session: (a: { sessionId: string }) => Promise<boolean>;
  /** Rename a session title. */
  chat_rename_session: (a: { sessionId: string; title: string }) => Promise<void>;
  /** Clear all history for a workspace. Returns removed session count. */
  chat_clear_workspace: (a: { workspaceKey: string }) => Promise<number>;
  /** Full-text-ish search over message content (LIKE, newest first). */
  chat_search: (a: {
    workspaceKey?: string;
    query: string;
    limit?: number;
  }) => Promise<ChatSearchHit[]>;
  /** Session/message counts for badges. */
  chat_workspace_stats: (a: { workspaceKey: string }) => Promise<WorkspaceChatStats>;
  /** Record an agent file-write patch (full before/after for revert-after-restart). */
  chat_record_patch: (a: {
    sessionId: string;
    userMessageId: string;
    path: string;
    beforeLen: number;
    afterLen: number;
    diff: string;
    beforeContent?: string;
    afterContent?: string;
  }) => Promise<void>;
  /** Full patch records for a session (oldest first) — rebuilds revert state. */
  chat_list_patches: (a: { sessionId: string }) => Promise<ChatPatchRecord[]>;
  /** All workspaces that have history (history-workspace browser). */
  chat_list_workspaces: () => Promise<WorkspaceHistoryEntry[]>;
  /** Canonical workspace key (kind + normalized path). */
  chat_canonical_key: (a: { kind: string; path: string }) => Promise<string>;
  /** Export a session as Markdown. */
  chat_export_markdown: (a: { sessionId: string }) => Promise<string>;
  /** Estimate total history bytes (quota UI). */
  chat_estimate_size: () => Promise<number>;
  /** Enforce per-workspace keep + global byte budget. Returns removed count. */
  chat_prune: (a?: {
    workspaceKey?: string;
    keepPerWorkspace?: number;
    maxBytes?: number;
  }) => Promise<number>;
}

/** Persisted chat history types — must match Rust core/chat_history.rs (camelCase). */
export interface PersistedChatMessage {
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

export interface PersistedChatSession {
  id: string;
  workspaceKey: string;
  workspaceKind: string;
  workspacePath: string;
  workspaceLabel: string;
  title: string;
  mode: string;
  modelId: string;
  intent?: string | null;
  agentSessionId?: string | null;
  agentRole?: string | null;
  hasAgentWrites: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  lastChatAt?: string | null;
  messages: PersistedChatMessage[];
}

export interface ChatSessionSummary {
  id: string;
  workspaceKey: string;
  workspaceKind: string;
  workspacePath: string;
  workspaceLabel: string;
  title: string;
  mode: string;
  modelId: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  lastChatAt?: string | null;
}

export interface ChatSearchHit {
  sessionId: string;
  messageId: string;
  workspaceKey: string;
  role: string;
  snippet: string;
  createdAt: string;
}

export interface WorkspaceChatStats {
  workspaceKey: string;
  sessionCount: number;
  messageCount: number;
  lastChatAt?: string | null;
}

export interface ChatPatchRecord {
  sessionId: string;
  userMessageId: string;
  path: string;
  beforeLen: number;
  afterLen: number;
  beforeContent: string;
  afterContent: string;
  diff: string;
  createdAt: string;
}

export interface WorkspaceHistoryEntry {
  workspaceKey: string;
  workspaceKind: string;
  workspacePath: string;
  workspaceLabel: string;
  sessionCount: number;
  messageCount: number;
  lastChatAt?: string | null;
}

/** Log entry structure for write_log command. */
export interface LogEntry {
  level: 'trace' | 'debug' | 'info' | 'warn' | 'error';
  module: string;
  message: string;
  data?: string | null;
  timestamp: string;
  source: 'frontend' | 'backend';
}

export interface AiChatMessage {
  role: string;
  content: string;
}

export interface AiStreamRequest {
  streamId: string;
  provider: string;
  model: string;
  system?: string | null;
  messages: AiChatMessage[];
  keyAccount?: string | null;
  baseUrl?: string | null;
  maxTokens?: number | null;
  temperature?: number | null;
}

export interface AiStreamEvent {
  kind: 'chunk' | 'done' | 'error';
  text: string;
}
