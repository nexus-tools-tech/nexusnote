/**
 * Document accent variants — combined registry for both light and dark workbenches.
 */

import type { DocumentAccent, DocumentAccentTheme } from '../workbench-tokens';
import { lightDocumentAccents } from './vscode-light';
import { darkDocumentAccents } from './vscode-dark';

/** All light document accent variants. */
export { lightDocumentAccents } from './vscode-light';
/** All dark document accent variants. */
export { darkDocumentAccents } from './vscode-dark';

/** Combined accent registry (light + dark, keyed by ID). */
export const ALL_DOCUMENT_ACCENTS: Record<
  DocumentAccent,
  { light: DocumentAccentTheme; dark: DocumentAccentTheme }
> = {
  default: {
    light: lightDocumentAccents[0],
    dark: darkDocumentAccents[0],
  },
  warm: {
    light: lightDocumentAccents[1],
    dark: darkDocumentAccents[1],
  },
  nord: {
    light: lightDocumentAccents[2],
    dark: darkDocumentAccents[2],
  },
  solarized: {
    light: lightDocumentAccents[3],
    dark: darkDocumentAccents[3],
  },
};

/** Get the document accent theme for a given color scheme and accent. */
export function getDocumentAccentTheme(
  scheme: 'light' | 'dark',
  accent: DocumentAccent,
): DocumentAccentTheme {
  return ALL_DOCUMENT_ACCENTS[accent]?.[scheme] ?? ALL_DOCUMENT_ACCENTS.default[scheme];
}
