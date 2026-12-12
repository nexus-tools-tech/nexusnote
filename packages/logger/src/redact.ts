/**
 * Redact sensitive fields from structured log data before persistence.
 */

import { safePath, attachFileNameFromPaths, LOG_PATH_KEYS } from './path';

const SENSITIVE_KEYS = new Set([
  'apiKey',
  'api_key',
  'password',
  'token',
  'secret',
  'authorization',
  'Authorization',
  'accessToken',
  'refreshToken',
]);

const PATH_KEYS = new Set<string>(LOG_PATH_KEYS);

function redactScalar(key: string, value: unknown): unknown {
  if (!SENSITIVE_KEYS.has(key)) {
    if (PATH_KEYS.has(key) && typeof value === 'string') {
      return safePath(value);
    }
    return value;
  }
  return '[REDACTED]';
}

export function redactData(data?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!data) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (SENSITIVE_KEYS.has(k)) {
      out[k] = redactScalar(k, v);
    } else if (PATH_KEYS.has(k) && typeof v === 'string') {
      out[k] = safePath(v);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactData(v as Record<string, unknown>) ?? v;
    } else {
      out[k] = v;
    }
  }
  return attachFileNameFromPaths(out);
}

export function redactJsonString(json: string): string {
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return JSON.stringify(redactData(parsed) ?? parsed);
  } catch {
    return json;
  }
}
