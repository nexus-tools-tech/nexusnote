import type { IntelIntentDefinition } from './types';
import { generalChatIntent } from './intents/general-chat';
import { documentAskIntent } from './intents/document-ask';
import { documentAnalyzeIntent } from './intents/document-analyze';
import { documentRewriteIntent } from './intents/document-rewrite';

import {
  workspaceAnalyzeIntent,
  workspaceEditIntent,
  taskExecuteIntent,
} from './intents/workspace-analyze';

const INTENTS: IntelIntentDefinition[] = [
  generalChatIntent,
  documentAskIntent,
  documentAnalyzeIntent,
  documentRewriteIntent,
  workspaceAnalyzeIntent,
  workspaceEditIntent,
  taskExecuteIntent,
];

const byId = new Map(INTENTS.map((i) => [i.id, i]));

export function getIntelIntent(id: string): IntelIntentDefinition {
  const intent = byId.get(id as IntelIntentDefinition['id']);
  if (!intent) {
    throw new Error(`Unknown intel intent: ${id}`);
  }
  return intent;
}

export function listIntelIntents(): IntelIntentDefinition[] {
  return [...INTENTS];
}
