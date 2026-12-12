/** Format Tauri IPC / AppError payloads into a human-readable string. */
export function formatIpcError(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') {
    if (e.startsWith('io: kind=')) {
      const match = /^io: kind=([^:]+): (.+)$/.exec(e);
      if (match) return `${match[2]} (${match[1]})`;
    }
    return e;
  }
  if (e && typeof e === 'object') {
    const record = e as Record<string, unknown>;
    if (record.kind === 'Io' && record.detail && typeof record.detail === 'object') {
      const detail = record.detail as { message?: string; io_kind?: string };
      if (detail.message) {
        return detail.io_kind ? `${detail.message} (${detail.io_kind})` : detail.message;
      }
    }
    const keys = Object.keys(record);
    if (keys.length === 1) {
      const key = keys[0];
      const val = record[key];
      if (typeof val === 'string') return `${key}: ${val}`;
      if (key === 'Io' && val && typeof val === 'object') {
        const detail = val as { message?: string; io_kind?: string };
        if (detail.message) {
          return detail.io_kind ? `${detail.message} (${detail.io_kind})` : detail.message;
        }
      }
    }
    if (typeof record.message === 'string') return record.message;
    try {
      return JSON.stringify(e);
    } catch {
      /* fall through */
    }
  }
  return String(e);
}
