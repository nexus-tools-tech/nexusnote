/**
 * Map Rust AppError strings to user-visible localized messages.
 * Raw errors are still logged in English for support.
 */

import { t } from '@nexus-note/i18n';

export function mapAppError(raw: unknown): string {
  const message = raw instanceof Error ? raw.message : String(raw ?? '');

  if (message.includes('conflict:')) return t('error.fileConflict');
  if (message.startsWith('io:')) return t('error.io');
  if (message.startsWith('parse:')) return t('error.parse');
  if (message.startsWith('export:')) return t('error.export');
  if (message.startsWith('search:')) return t('error.search');
  if (message.startsWith('snapshot:')) return t('error.snapshot');
  if (message.startsWith('not found:')) return t('error.notFound');
  if (message.startsWith('internal:')) return t('error.internal');

  if (message.startsWith('ai:noApiKey:')) {
    const provider = message.slice('ai:noApiKey:'.length);
    return t('error.ai.noApiKey', { provider });
  }
  if (message === 'ai:noBaseUrl') return t('error.ai.noBaseUrl');
  if (message.startsWith('ai:noModelId:')) {
    const provider = message.slice('ai:noModelId:'.length);
    return t('error.ai.noModelId', { provider });
  }
  if (message.startsWith('ai:customEndpointNotFound:')) {
    const id = message.slice('ai:customEndpointNotFound:'.length);
    return t('error.ai.customEndpointNotFound', { id });
  }
  if (message === 'ai:rustProxyUnavailable') return t('error.ai.rustProxyUnavailable');
  if (message === 'ai:streamTimeout') return t('error.ai.streamTimeout');
  if (message === 'error.ai.noOpenDoc') return t('error.ai.noOpenDoc');
  if (message === 'error.ai.needSelection') return t('error.ai.needSelection');
  if (message.startsWith('ai:unsupportedProvider:')) {
    const provider = message.slice('ai:unsupportedProvider:'.length);
    return t('error.ai.unsupportedProvider', { provider });
  }
  if (message.startsWith('ai:network:')) return t('error.ai.network');
  if (
    /insufficient balance/i.test(message)
    || message.includes('PROVIDER_INSUFFICIENT_BALANCE')
  ) {
    return t('error.ai.providerInsufficientBalance');
  }

  // Specific anonymous & daily quota error codes have highest precedence
  if (message.includes('LOGIN_REQUIRED_FOR_LLM')) {
    return t('error.ai.loginRequiredForLlm');
  }
  if (message.includes('ANONYMOUS_DAYS_EXHAUSTED')) {
    return t('error.ai.anonymousDaysExhausted');
  }
  if (message.includes('ANONYMOUS_DAILY_QUOTA_EXHAUSTED')) {
    return t('error.ai.anonymousDailyQuotaExhausted');
  }
  if (message.includes('REGISTERED_FREE_DAYS_EXHAUSTED')) {
    return t('error.ai.registeredFreeDaysExhausted');
  }
  if (message.includes('FREE_DAILY_QUOTA_EXHAUSTED')) {
    return t('error.ai.freeDailyQuotaExhausted');
  }

  if (
    message.includes('INSUFFICIENT_CREDITS')
    || message.includes('Service invoke failed (402)')
    || message.includes('Service stream failed (402)')
    || /HTTP 402/.test(message)
  ) {
    if (
      message.includes('Required reserve')
      || /available:\s*[1-9]/.test(message)
      || /available".*?:.*?[1-9]/.test(message)
    ) {
      return t('error.ai.contextTooLargeForCredits');
    }
    return t('error.ai.insufficientCredits');
  }
  if (message.includes('SUBSCRIPTION_REQUIRED')) {
    return t('error.ai.subscriptionRequired');
  }
  if (message.includes('FEATURE_LOCKED')) {
    return t('error.ai.featureLocked');
  }
  if (message.includes('AUTHENTICATION_REQUIRED')) {
    return t('error.ai.authenticationRequired');
  }
  if (message.includes('LICENSE_STATUS_PENDING')) {
    return t('error.ai.licenseStatusPending');
  }
  if (message.includes('STREAM_ABORTED') || message === 'AbortError') {
    return t('error.ai.streamAborted');
  }
  if (message.startsWith('ai:apiError:')) {
    const status = message.slice('ai:apiError:'.length).split(':')[0]?.trim() ?? '';
    if (status.startsWith('401')) {
      return t('error.ai.unauthorized');
    }
    return t('error.ai.apiError', { status });
  }
  if (message.startsWith('ai:streamRead:')) return t('error.ai.streamRead');
  if (message.includes('RATE_LIMIT_EXCEEDED')) return t('error.ai.rateLimited');
  if (message === 'An internal error occurred') return t('error.ai.platformInternal');
  if (/model not exist|model_not_found|invalid model|unknown model|model does not exist/i.test(message)) {
    return t('error.ai.modelUnavailable');
  }
  if (
    message.startsWith('LLM request failed')
    || message.includes('Service stream failed')
    || message.includes('Platform LLM')
  ) {
    return t('error.ai.generationFailed', { message: message.slice(0, 180) });
  }

  if (message.includes('workspace root not set')) {
    return t('error.agent.workspaceRoot');
  }
  if (message.includes('Permission denied') || message.startsWith('permission denied:')) {
    return t('error.agent.permissionDenied');
  }
  if (message.startsWith('agent:')) {
    return message.slice('agent:'.length).trim() || t('error.unknown');
  }
  if (message.startsWith('Agent reached maximum steps')) {
    const match = message.match(/\((\d+)\)/);
    const max = match?.[1] ?? '';
    return max ? t('error.agent.maxSteps', { max }) : t('error.agent.maxStepsUnknown');
  }

  if (message.startsWith('secrets:keychainAccess:')) return t('error.secrets.keychainAccess');
  if (message.startsWith('secrets:keychainWrite:')) return t('error.secrets.keychainWrite');
  if (message === 'secrets:keychainVerify' || message.startsWith('secrets:keychainVerifyRead:')) {
    return t('error.secrets.keychainVerify');
  }
  if (message.startsWith('secrets:keychainDelete:')) return t('error.secrets.keychainDelete');
  if (message.startsWith('secrets:legacyDelete:')) return t('error.secrets.legacyDelete');

  if (message && message.length <= 240 && !message.includes('\n')) {
    return message;
  }
  return t('error.unknown');
}

