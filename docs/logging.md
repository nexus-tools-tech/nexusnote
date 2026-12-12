# NexusNote Logging

Unified structured logging for frontend (TypeScript) and backend (Rust), plus a **UserJournal** layer that records user actions at INFO level for production diagnostics.

## Log location

```
{app_data_dir}/logs/app.YYYY-MM-DD.log
```

Open via **Preferences → Advanced → Open Log Folder**, or set `RUST_LOG` for backend verbosity.

## Line format

```
2026-07-06T01:46:47.631Z INFO frontend UserJournal user.selection.end | data={"sessionId":"s-…","seq":42,"corrId":"selection-…","from":0,"to":1200,"span":1200,"docLength":13841,"domLines":28,"durationMs":890}
2026-07-06T01:46:26.494Z INFO backend fs File opened successfully: path=… | file=src\commands\fs.rs:132
```

| Field     | Description                                               |
| --------- | --------------------------------------------------------- |
| Timestamp | ISO-8601 UTC                                              |
| Level     | TRACE, DEBUG, INFO, WARN, ERROR                           |
| Source    | `frontend` (IPC) or `backend` (tracing)                   |
| Module    | Logger module (`UserJournal`, `DocModel`, Rust target, …) |
| Message   | Diagnostic text; UserJournal messages are `user.<event>`  |
| data      | Optional JSON (secrets redacted, no document bodies)      |
| file      | Backend only: source file:line                            |

## UserJournal — product-grade user action log

**Module:** `UserJournal`  
**Purpose:** Every significant user action and editor health signal is written at **INFO/WARN/ERROR** so daily log files and **Export Diagnostics** explain _what the user did_ before a bug occurred.

### Session correlation

| Field       | Meaning                                     |
| ----------- | ------------------------------------------- |
| `sessionId` | One app run (from launch to exit)           |
| `seq`       | Monotonic event number within session       |
| `corrId`    | Multi-step action (e.g. one selection drag) |

### Event taxonomy

| Event                                                           | When                                                | Level     |
| --------------------------------------------------------------- | --------------------------------------------------- | --------- |
| `user.session.start` / `user.session.end`                       | App launch / exit                                   | INFO      |
| `user.window.visibility`                                        | Tab/window hidden or shown                          | INFO      |
| `user.selection.start`                                          | Mouse down begins selection                         | INFO      |
| `user.selection.update`                                         | During drag (throttled 400ms)                       | INFO      |
| `user.selection.viewport`                                       | Auto-scroll while selecting (throttled 500ms)       | INFO      |
| `user.selection.end`                                            | Mouse up — **includes full editor health snapshot** | INFO      |
| `user.selection.cleared`                                        | Selection collapsed                                 | INFO      |
| `user.tab.switch` / `user.tab.activate` / `user.tab.open`       | Tab changed / activated / opened                    | INFO      |
| `user.file.save` / `user.file.save.failed` / `user.file.save.conflict` | Save operations                          | INFO/ERROR/WARN |
| `user.file.open.failed` / `user.file.open.ipc` / `user.file.open.path_mismatch` | Open error / IPC / path mismatch       | ERROR     |
| `user.runtime.error` / `user.runtime.unhandledRejection`        | Uncaught JS errors                                  | ERROR     |

### AI / Agent events

| Event | When | Level |
| ----- | ---- | ----- |
| `user.ai.chat.start` / `user.ai.chat.done` / `user.ai.chat.failed` | Chat send lifecycle (`beginJournalAction`) | INFO/ERROR |
| `user.ai.chat.cancelled` | User stops streaming | INFO |
| `user.ai.agent.started` | Agent session started | INFO |
| `user.ai.tool.failed` | Tool step error (aggregated 10s) | WARN |
| `user.ai.permission.request` / `user.ai.permission.reply` | Permission gate | INFO |
| `user.ai.patch.proposed` / `user.ai.patch.dismissed` / `user.ai.edit.applied` / `user.ai.edit.rejected` | Patch / inline edit lifecycle | INFO |
| `user.ai.context.truncated` | Context trimmed for model limits | WARN |
| `user.ai.model.select` / `user.ai.provider.toggle` / `user.ai.key.update` | AI settings (no key values) | INFO |
| `user.ai.revert` | Agent write revert | INFO/WARN |

### Workspace / Search events

| Event | When | Level |
| ----- | ---- | ----- |
| `user.workspace.open` / `user.workspace.activate` | Workspace folder opened or switched | INFO |
| `user.search.query` | Search executed (throttled 1s) | INFO |
| `user.search.failed` | Search IPC error | ERROR |
| `user.search.index.ready` / `user.search.index.failed` | Index build | INFO/ERROR |
| `user.search.panel` | Search panel open/close/toggle | INFO |
| `user.fs.read_dir.failed` | Directory listing error | ERROR |

### IPC / Worker / NexusTools events

| Event | When | Level |
| ----- | ---- | ----- |
| `user.ipc.failed` | Critical IPC command failure (includes `reqId`) | ERROR |
| `user.cache.l2.get.failed` | Render cache L2 read failed (aggregated) | WARN |
| `user.worker.mermaid.timeout` / `user.worker.mermaid.fallback` | Mermaid worker timeout or host fallback | INFO |
| `user.nexustools.auth.login` / `user.nexustools.auth.logout` | NexusTools auth | INFO |
| `user.nexustools.license.status` | License refresh | INFO |
| `user.nexustools.feature.denied` | Feature gated by license (throttled 5s) | WARN |

### Selection telemetry (retired)

> Per-selection editor health snapshots (`mode`, `visibleRanges`, `domLines`,
> viewport paint checks) were removed with the old Live Preview engine.
> Current selection/AI telemetry lives under `user.ai.*` and `user.findReplace.*`.

