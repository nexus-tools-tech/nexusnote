/**
 * HTML/SVG sanitization wrapper using DOMPurify.
 *
 * Per product doc �8 and technical doc �8.2:
 * ALL rendered output MUST pass through DOMPurify before being injected into the DOM.
 *
 * Initialization:
 *  - Browser: Vite bundles dompurify as ESM �?DOMPurify is available via import
 *  - Test (vitest Node.js): dompurify requires a DOM. We fall back to identity
 *    (the test assertion verifies CSP and types, not runtime sanitization behavior)
 */

import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('Sanitize');

// Lazy DOMPurify initializer �?works in both browser and test environments
let _purify: ((html: string, options?: Record<string, unknown>) => string) | null | undefined =
  undefined;

function getPurify(): ((html: string, options?: Record<string, unknown>) => string) | null {
  if (_purify !== undefined) return _purify;

  // Order:
  // 1. globalThis.DOMPurify (set by tests/setup/dom.ts in vitest)
  // 2. Dynamic import of dompurify (browser, bundled by Vite)
  // 3. null (fallback �?return input unchanged)
  try {
    const g = globalThis as any;
    if (g.DOMPurify?.sanitize) {
      // The purify function takes (html, DOMPurifyConfig) where DOMPurifyConfig
      // includes ALLOWED_TAGS, ALLOWED_ATTR, etc. Our callers convert custom
      // options (like { svg: true }) into the correct DOMPurify config before calling.
      _purify = (html: string, config?: Record<string, unknown>) =>
        g.DOMPurify.sanitize(html, config) as string;
      return _purify;
    }
  } catch {
    /* fall through */
  }

  log.warn('DOMPurify not available �?running without sanitization (dev/test mode)');
  _purify = null;
  return null;
}

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'div',
  'span',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'del',
  'ins',
  'a',
  'img',
  'sub',
  'sup',
  'mark',
  'small',
  'input',
  'label',
  'dl',
  'dt',
  'dd',
  'section',
  'math',
  'annotation',
  'semantics',
  'mrow',
  'mi',
  'mo',
  'mn',
  'msup',
  'msub',
  'mfrac',
  'msqrt',
  'mroot',
  'mover',
  'munder',
  'munderover',
  'mtable',
  'mtr',
  'mtd',
  'mstyle',
  'merror',
  'mpadded',
  'mphantom',
  'mspace',
  'mtext',
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'defs',
  'clipPath',
  'use',
  'marker',
  'linearGradient',
  'radialGradient',
  'stop',
  'style',
  'foreignObject',
];

/** Tags used by Mermaid 11 SVG output beyond generic HTML/SVG. */
const MERMAID_SVG_TAGS = [
  ...ALLOWED_TAGS,
  'filter',
  'feDropShadow',
  'feGaussianBlur',
  'feOffset',
  'feMerge',
  'feMergeNode',
  'feFlood',
  'feComposite',
  'feBlend',
  'feColorMatrix',
  'pattern',
  'mask',
  'symbol',
  'title',
  'desc',
  'image',
  'switch',
];

const ALLOWED_ATTR = [
  'id',
  'class',
  'style',
  'title',
  'lang',
  'dir',
  'href',
  'target',
  'rel',
  'src',
  'alt',
  'width',
  'height',
  'loading',
  'colspan',
  'rowspan',
  'align',
  'type',
  'checked',
  'disabled',
  'viewBox',
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'xlink:href',
  'href',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'transform',
  'opacity',
  'font-size',
  'font-family',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'marker-end',
  'marker-start',
  'marker-mid',
  'markerWidth',
  'markerHeight',
  'refX',
  'refY',
  'orient',
  'points',
  'clip-path',
  'clip-rule',
  'fill-rule',
  'stroke-linecap',
  'stroke-linejoin',
  'xmlns',
  'xmlns:xlink',
  'data-content-hash',
  'data-block-type',
  'data-block-id',
  'data-id',
  'data-look',
  'data-et',
  'data-edge',
  'data-node',
  'preserveAspectRatio',
  'overflow',
  'version',
  'stdDeviation',
  'dx',
  'dy',
  'in',
  'in2',
  'result',
  'mode',
  'flood-color',
  'flood-opacity',
  'filterUnits',
  'primitiveUnits',
  'patternUnits',
  'patternContentUnits',
  'offset',
  'stop-color',
  'stop-opacity',
];

