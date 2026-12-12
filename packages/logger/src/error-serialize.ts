/**
 * Normalize unknown errors into structured log-safe objects.
 */

export interface SerializedError {
  name?: string;
  message: string;
  stack?: string;
  code?: string | number;
}

export function serializeError(err: unknown): SerializedError {
  if (err instanceof Error) {
    const code = (err as Error & { code?: string | number }).code;
    return {
      name: err.name,
      message: err.message || String(err),
      stack: err.stack,
      ...(code !== undefined ? { code } : {}),
    };
  }

  if (typeof err === 'string') {
    return { message: err };
  }

  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    const message =
      typeof record.message === 'string'
        ? record.message
        : typeof record.error === 'string'
          ? record.error
          : undefined;
    if (message) {
      const code = record.code;
      return {
        name: typeof record.name === 'string' ? record.name : undefined,
        message,
        stack: typeof record.stack === 'string' ? record.stack : undefined,
        ...(code !== undefined ? { code: code as string | number } : {}),
      };
    }
    try {
      return { message: JSON.stringify(err) };
    } catch {
      return { message: '[unserializable error object]' };
    }
  }

  return { message: String(err) };
}

/** Flatten serialized error for log data fields. */
export function errorFields(err: unknown): Record<string, unknown> {
  const s = serializeError(err);
  const out: Record<string, unknown> = { error: s.message };
  if (s.name) out.errorName = s.name;
  if (s.stack) out.stack = s.stack;
  if (s.code !== undefined) out.errorCode = s.code;
  return out;
}
