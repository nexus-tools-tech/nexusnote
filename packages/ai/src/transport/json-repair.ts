import { getLogger } from '@nexus-note/logger';

const log = getLogger('AI:JsonRepair');

export interface ParsedToolArgs {
  args: Record<string, unknown>;
  error?: string;
  repaired?: boolean;
}

/**
 * Attempt to repair truncated or malformed JSON arguments from streaming LLM tool calls.
 *
 * LLM tool calls streaming large content (e.g. write_file with 30k+ chars) often
 * get cut off at model output token limits (e.g. 8192 tokens). The JSON string
 * terminates abruptly without closing quotes, braces, or brackets.
 */
export function repairJson(raw: string): string {
  if (!raw || !raw.trim()) return '{}';
  const trimmed = raw.trim();

  // 1. If it already parses cleanly, return as-is
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // Proceed to repair
  }

  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  let result = '';
  let lastSafePos = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];

    if (inString) {
      if (escaped) {
        escaped = false;
        result += ch;
      } else if (ch === '\\') {
        escaped = true;
        result += ch;
      } else if (ch === '"') {
        inString = false;
        result += ch;
      } else if (ch === '\n') {
        result += '\\n';
      } else if (ch === '\r') {
        result += '\\r';
      } else if (ch === '\t') {
        result += '\\t';
      } else {
        result += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
        result += ch;
      } else if (ch === '{') {
        stack.push('}');
        result += ch;
        lastSafePos = result.length;
      } else if (ch === '[') {
        stack.push(']');
        result += ch;
        lastSafePos = result.length;
      } else if (ch === '}' || ch === ']') {
        if (stack.length > 0 && stack[stack.length - 1] === ch) {
          stack.pop();
        }
        result += ch;
        lastSafePos = result.length;
      } else if (ch === ',') {
        result += ch;
        lastSafePos = result.length;
      } else {
        result += ch;
      }
    }
  }

  function tryParseWithClose(base: string, openStack: string[]): Record<string, unknown> | null {
    let candidate = base.trimEnd();
    if (candidate.endsWith(':')) {
      candidate += '""';
    } else if (candidate.endsWith(',')) {
      candidate = candidate.slice(0, -1).trimEnd();
    }
    const closes = [...openStack].reverse().join('');
    try {
      const parsed = JSON.parse(candidate + closes) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      if (parsed && typeof parsed === 'object') {
        return { data: parsed };
      }
      return null;
    } catch {
      // Unclosed candidate is still invalid JSON; fall through to string/suffix repair passes.
      return null;
    }
  }

  // Case A: Stream was cut off inside a string literal
  if (inString) {
    let closedStr = result;
    let backslashCount = 0;
    for (let j = closedStr.length - 1; j >= 0 && closedStr[j] === '\\'; j--) {
      backslashCount++;
    }
    if (backslashCount % 2 === 1) {
      closedStr = closedStr.slice(0, -1);
    }
    closedStr += '"';

    const parsed = tryParseWithClose(closedStr, stack);
    if (parsed) return JSON.stringify(parsed);

    // If closing current string failed (e.g. cut off inside an unclosed key), rewind to last safe property
    if (lastSafePos > 0) {
      const safeBase = result.slice(0, lastSafePos);
      const safeStack: string[] = [];
      for (const c of safeBase) {
        if (c === '{') safeStack.push('}');
        else if (c === '[') safeStack.push(']');
        else if (c === '}' || c === ']') safeStack.pop();
      }
      const safeParsed = tryParseWithClose(safeBase, safeStack);
      if (safeParsed) return JSON.stringify(safeParsed);
    }
  } else {
    // Case B: Cut off outside string (after comma, colon, or incomplete token)
    const parsed = tryParseWithClose(result, stack);
    if (parsed) return JSON.stringify(parsed);
  }

  return result;
}

/**
 * Safely parse tool call arguments string.
 *
 * Tries JSON.parse first, then repairJson.
 * If arguments cannot be parsed into a non-empty object, returns an error instead
 * of silently masking with an empty object `{}`.
 */
export function parseToolCallArgs(toolName: string, rawArgs: string): ParsedToolArgs {
  const trimmed = (rawArgs ?? '').trim();
  if (!trimmed || trimmed === '{}') {
    return { args: {}, repaired: false };
  }

  // 1. Direct parse
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { args: parsed as Record<string, unknown>, repaired: false };
    }
    return {
      args: {},
      error: `Tool arguments must be a JSON object, got ${Array.isArray(parsed) ? 'array' : typeof parsed}`,
      repaired: false,
    };
  } catch (directErr) {
    // 2. Repair attempt
    try {
      const repaired = repairJson(trimmed);
      const parsed = JSON.parse(repaired) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        log.info('Successfully repaired truncated/malformed tool call JSON args', {
          toolName,
          originalLen: trimmed.length,
          repairedLen: repaired.length,
        });
        const obj = parsed as Record<string, unknown>;
        // Mark that this object was repaired from truncated input
        obj._wasTruncated = true;
        return { args: obj, repaired: true };
      }
    } catch {
      // Repair did not produce valid JSON
    }

    const message = directErr instanceof Error ? directErr.message : String(directErr);
    log.warn('Failed to parse tool call args even after repair', {
      toolName,
      error: message,
      rawPreview: trimmed.slice(0, 100),
    });
    return {
      args: {},
      error: message,
      repaired: false,
    };
  }
}
