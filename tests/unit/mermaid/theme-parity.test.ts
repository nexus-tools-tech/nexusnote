import { describe, it, expect } from 'vitest';
import { sanitizeMermaidSvg } from '@nexus-note/sanitize';
import { buildMermaidConfig, buildMermaidRenderConfig, resolveMermaidTheme } from '@nexus-note/mermaid-worker/config';
import {
  computeStaticMermaidThemeVariables,
  computeVsCodeMermaidThemeVariables,
} from '@nexus-note/mermaid-worker/vscode-theme';

const MERMAID_STYLE_SNIPPET = '.node rect{fill:#f3f3f3}.cluster rect{fill:#ffffff}';

const sampleMermaidSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<style>${MERMAID_STYLE_SNIPPET}</style>
<g class="cluster"><rect class="outer" x="0" y="0" width="50" height="50"/></g>
<g class="node default"><rect class="basic" x="10" y="10" width="30" height="20"/></g>
</svg>`;

describe('mermaid VS Code config', () => {
  it('uses base theme with VS Code-style grey palette (not default yellow/lavender)', () => {
    const cfg = buildMermaidConfig('default');
    expect(cfg.theme).toBe('base');
    expect(cfg.startOnLoad).toBe(false);
    const vars = cfg.themeVariables as Record<string, string>;
    expect(vars.mainBkg?.toLowerCase()).not.toMatch(/ececff|ffffde/);
    expect(vars.mainBkg?.toLowerCase()).toMatch(/f3f3f3/);
    expect(vars.edgeLabelBackground?.toLowerCase()).toMatch(/fff/);
  });

  it('render config uses static palette for dev/release parity', () => {
    const cfg = buildMermaidRenderConfig('default');
    const vars = cfg.themeVariables as Record<string, string>;
    expect(vars.mainBkg?.toLowerCase()).toBe('#f3f3f3');
    expect(vars).toEqual(computeStaticMermaidThemeVariables(false));
  });

  it('uses subtle chart-line connectors, not foreground black', () => {
    const vars = computeVsCodeMermaidThemeVariables(false) as Record<string, string>;
    expect(vars.lineColor?.toLowerCase()).toMatch(/ccc|c8c8c8|d4d4d4/);
    expect(vars.lineColor?.toLowerCase()).not.toBe('#1e1e1e');
    expect(vars.fontSize).toBe('13px');
  });

  it('maps editor schemes to light/dark palettes', () => {
    expect(resolveMermaidTheme('vscode-light')).toBe('default');
    expect(resolveMermaidTheme('vscode-dark')).toBe('dark');
    expect(resolveMermaidTheme('dark')).toBe('dark');
  });

  it('dark palette uses dark editor backgrounds', () => {
    const vars = computeVsCodeMermaidThemeVariables(true);
    expect(vars.darkMode).toBe(true);
    expect(String(vars.background).toLowerCase()).toMatch(/1e1e1e/);
  });
});

describe('sanitizeMermaidSvg', () => {
  it('preserves embedded theme CSS in style tags', () => {
    const result = sanitizeMermaidSvg(sampleMermaidSvg);
    expect(result).toContain('<style>');
    expect(result).toContain(MERMAID_STYLE_SNIPPET);
  });

  it('preserves mermaid structural classes on groups and rects', () => {
    const result = sanitizeMermaidSvg(sampleMermaidSvg);
    expect(result).toContain('class="cluster"');
    expect(result).toContain('class="node default"');
  });
});
