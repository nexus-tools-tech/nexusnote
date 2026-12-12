/**
 * @nexus-note/logger — type definitions
 */

/** Log level literal (5 levels). */
export type LogLevelValue = 'trace' | 'debug' | 'info' | 'warn' | 'error';

/** Log origin — frontend IPC or Rust tracing backend. */
export type LogSource = 'frontend' | 'backend';

/** Log entry sent to the backend via IPC `write_log`. */
export interface LogEntry {
  level: LogLevelValue;
  module: string;
  message: string;
  data: string | null;
  timestamp: string;
  source: LogSource;
}
