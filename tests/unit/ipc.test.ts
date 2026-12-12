import { describe, it, expect } from 'vitest';
import { invoke, isMockMode } from '@nexus-note/ipc';

describe('IPC invoke', () => {
  it('should return mock data for open_file in browser mode', async () => {
    const result = await invoke<{ path: string; content: string }>('open_file', {
      path: '/test.md',
    });
    expect(result).toBeDefined();
    expect(result.path).toBe('/test.md');
    expect(typeof result.content).toBe('string');
    expect(typeof result.hash).toBe('string');
  });

  it('should return mock data for read_dir in browser mode', async () => {
    const result = await invoke<{ name: string; path: string; isDir: boolean }[]>('read_dir', {
      path: '/mock',
    });
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0].name).toBeDefined();
      expect(result[0].path).toBeDefined();
      expect(typeof result[0].isDir).toBe('boolean');
    }
  });

  it('should return mock data for search in browser mode', async () => {
    const result = await invoke<{ path: string; snippet: string; score: number }[]>('search', {
      query: 'test',
      limit: 10,
    });
    expect(Array.isArray(result)).toBe(true);
  });

  it('should save and retrieve mock files', async () => {
    const path = '/test-save.md';
    const content = '# Test Content';

    // Save
    await invoke('save_file', { path, content, baseHash: '0000000000000000' });

    // Open and verify
    const result = await invoke<{ content: string }>('open_file', { path });
    expect(result.content).toBe(content);
  });

  it('isMockMode should return boolean', () => {
    expect(typeof isMockMode()).toBe('boolean');
  });
});
