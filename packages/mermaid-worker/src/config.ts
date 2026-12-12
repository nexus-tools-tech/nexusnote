/**
 * Shared Mermaid initialization — aligned with VS Code / Cursor markdown preview.
 *
 * VS Code mermaid-markdown-features only sets startOnLoad + theme/themeVariables
 * from VsCodeMermaidThemeTracker (theme: 'base', workbench-derived variables).
 */

import type { MermaidConfig } from 'mermaid';
import {
  computeStaticMermaidThemeVariables,
  computeVsCodeMermaidThemeVariables,
} from './vscode-theme';

export type MermaidThemeName = 'default' | 'dark';

/**
 * Bump when the render pipeline changes so stale SVG (e.g. from the worker
 * path) is not reused from the persistent render cache.
 */
export const MERMAID_RENDER_CACHE_EPOCH = 3;

export function mermaidRenderCacheKey(contentHash: string): string {
  return `${contentHash}_v${MERMAID_RENDER_CACHE_EPOCH}`;
}

/** CSS-safe id for mermaid.render() — never use the cache key (may contain invalid chars). */
export function mermaidDomRenderId(contentHash: string): string {
  return `mermaid-${contentHash}`;
}

/** Map editor color scheme / theme id → light vs dark Mermaid palette. */
export function resolveMermaidTheme(schemeOrTheme: string): MermaidThemeName {
  if (schemeOrTheme === 'dark') return 'dark';
  if (schemeOrTheme === 'light' || schemeOrTheme === 'default') return 'default';
  return schemeOrTheme.includes('dark') ? 'dark' : 'default';
}

/** Build full `mermaid.initialize()` options for the given theme. */
export function buildMermaidConfig(theme: MermaidThemeName): MermaidConfig {
  const isDark = theme === 'dark';
  return {
    startOnLoad: false,
    theme: 'base',
    themeVariables: computeVsCodeMermaidThemeVariables(isDark),
  };
}

/**
 * Deterministic render config — static palette only.
 * Used by mermaid-host so packaged (asset:// / WebView2) and dev preview match exactly.
 */
export function buildMermaidRenderConfig(theme: MermaidThemeName): MermaidConfig {
  const isDark = theme === 'dark';
  return {
    startOnLoad: false,
    theme: 'base',
    themeVariables: computeStaticMermaidThemeVariables(isDark),
  };
}
