import type { DocumentKind } from './kinds.js';
import { handlerIdForKind } from './kinds.js';
import type { DocumentHandler } from './handler.js';

const handlers: DocumentHandler[] = [];

export function registerHandler(handler: DocumentHandler): void {
  const idx = handlers.findIndex((h) => h.id === handler.id);
  if (idx >= 0) {
    handlers[idx] = handler;
  } else {
    handlers.push(handler);
  }
}

export function getHandlers(): readonly DocumentHandler[] {
  return handlers;
}

export function resolveHandler(kind: DocumentKind): DocumentHandler | null {
  const direct = handlers.find((h) => h.match(kind));
  if (direct) return direct;
  const id = handlerIdForKind(kind);
  return handlers.find((h) => h.id === id) ?? null;
}

export function clearHandlers(): void {
  handlers.length = 0;
}
