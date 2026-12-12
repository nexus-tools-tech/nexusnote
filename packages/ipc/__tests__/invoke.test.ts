import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockTauriInvoke = vi.fn();
const mockJournalError = vi.fn();
const mockLogError = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockTauriInvoke(...args),
}));

vi.mock('@nexus-note/logger', () => ({
  getLogger: () => ({
    debug: vi.fn(),
    error: mockLogError,
  }),
  journalError: (...args: unknown[]) => mockJournalError(...args),
  errorFields: (err: unknown) =>
    err instanceof Error
      ? { error: err.message, errorName: err.name }
      : { error: String(err) },
  safePathFields: (data: Record<string, unknown>) => data,
}));

describe('invoke (mock mode)', () => {
  beforeEach(() => {
    vi.resetModules();
    mockTauriInvoke.mockReset();
    mockJournalError.mockReset();
    mockLogError.mockReset();
    if (typeof globalThis.window !== 'undefined') {
      delete (globalThis.window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('returns mock data for known commands', async () => {
    const { invoke } = await import('../src/invoke');
    const result = await invoke<{ path: string }>('open_document', { path: '/mock/test.md' });
    expect(result.path).toBe('/mock/test.md');
  });

  it('throws for unknown mock commands', async () => {
    const { invoke } = await import('../src/invoke');
    await expect(invoke('unknown_command_xyz')).rejects.toThrow(
      'Unknown IPC command (mock mode): unknown_command_xyz',
    );
    expect(mockLogError).toHaveBeenCalled();
  });

  it('supports render cache in mock mode', async () => {
    const { invoke } = await import('../src/invoke');
    const miss = await invoke<string | null>('get_render_cache', {
      domain: 'code',
      hash: 'abc',
    });
    expect(miss).toBeNull();
    await invoke('set_render_cache', { domain: 'code', hash: 'abc', html: '<span>x</span>' });
    const hit = await invoke<string | null>('get_render_cache', { domain: 'code', hash: 'abc' });
    expect(hit).toBe('<span>x</span>');
  });
});

describe('invoke (tauri mode)', () => {
  beforeEach(() => {
    vi.resetModules();
    mockTauriInvoke.mockReset();
    mockJournalError.mockReset();
    mockLogError.mockReset();
    (globalThis as typeof globalThis & { window: Window }).window = {
      __TAURI_INTERNALS__: {},
    } as Window & { __TAURI_INTERNALS__: Record<string, unknown> };
  });

  it('logs and journals critical IPC failures', async () => {
    mockTauriInvoke.mockRejectedValue(new Error('disk read failed'));
    const { invoke } = await import('../src/invoke');

    await expect(invoke('open_document', { path: '/a.md' })).rejects.toThrow('disk read failed');

    expect(mockLogError).toHaveBeenCalledWith(
      'IPC command failed',
      expect.objectContaining({ cmd: 'open_document', error: 'disk read failed' }),
    );
    expect(mockJournalError).toHaveBeenCalledWith(
      'ipc.failed',
      expect.objectContaining({ cmd: 'open_document', error: 'disk read failed', path: '/a.md' }),
    );
  });

  it('does not journal failures for non-critical commands', async () => {
    mockTauriInvoke.mockRejectedValue(new Error('unwatch failed'));
    const { invoke } = await import('../src/invoke');

    await expect(invoke('unwatch_path', { path: '/a.md' })).rejects.toThrow('unwatch failed');

    expect(mockLogError).toHaveBeenCalled();
    expect(mockJournalError).not.toHaveBeenCalled();
  });
});
