import { describe, it, expect } from 'vitest';
import {
  expandSelectionToFullLines,
  getEditorSelectionInfo,
} from '../../apps/desktop/src/lib/editor/selection-utils';
import type { EditorHandle, MdSelection } from '@nexus-note/nexus-engine';

describe('expandSelectionToFullLines', () => {
  it('includes trailing partial line when selection ends mid-line', () => {
    const md = '| CloudFront | row |\nle) | sniff |\n| tail | end |';
    const line2Start = md.indexOf('le)');
    const expanded = expandSelectionToFullLines(md, line2Start + 2, line2Start + 8);
    expect(expanded.text).toBe('le) | sniff |');
    expect(expanded.from).toBe(line2Start);
    expect(expanded.to).toBe(line2Start + 'le) | sniff |'.length);
  });

  it('spans all touched lines when range crosses lines', () => {
    const md = 'aaa\nbbb\nccc';
    const expanded = expandSelectionToFullLines(md, 1, 7);
    expect(expanded.text).toBe('aaa\nbbb');
    expect(expanded.from).toBe(0);
    expect(expanded.to).toBe(7);
  });
});

describe('getEditorSelectionInfo', () => {
  it('returns handle selection as MdSelection', () => {
    const sel: MdSelection = {
      pmFrom: 4,
      pmTo: 7,
      text: 'BBB',
      markdown: 'BBB',
      startLine: 1,
      endLine: 1,
    };
    const handle = {
      getSelection: () => sel,
    } as Pick<EditorHandle, 'getSelection'> as EditorHandle;
    const info = getEditorSelectionInfo(handle);
    expect(info?.pmFrom).toBe(4);
    expect(info?.pmTo).toBe(7);
    expect(info?.text).toBe('BBB');
  });

  it('returns null for empty caret', () => {
    const handle = {
      getSelection: () => ({
        pmFrom: 3,
        pmTo: 3,
        text: '',
        markdown: '',
        startLine: 1,
        endLine: 1,
      }),
    } as Pick<EditorHandle, 'getSelection'> as EditorHandle;
    expect(getEditorSelectionInfo(handle)).toBeNull();
  });
});
