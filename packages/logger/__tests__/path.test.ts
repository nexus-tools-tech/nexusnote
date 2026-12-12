import { describe, it, expect, beforeEach } from 'vitest';
import {
  safePath,
  safePathFields,
  attachFileNameFromPaths,
  setLogPathContext,
  getLogPathContext,
} from '../src/path';

describe('safePath', () => {
  beforeEach(() => {
    setLogPathContext({});
  });

  it('replaces home dir with tilde', () => {
    setLogPathContext({ homeDir: 'C:/Users/alice' });
    expect(safePath('C:/Users/alice/docs/note.md')).toBe('~/docs/note.md');
  });

  it('returns workspace-relative path when root set', () => {
    setLogPathContext({
      homeDir: 'C:/Users/alice',
      workspaceRoot: 'C:/Users/alice/projects/ws',
    });
    expect(safePath('C:/Users/alice/projects/ws/docs/a.md')).toBe('docs/a.md');
  });

  it('getLogPathContext returns copy', () => {
    setLogPathContext({ homeDir: '/home/u' });
    const ctx = getLogPathContext();
    expect(ctx.homeDir).toBe('/home/u');
  });

  it('safePathFields adds fileName from path key', () => {
    setLogPathContext({ homeDir: 'C:/Users/alice' });
    const out = safePathFields({ path: 'C:/Users/alice/docs/note.md' });
    expect(out.path).toBe('~/docs/note.md');
    expect(out.fileName).toBe('note.md');
  });

  it('attachFileNameFromPaths adds basename from first path field', () => {
    const out = attachFileNameFromPaths({ filePath: 'folder/sub/report.pdf' });
    expect(out.fileName).toBe('report.pdf');
  });
});
