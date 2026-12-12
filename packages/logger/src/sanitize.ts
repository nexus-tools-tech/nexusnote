/**
 * Sanitize structured log data before file persistence.
 * Keeps logs diagnostic without dumping document bodies or large blobs.
 */

import { redactData } from './redact';
import { safePath, attachFileNameFromPaths } from './path';

/** Default max string length for generic fields. */
export const MAX_LOG_STRING_LEN = 512;

/** Longer limit for diagnostic keys (errors, stacks). */
export const MAX_ERROR_STRING_LEN = 1024;

export const MAX_STACK_LEN = 2000;

/** Keys whose values are document/content payloads — never persist verbatim. */
const CONTENT_KEYS = new Set([
  'preview',
  'content',
  'text',
  'body',
  'html',
  'markdown',
  'stored',
  'settings',
  'serialized',
  'headerLine',
  'sepLine',
  'headers',
  'rows',
  'code',
  'snippet',
  'selectedText',
  'selectionText',
]);

const LONG_DIAGNOSTIC_KEYS = new Set([
  'error',
  'message',
  'reason',
  'stack',
  'errorMessage',
  'streamError',
]);

const PATH_KEYS = new Set(['path', 'root', 'filePath', 'dirPath', 'outPath', 'targetPath']);

function maxLenForKey(key: string): number {
  if (key === 'stack') return MAX_STACK_LEN;
  if (LONG_DIAGNOSTIC_KEYS.has(key)) return MAX_ERROR_STRING_LEN;
  return MAX_LOG_STRING_LEN;
}

function truncateString(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen)}…[+${value.length - maxLen} chars]`;
}

function sanitizeValue(key: string, value: unknown, depth: number): unknown {
  if (value == null) return value;

  if (typeof value === 'string') {
    if (CONTENT_KEYS.has(key)) {
      return `[omitted ${value.length} chars]`;
    }
    if (PATH_KEYS.has(key)) {
      return truncateString(safePath(value), MAX_LOG_STRING_LEN);
    }
    return truncateString(value, maxLenForKey(key));
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    if (CONTENT_KEYS.has(key)) {
      return `[array len=${value.length}]`;
    }
    if (depth > 2) return `[array len=${value.length}]`;
    const items = value.slice(0, 8).map((item, i) => sanitizeValue(String(i), item, depth + 1));
    if (value.length > 8) items.push(`…+${value.length - 8} more`);
    return items;
  }

  if (typeof value === 'object') {
    if (depth > 3) return '[object]';
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeValue(k, v, depth + 1);
    }
    return out;
  }

  return truncateString(String(value), maxLenForKey(key));
}

/** Redact secrets, omit content fields, and truncate long strings for file logs. */
export function sanitizeForFile(
  data?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!data) return undefined;
  const redacted = redactData(data);
  if (!redacted) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(redacted)) {
    out[k] = sanitizeValue(k, v, 0);
  }
  return attachFileNameFromPaths(out);
}
