import { describe, it, expect } from 'vitest';
import type {
  Commands,
  ExportTarget,
  FilePayload,
  SaveResult,
  ConflictInfo,
  DirEntry,
  SearchHit,
  RenderOpts,
  SnapshotSummary,
  SnapshotDetail,
  LogEntry,
} from '../src/commands';

describe('ExportTarget type values', () => {
  it('should accept "html" as a valid ExportTarget', () => {
    const target: ExportTarget = 'html';
    expect(target).toBe('html');
  });

  it('should accept "pdf" as a valid ExportTarget', () => {
    const target: ExportTarget = 'pdf';
    expect(target).toBe('pdf');
  });

  it('should accept "docx" as a valid ExportTarget', () => {
    const target: ExportTarget = 'docx';
    expect(target).toBe('docx');
  });

  it('should accept "latex" as a valid ExportTarget', () => {
    const target: ExportTarget = 'latex';
    expect(target).toBe('latex');
  });

  it('should have exactly 4 export targets', () => {
    const targets: ExportTarget[] = ['html', 'pdf', 'docx', 'latex'];
    expect(targets).toHaveLength(4);
  });
});

describe('Commands interface (type-level consistency)', () => {
  it('should have the correct command names as keys', () => {
    // This is a structural check - we verify the interface shape at type level
    // by constructing a partial mock that aligns with the Commands interface
    const mockCommands: Pick<Commands, 'open_file' | 'save_file' | 'search'> = {
      open_file: async ({ path }: { path: string }) => ({
        path,
        content: '',
        hash: '0000000000000000',
        mtime: Date.now(),
      }),
      save_file: async ({
        path,
        content,
        baseHash,
      }: {
        path: string;
        content: string;
        baseHash: string;
      }) => ({
        ok: true,
        newHash: '1111111111111111',
      }),
      search: async ({ query, limit }: { query: string; limit: number }) => [],
    };

    expect(mockCommands.open_file).toBeInstanceOf(Function);
    expect(mockCommands.save_file).toBeInstanceOf(Function);
    expect(mockCommands.search).toBeInstanceOf(Function);
  });

  it('should handle SaveResult with conflict', () => {
    const conflictResult: SaveResult = {
      ok: false,
      newHash: '',
      conflict: {
        externalHash: 'abc123',
        externalMtime: 1700000000000,
      },
    };
    expect(conflictResult.ok).toBe(false);
    expect(conflictResult.conflict?.externalHash).toBe('abc123');
    expect(conflictResult.conflict?.externalMtime).toBeGreaterThan(0);
  });

  it('should create valid snapshot types', () => {
    const summary: SnapshotSummary = {
      id: 1,
      path: '/test.md',
      content_hash: 'abc123',
      size_bytes: 1024,
      created_at: '2024-01-01T00:00:00Z',
      label: 'test snapshot',
    };
    expect(summary.id).toBe(1);
    expect(summary.path).toBe('/test.md');

    const detail: SnapshotDetail = {
      ...summary,
      content: '# Hello',
    };
    expect(detail.content).toBe('# Hello');
  });

  it('should create a valid LogEntry structure', () => {
    const entry: LogEntry = {
      level: 'info',
      message: 'test message',
      module: 'TestModule',
      timestamp: '2024-01-01T00:00:00Z',
    };
    expect(entry.level).toBe('info');
    expect(entry.module).toBe('TestModule');
  });
});