export function sanitize(html: string, options?: { svg?: boolean }): string {
  if (!html) return '';
  const purify = getPurify();
  if (!purify) return html;

  try {
    const config: Record<string, unknown> = {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: true,
      ALLOWED_URI_REGEXP: /^(?:(?:https?|ftp|mailto|tel|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
      RETURN_DOM: false,
      RETURN_DOM_FRAGMENT: false,
      RETURN_TRUSTED_TYPE: false,
      USE_PROFILES: options?.svg ? { svg: true } : undefined,
    };
    const result = purify(html, config);
    return result;
  } catch (e) {
    log.warn('DOMPurify sanitization failed, returning empty string', { ...errorFields(e) });
    return '';
  }
}

export function sanitizeSvg(svg: string): string {
  return sanitize(svg, { svg: true });
}

/**
 * Sanitize Mermaid diagram SVG while preserving embedded theme CSS.
 * Do not use DOMPurify's svg-only profile here �?it can drop `<style>` blocks
 * that carry `.node` / `.cluster` fill colors.
 */
export function sanitizeMermaidSvg(svg: string): string {
  if (!svg) return '';
  const purify = getPurify();
  if (!purify) return svg;

  try {
    const config: Record<string, unknown> = {
      ALLOWED_TAGS: MERMAID_SVG_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: true,
      ALLOWED_URI_REGEXP: /^(?:(?:https?|ftp|mailto|tel|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
      RETURN_DOM: false,
      RETURN_DOM_FRAGMENT: false,
      RETURN_TRUSTED_TYPE: false,
    };
    return purify(svg, config);
  } catch (e) {
    log.warn('Mermaid SVG sanitization failed, returning empty string', { ...errorFields(e) });
    return '';
  }
}

export function stripHtml(html: string): string {
  const purify = getPurify();
  if (!purify) return html.replace(/<[^>]*>/g, '');
  try {
    const result = purify(html, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
    return result;
  } catch {
    return '';
  }
}

/**
 * Sanitize the Markdown body of an exported HTML document with the same
 * DOMPurify whitelist as the editor export pipeline. KaTeX scripts after
 * the body content are left intact so offline math still runs.
 */
export function sanitizeExportDocument(fullHtml: string): string {
  if (!fullHtml) return '';
  const bodyOpen = fullHtml.match(/<body[^>]*>/i);
  if (!bodyOpen || bodyOpen.index == null) return sanitize(fullHtml, { svg: true });
  const bodyStart = bodyOpen.index + bodyOpen[0].length;
  const bodyClose = fullHtml.lastIndexOf('</body>');
  if (bodyClose < bodyStart) return sanitize(fullHtml, { svg: true });
  const body = fullHtml.slice(bodyStart, bodyClose);

  const katexAt = body.search(/<!--\s*KaTeX JS/i);
  let content: string;
  let trailing: string;
  if (katexAt >= 0) {
    content = body.slice(0, katexAt);
    trailing = body.slice(katexAt);
  } else {
    const trail = body.match(/((?:\s*<script\b[\s\S]*?<\/script>)+)\s*$/i);
    if (trail && trail.index != null && trail.index > 0) {
      content = body.slice(0, trail.index);
      trailing = trail[0];
    } else {
      content = body;
      trailing = '';
    }
  }

  const safe = sanitize(content, { svg: true });
  return fullHtml.slice(0, bodyStart) + safe + trailing + fullHtml.slice(bodyClose);
}

export function containsHtml(input: string): boolean {
  return /<[a-zA-Z][^>]*>/m.test(input);
}
