import { describe, expect, it } from 'vitest';
import { parseToolCallArgs, repairJson } from '../../src/transport/json-repair';

describe('repairJson', () => {
  it('returns valid JSON as-is', () => {
    const input = '{"path":"file.md","content":"hello"}';
    expect(JSON.parse(repairJson(input))).toEqual({ path: 'file.md', content: 'hello' });
  });

  it('repairs truncated strings at EOF', () => {
    const input = '{"path": "outline.md", "content": "# Novel\\n\\nChapter 1';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      path: 'outline.md',
      content: '# Novel\n\nChapter 1',
    });
  });

  it('handles strings with escaped quotes', () => {
    const input = '{"path": "story.md", "content": "She said, \\"Wait!\\" and then';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      path: 'story.md',
      content: 'She said, "Wait!" and then',
    });
  });

  it('handles strings with unescaped literal newlines and tabs', () => {
    const input = '{"path": "test.txt", "content": "line1\nline2\tline3';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      path: 'test.txt',
      content: 'line1\nline2\tline3',
    });
  });

  it('handles cut-off after property colon', () => {
    const input = '{"path": "file.md", "content": ';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      path: 'file.md',
      content: '',
    });
  });

  it('handles cut-off after comma', () => {
    const input = '{"path": "file.md", ';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      path: 'file.md',
    });
  });

  it('handles cut-off mid-key name by rewinding to last safe property', () => {
    const input = '{"path": "file.md", "cont';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      path: 'file.md',
    });
  });

  it('handles nested structures cut off inside arrays/objects', () => {
    const input = '{"files": [{"path": "a.md", "content": "text';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      files: [{ path: 'a.md', content: 'text' }],
    });
  });

  it('handles trailing unescaped backslash before cut-off', () => {
    const input = '{"path": "c:\\\\folder\\\\';
    const repaired = repairJson(input);
    expect(JSON.parse(repaired)).toEqual({
      path: 'c:\\folder\\',
    });
  });
});

describe('parseToolCallArgs', () => {
  it('parses valid args directly without repair flag', () => {
    const res = parseToolCallArgs('write_file', '{"path": "a.md", "content": "abc"}');
    expect(res.error).toBeUndefined();
    expect(res.repaired).toBe(false);
    expect(res.args).toEqual({ path: 'a.md', content: 'abc' });
  });

  it('successfully repairs and sets _wasTruncated for truncated write_file args', () => {
    const truncated = '{"path": "outline.md", "content": "# Huge outline text that got cut off';
    const res = parseToolCallArgs('write_file', truncated);
    expect(res.error).toBeUndefined();
    expect(res.repaired).toBe(true);
    expect(res.args.path).toBe('outline.md');
    expect(res.args.content).toBe('# Huge outline text that got cut off');
    expect(res.args._wasTruncated).toBe(true);
  });

  it('returns error when JSON cannot be repaired at all', () => {
    const garbled = '{{{{!!!not-json';
    const res = parseToolCallArgs('write_file', garbled);
    expect(res.error).toBeDefined();
    expect(res.repaired).toBe(false);
    expect(res.args).toEqual({});
  });

  it('handles empty input gracefully', () => {
    const res = parseToolCallArgs('write_file', '');
    expect(res.error).toBeUndefined();
    expect(res.args).toEqual({});
  });
});
