import { describe, it, expect } from 'vitest';
import { serializeError, errorFields } from '../src/error-serialize';

describe('serializeError', () => {
  it('serializes Error with stack', () => {
    const err = new Error('boom');
    const s = serializeError(err);
    expect(s.message).toBe('boom');
    expect(s.name).toBe('Error');
    expect(s.stack).toBeTruthy();
  });

  it('serializes string', () => {
    expect(serializeError('oops').message).toBe('oops');
  });

  it('serializes Tauri-like object', () => {
    const s = serializeError({ message: 'ipc fail', name: 'InvokeError' });
    expect(s.message).toBe('ipc fail');
    expect(s.name).toBe('InvokeError');
  });

  it('errorFields flattens for log data', () => {
    const fields = errorFields(new Error('x'));
    expect(fields.error).toBe('x');
    expect(fields.errorName).toBe('Error');
  });
});
