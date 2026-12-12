import { describe, it, expect } from 'vitest';
import {
  canTurnInto,
  turnIntoTargets,
  headingLevelOf,
  cycleHeadingLevel,
  ALL_TARGETS,
  LEAF_TARGETS,
  type BlockInfo,
} from '@nexus-note/nexus-engine';

const emptyPara: BlockInfo = { kind: 'paragraph', empty: true };
const textPara: BlockInfo = { kind: 'paragraph', empty: false };
const h2: BlockInfo = { kind: 'heading', level: 2 };
const bullet: BlockInfo = { kind: 'bulletList' };
const ordered: BlockInfo = { kind: 'orderedList' };
const task: BlockInfo = { kind: 'taskList', checked: false };
const table: BlockInfo = { kind: 'table', inTable: true };
const code: BlockInfo = { kind: 'codeBlock', lang: 'ts' };
const math: BlockInfo = { kind: 'mathBlock', lang: 'LaTeX' };
const quote: BlockInfo = { kind: 'blockquote' };
const hr: BlockInfo = { kind: 'hr' };
const image: BlockInfo = { kind: 'imageBlock' };
const html: BlockInfo = { kind: 'htmlBlock' };

describe('canTurnInto (MarkText parity)', () => {
  it('empty paragraph opens every target', () => {
    for (const target of ALL_TARGETS) {
      expect(canTurnInto(emptyPara, target), target).toBe(true);
    }
    expect(turnIntoTargets(emptyPara)).toEqual(ALL_TARGETS);
  });

  it('non-empty paragraph allows leaf targets only', () => {
    for (const target of LEAF_TARGETS) {
      expect(canTurnInto(textPara, target), target).toBe(true);
    }
    for (const target of ['divider', 'code', 'table', 'math', 'image', 'mermaid'] as const) {
      expect(canTurnInto(textPara, target), target).toBe(false);
    }
    expect(turnIntoTargets(textPara)).toEqual(LEAF_TARGETS);
  });

  it('heading allows paragraph + headings only', () => {
    expect(canTurnInto(h2, 'paragraph')).toBe(true);
    expect(canTurnInto(h2, 'h1')).toBe(true);
    expect(canTurnInto(h2, 'h6')).toBe(true);
    expect(canTurnInto(h2, 'quote')).toBe(false);
    expect(canTurnInto(h2, 'bullet')).toBe(false);
    expect(canTurnInto(h2, 'table')).toBe(false);
    expect(turnIntoTargets(h2)).toEqual(['paragraph', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
  });

  it('lists convert only between list kinds', () => {
    for (const list of [bullet, ordered, task]) {
      expect(canTurnInto(list, 'bullet')).toBe(true);
      expect(canTurnInto(list, 'ordered')).toBe(true);
      expect(canTurnInto(list, 'task')).toBe(true);
      expect(canTurnInto(list, 'paragraph')).toBe(false);
      expect(canTurnInto(list, 'h1')).toBe(false);
      expect(canTurnInto(list, 'quote')).toBe(false);
      expect(turnIntoTargets(list)).toEqual(['bullet', 'ordered', 'task']);
    }
  });

  it('whole blocks have no Turn-Into submenu', () => {
    for (const info of [table, code, math, quote, hr, image, html]) {
      for (const target of ALL_TARGETS) {
        expect(canTurnInto(info, target), `${info.kind}→${target}`).toBe(false);
      }
      expect(turnIntoTargets(info)).toEqual([]);
    }
  });

  it('mermaid is empty-paragraph-only (diagram parity)', () => {
    expect(canTurnInto(emptyPara, 'mermaid')).toBe(true);
    expect(turnIntoTargets(emptyPara)).toContain('mermaid');
    expect(canTurnInto(h2, 'mermaid')).toBe(false);
    expect(canTurnInto(bullet, 'mermaid')).toBe(false);
    expect(turnIntoTargets(h2)).not.toContain('mermaid');
    expect(headingLevelOf('mermaid')).toBeNull();
  });

  it('null info converts nothing', () => {
    expect(canTurnInto(null, 'paragraph')).toBe(false);
    expect(turnIntoTargets(null)).toEqual([]);
    expect(turnIntoTargets(undefined)).toEqual([]);
  });
});

describe('headingLevelOf / cycleHeadingLevel (MarkText _changeHeadingLevel)', () => {
  it('parses h1..h6', () => {
    expect(headingLevelOf('h1')).toBe(1);
    expect(headingLevelOf('h6')).toBe(6);
    expect(headingLevelOf('paragraph')).toBeNull();
    expect(headingLevelOf('quote')).toBeNull();
  });

  it('upgrade: paragraph→6, else level-1, h1 stays', () => {
    expect(cycleHeadingLevel(0, 'upgrade')).toBe(6);
    expect(cycleHeadingLevel(3, 'upgrade')).toBe(2);
    expect(cycleHeadingLevel(1, 'upgrade')).toBeNull();
  });

  it('degrade: 6→paragraph(0), paragraph stays, else level+1', () => {
    expect(cycleHeadingLevel(6, 'degrade')).toBe(0);
    expect(cycleHeadingLevel(0, 'degrade')).toBeNull();
    expect(cycleHeadingLevel(2, 'degrade')).toBe(3);
  });
});