### Anti-spam rules

- High-frequency events use `journalEvery` (throttle) or `journalCount` (aggregate).
- No per-frame decoration rebuild lines.
- No document bodies, selection text, or settings blobs in file logs.

## Log levels

| Level | Use                                                                    |
| ----- | ---------------------------------------------------------------------- |
| TRACE | Fine-grained debugging (console only unless explicitly enabled)        |
| DEBUG | Development diagnostics (file when Preferences level is DEBUG/TRACE)   |
| INFO  | Production default — **UserJournal + operational events**              |
| WARN  | Recoverable issues (`domBroken`, slow renders, cache L2 failures)      |
| ERROR | Failures requiring attention                                           |

**Preferences → Advanced → Log Level** controls the **console** filter. The log **file** keeps INFO as the default floor; choosing TRACE/DEBUG also writes those levels to the file. **UserJournal**, WARN, and ERROR always persist to the file even when the console is set to WARN/ERROR.

```typescript
import { setLogLevel, LogLevel } from '@nexus-note/logger';
setLogLevel(LogLevel.WARN); // console=warn, file floor stays INFO + journal
setLogLevel(LogLevel.DEBUG, { fileLevel: LogLevel.DEBUG }); // both verbose
```

## Persistence pipeline

- Frontend logs are **batched** via `write_logs` IPC (queue up to 2000 entries, flush on interval and on `pagehide`).
- Use `serializeError(err)` / `errorFields(err)` instead of `String(e)` for structured errors.
- Workers log via `@nexus-note/logger/worker` + `attachWorkerLogBridge` on the client (`postMessage` type `__nexus_log`).
- Backend `tracing` fields are written to `data=` JSON; frontend `sessionId` is correlated via `set_log_session_id` and injected into all frontend log `data=` payloads.
- Rust panics are captured with tracing `target: "panic"` (module column `panic`, message `backend panic`) and included in diagnostics `panicExcerpt`.
- **Auto-updater** uses the Tauri updater plugin (not IPC `JOURNAL_ON_FAIL`); failures emit `journalWarn` / `journalError` from `autoUpdater.svelte.ts` (`updater.check.failed`, `updater.download.failed`, `updater.install.failed`).

## Sensitive data

API keys and tokens → `[REDACTED]`.  
Content fields (`text`, `content`, `selectedText`, …) → length summaries only.  
**Paths** → `~/…` (home replaced) and workspace-relative `relPath` when a workspace is open.  
**Stacks** → preserved in file logs (truncated at 2000 chars).

Configure in **Preferences → Advanced → Log Level**.

## Environment variables

| Variable   | Effect                                              |
| ---------- | --------------------------------------------------- |
| `RUST_LOG` | Backend filter at startup (e.g. `info,ai=debug,agent=debug,tauri=warn`) |

### Rust tracing targets

| Target | Module |
| ------ | ------ |
| `fs` | File I/O (`commands/fs.rs`, `core/atomic_write.rs`) |
| `documents` | Document open/detect/PDF/image |
| `search` | Search index |
| `ai` | `commands/ai.rs`, `commands/ai_agent.rs` |
| `agent` | `commands/agent.rs`, `core/agent/*` |
| `auth` | `commands/nexus_auth.rs` |
| `sandbox` | Path policy / workspace resolution |
| `patch` | Unified diff / search-replace |
| `cache` | Render/document cache |
| `snapshots` | Version snapshot store |
| `markdown` | Server-side Markdown render |

## Retention & export

- Daily rotation, max **14 days** or **100 MB**
- **Preferences → Advanced → Export Diagnostics** → `combined.log` includes UserJournal lines

## Frontend API

```typescript
import { getLogger, journalInfo, beginJournalAction, serializeError, errorFields } from '@nexus-note/logger';

const log = getLogger('MyModule');
log.debug('internal detail');

try {
  await doWork();
} catch (e) {
  log.error('operation failed', errorFields(e));
}

// User-visible action (always in log file at INFO+)
journalInfo('custom.action', { path: 'doc.md', docLength: 1200 });
```

Editor integration (current Markdown editor needs no journal plugin —
Crepe emits through `EditorHandle` callbacks; see `handler.markdown.*` events):

## Troubleshooting cheat sheet

| Log pattern                                         | Meaning                                           |
| --------------------------------------------------- | ------------------------------------------------- |
| `user.ai.chat.failed` + backend `target:ai`           | AI stream or provider error                       |
| `user.file.save.failed` / `user.file.save.conflict`   | Save IPC error or concurrent edit conflict        |
| `user.ipc.failed`                                   | IPC wrapper caught command failure (includes `reqId`) |
| `user.cache.l2.get.failed`                          | Render cache L2 read failed (aggregated)              |
| `user.findReplace.dispatchFailed`                     | Find/replace editor dispatch error                |
| `user.agent.review.open` / `user.agent.review.close`  | Agent patch review pane                           |
| `user.image.open`                                     | Image viewer opened                               |
| Backend `target:snapshots`                            | Snapshot get/delete operations                    |
| Backend `target:cache`                                | Render cache SQLite failures                      |
| Backend `target:patch`                                | Text edit substitution failures                   |
| `AutoUpdater` / `updater.check.failed` / `updater.download.failed` / `updater.install.failed` | Desktop updater plugin failures (UserJournal; not IPC) |
| `diagnostics.export.failed`                                   | Preferences export diagnostics bundle failed          |
| `PlatformLlm`                                                 | Platform LLM provider errors                          |
| Backend `module panic` / message `backend panic`              | Rust native panic (see diagnostics `panicExcerpt`)    |

When reporting bugs: export diagnostics and note the **time** of the issue; search for `user.ai.chat.failed` or `user.file.save.failed` near that timestamp.
