import { getLogger, errorFields } from '@nexus-note/logger';

import { runAgent } from '../agent/agent-runner';
import { runAssistant } from './assistant-runner';
import { resolveScope } from './scope-router';
import {
  isAgentIntent,
  resolveAgentRole,
  type IntelEvent,
  type RunAssistantParams,
} from './types';

const log = getLogger('AI:RunIntel');

export async function* runIntel(params: RunAssistantParams): AsyncGenerator<IntelEvent> {
  const resolution = resolveScope(params.request, params.snapshot);
  yield { type: 'scope-resolved', resolution };

  if (isAgentIntent(resolution.intentId) || resolution.useAgent) {
    try {
      yield* runAgent({
        request: {
          userText: params.request.userText,
          modelId: params.request.modelId,
          signal: params.request.signal,
          role: resolveAgentRole(resolution),
          sessionId:
            params.request.sessionId ??
            (params.snapshot.workspace?.rootPath
              ? `ws-${params.snapshot.workspace.rootPath}`
              : undefined),
        },
        snapshot: params.snapshot,
        prefs: params.prefs,
        history: params.history,
        modelId: params.modelId,
        onPermissionRequest: params.onPermissionRequest,
      });
    } catch (err) {
      log.error('Agent run failed', {
        intentId: resolution.intentId,
        ...errorFields(err),
      });
      throw err;
    }
    return;
  }

  try {
    yield* runAssistant(params);
  } catch (err) {
    log.error('Assistant run failed', {
      intentId: resolution.intentId,
      ...errorFields(err),
    });
    throw err;
  }
}
