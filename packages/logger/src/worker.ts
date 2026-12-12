/**
 * Worker-side logging entry — re-exported as @nexus-note/logger/worker.
 * Vite aliases @nexus-note/logger → src/, so this file must exist at src/worker.ts.
 */
export {
  installWorkerErrorHooks,
  workerLog,
  type WorkerLogLevel,
  type WorkerLogMessage,
} from './worker-log';
