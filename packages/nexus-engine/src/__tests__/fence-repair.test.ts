import { describe, expect, it } from 'vitest';
import { closeUnclosedFences } from '../fence-repair';

describe('closeUnclosedFences', () => {
  it('leaves balanced fences untouched', () => {
    const body = '# T\n\n```ts\nconst x = 1;\n```\n\nDone\n';
    expect(closeUnclosedFences(body)).toBe(body);
  });

  it('leaves fence-free documents untouched', () => {
    const body = '# T\n\nplain *text*\n';
    expect(closeUnclosedFences(body)).toBe(body);
  });

  it('closes a dangling backtick fence append-only', () => {
    const body = '# T\n\n```js\nconst x = 1;\nmore code\n';
    const fixed = closeUnclosedFences(body);
    expect(fixed.startsWith(body)).toBe(true);
    expect(fixed.trimEnd().endsWith('```')).toBe(true);
  });

  it('closes a dangling tilde fence with tildes', () => {
    const body = 'text\n\n~~~\ncode\n';
    const fixed = closeUnclosedFences(body);
    expect(fixed.startsWith(body)).toBe(true);
    expect(fixed.trimEnd().endsWith('~~~')).toBe(true);
  });

  it('matches the opening fence length for the closer', () => {
    const body = '````markdown\n# nested ```\n';
    const fixed = closeUnclosedFences(body);
    expect(fixed.trimEnd().endsWith('````')).toBe(true);
  });

  it('does not treat a shorter same-char run as a closer', () => {
    // ```` opens; the ```` ```js ```` line inside is content (shorter run),
    // so the block is still open and must be closed with ````.
    const body = '````text\n```js\ncode\n';
    const fixed = closeUnclosedFences(body);
    expect(fixed.trimEnd().endsWith('````')).toBe(true);
  });

  it('does not treat an info-string fence line as a closer', () => {
    const body = '```text\n```js\ncode\n';
    const fixed = closeUnclosedFences(body);
    expect(fixed.trimEnd().endsWith('```')).toBe(true);
    expect(fixed).toContain('```js');
  });
});
