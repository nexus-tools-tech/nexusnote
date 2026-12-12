/**
 * Event type definitions — events emitted from Rust backend to frontend.
 * These must match the event payloads in src-tauri/src/commands/watch.rs and search.rs.
 */

export interface FileChangedPayload {
  path: string;
  externalHash: string;
  externalMtime?: number;
}

export interface AutosaveStatusPayload {
  state: 'idle' | 'saving' | 'saved' | 'error';
  at: number;
}

export interface IndexProgressPayload {
  done: number;
  total: number;
}

/**
 * Event name to payload type mapping.
 */
export interface Events {
  'file-changed': FileChangedPayload;
  'autosave-status': AutosaveStatusPayload;
  'index-progress': IndexProgressPayload;
}

export type EventName = keyof Events;
