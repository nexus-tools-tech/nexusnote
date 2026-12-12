/**
 * Theme token interface — the canonical representation of a visual theme.
 * Output is pure CSS variables; no Tailwind class strings.
 */
export interface ThemeTokens {
  id: string;
  name: string;
  nameZh: string;
  isDark: boolean;
  font: {
    cjk: string;
    latin: string;
    mono: string;
  };
  scale: {
    h1: number;
    h2: number;
    h3: number;
    body: number;
    lineHeight: number;
  };
  layout: {
    maxWidth: string;
    paragraphSpacing: string;
  };
  color: {
    bg: string;
    fg: string;
    accent: string;
    codeBg: string;
    selection: string;
    sidebarBg: string;
    sidebarFg: string;
    border: string;
    mathBg: string;
  };
  cjk: {
    punctuationKerning: boolean;
    latinSpacing: boolean;
  };
  customCss?: string;
}
