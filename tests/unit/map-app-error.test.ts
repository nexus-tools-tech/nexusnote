import { describe, expect, it } from 'vitest';
import { mapAppError, getAppErrorCode, isLoginRequiredError } from '../../apps/desktop/src/lib/errors/mapAppError';

describe('mapAppError', () => {
  it('maps retired DeepSeek model errors', () => {
    const mapped = mapAppError(new Error('Model Not Exist'));
    expect(mapped).toMatch(/modelUnavailable|DeepSeek|模型/);
  });

  it('maps production-sanitized platform internals', () => {
    const mapped = mapAppError(new Error('An internal error occurred'));
    expect(mapped).toMatch(/platformInternal|internal error|内部/);
  });

  it('keeps already-localized inline toasts', () => {
    expect(mapAppError('没有可插入的内容。')).toBe('没有可插入的内容。');
  });

  it('maps DeepSeek provider out-of-credit separately from user credits', () => {
    const mapped = mapAppError(new Error('Insufficient Balance'));
    expect(mapped).toMatch(/providerInsufficientBalance|DeepSeek|供应商|余额/);
    expect(mapAppError(new Error('INSUFFICIENT_CREDITS'))).not.toBe(mapped);
  });

  it('maps credit and rate-limit codes', () => {
    expect(mapAppError(new Error('INSUFFICIENT_CREDITS'))).toMatch(/insufficientCredits|额度|credits/i);
    expect(mapAppError(new Error('RATE_LIMIT_EXCEEDED'))).toMatch(/rateLimited|频繁|Too many/i);
  });

  it('maps reserve credit exhaustion to context too large message when balance > 0', () => {
    const err = new Error('Service stream failed (402): INSUFFICIENT_CREDITS: Required reserve: 78, available: 73');
    expect(mapAppError(err)).toMatch(/contextTooLargeForCredits|单次请求上下文过长|context for this request is too large/i);
  });

  it('maps HTTP 401 unauthorized to specific API key message', () => {
    const mapped = mapAppError(new Error('ai:apiError: 401 Unauthorized: invalid key'));
    expect(mapped).toMatch(/unauthorized|401|API Key|认证/i);
  });

  it('maps anonymous and registered free daily quota and days limit errors', () => {
    expect(mapAppError(new Error('Service stream failed (402): LOGIN_REQUIRED_FOR_LLM'))).toMatch(/loginRequiredForLlm|登录|sign in/i);
    expect(mapAppError(new Error('Service stream failed (402): ANONYMOUS_DAYS_EXHAUSTED'))).toMatch(/anonymousDaysExhausted|免登录|天数|expired/i);
    expect(mapAppError(new Error('Service stream failed (402): ANONYMOUS_DAILY_QUOTA_EXHAUSTED'))).toMatch(/anonymousDailyQuotaExhausted|今日|额度|quota/i);
    expect(mapAppError(new Error('Service stream failed (402): REGISTERED_FREE_DAYS_EXHAUSTED'))).toMatch(/registeredFreeDaysExhausted|免费体验|用完|exhausted/i);
    expect(mapAppError(new Error('Service stream failed (402): FREE_DAILY_QUOTA_EXHAUSTED'))).toMatch(/freeDailyQuotaExhausted|今日免费额度|重置|resets/i);
  });
  it('correctly classifies error codes for login action', () => {
    expect(getAppErrorCode(new Error('INSUFFICIENT_CREDITS'))).toBe('INSUFFICIENT_CREDITS');
    expect(isLoginRequiredError(new Error('INSUFFICIENT_CREDITS'))).toBe(true);
    expect(isLoginRequiredError(new Error('Service stream failed (402): INSUFFICIENT_CREDITS'))).toBe(true);
    expect(isLoginRequiredError(new Error('LOGIN_REQUIRED_FOR_LLM'))).toBe(true);
    expect(isLoginRequiredError(new Error('ANONYMOUS_DAYS_EXHAUSTED'))).toBe(true);
    expect(isLoginRequiredError(new Error('ANONYMOUS_DAILY_QUOTA_EXHAUSTED'))).toBe(true);
    expect(isLoginRequiredError(new Error('FREE_DAILY_QUOTA_EXHAUSTED'))).toBe(true);
    expect(isLoginRequiredError(new Error('SUBSCRIPTION_REQUIRED'))).toBe(true);
    expect(isLoginRequiredError(new Error('ai:noApiKey:openai'))).toBe(false);
  });
});