export function getAppErrorCode(raw: unknown): string | null {
  const message = raw instanceof Error ? raw.message : String(raw ?? '');
  if (message.includes('LOGIN_REQUIRED_FOR_LLM')) return 'LOGIN_REQUIRED_FOR_LLM';
  if (message.includes('ANONYMOUS_DAYS_EXHAUSTED')) return 'ANONYMOUS_DAYS_EXHAUSTED';
  if (message.includes('ANONYMOUS_DAILY_QUOTA_EXHAUSTED')) return 'ANONYMOUS_DAILY_QUOTA_EXHAUSTED';
  if (message.includes('REGISTERED_FREE_DAYS_EXHAUSTED')) return 'REGISTERED_FREE_DAYS_EXHAUSTED';
  if (message.includes('FREE_DAILY_QUOTA_EXHAUSTED')) return 'FREE_DAILY_QUOTA_EXHAUSTED';
  if (
    message.includes('INSUFFICIENT_CREDITS')
    || message.includes('Service invoke failed (402)')
    || message.includes('Service stream failed (402)')
    || /HTTP 402/.test(message)
  ) {
    if (
      message.includes('Required reserve')
      || /available:\s*[1-9]/.test(message)
      || /available".*?:.*?[1-9]/.test(message)
    ) {
      return 'CONTEXT_TOO_LARGE_FOR_CREDITS';
    }
    return 'INSUFFICIENT_CREDITS';
  }
  if (message.includes('AUTHENTICATION_REQUIRED')) return 'AUTHENTICATION_REQUIRED';
  if (message.includes('SUBSCRIPTION_REQUIRED')) return 'SUBSCRIPTION_REQUIRED';
  if (message.startsWith('ai:noApiKey:')) return 'NO_API_KEY';
  return null;
}

export function isLoginRequiredError(raw: unknown): boolean {
  const code = getAppErrorCode(raw);
  return (
    code === 'INSUFFICIENT_CREDITS' ||
    code === 'LOGIN_REQUIRED_FOR_LLM' ||
    code === 'ANONYMOUS_DAYS_EXHAUSTED' ||
    code === 'ANONYMOUS_DAILY_QUOTA_EXHAUSTED' ||
    code === 'FREE_DAILY_QUOTA_EXHAUSTED' ||
    code === 'REGISTERED_FREE_DAYS_EXHAUSTED' ||
    code === 'SUBSCRIPTION_REQUIRED' ||
    code === 'AUTHENTICATION_REQUIRED'
  );
}
