/**
 * Content Security Policy — single source of truth.
 *
 * Per product doc §8 and technical doc §3.1 / §8.2:
 * ALL rendered output must be protected by a strict CSP.
 * This module exports the production and development CSP strings,
 * referenced by tauri.conf.json, vitest config, and security tests.
 *
 * Production CSP (strict):
 *   - default-src 'self'
 *   - script-src 'self' (NO unsafe-inline, NO unsafe-eval)
 *   - style-src 'self' 'unsafe-inline' (KaTeX/Mermaid need inline styles)
 *   - img-src 'self' asset: data: blob: (pasted images, local assets)
 *   - font-src 'self' data: (bundled fonts + inline font fallback)
 *   - connect-src 'self' ipc: http://ipc.localhost (Tauri IPC)
 *
 * Dev CSP adds HMR-specific exceptions for Vite dev server.
 */

export const PRODUCTION_CSP =
  "default-src 'self'; " +
  "script-src 'self'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' asset: data: blob:; " +
  "font-src 'self' data:; " +
  "worker-src 'self' blob:; " +
  "frame-src 'self' about:; " +
  "connect-src 'self' ipc: http://ipc.localhost";

/**
 * Development CSP — same as production but relaxes script-src
 * to allow HMR (hot module replacement from Vite dev server).
 *
 * The dev URL is defined in scripts/lib/ports.mjs (DESKTOP_DEV_PORT)
 * and in tauri.conf.json build.devUrl.
 */
export const DEV_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' http://127.0.0.1:12826 https://tauri.localhost; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' asset: data: blob:; " +
  "font-src 'self' data:; " +
  "connect-src 'self' ipc: http://ipc.localhost http://127.0.0.1:12826 ws://127.0.0.1:12826";

/**
 * Check whether a CSP string is compliant with production security requirements.
 * Used by CI to validate that tauri.conf.json CSP matches the production policy.
 *
 * NOTE: style-src 'unsafe-inline' is intentionally ALLOWED because KaTeX and
 * Mermaid inject inline styles. Only script-src is strictly checked.
 */
export function isProductionCompliant(csp: string): boolean {
  const parsed = parseCsp(csp);
  const scriptSrc = parsed.get('script-src');
  if (!scriptSrc) return false;

  return (
    csp.includes("default-src 'self'") &&
    scriptSrc.includes("'self'") &&
    !scriptSrc.includes("'unsafe-inline'") &&
    !scriptSrc.includes("'unsafe-eval'") &&
    !scriptSrc.includes('*')
  );
}

/**
 * Parse a CSP string into a map of directive -> values for comparison.
 */
export function parseCsp(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const directive of csp
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)) {
    const parts = directive.split(/\s+/);
    if (parts.length >= 1) {
      map.set(parts[0], parts.slice(1));
    }
  }
  return map;
}

/**
 * Compare two CSP strings for structural equality (same directives, same values).
 */
export function cspEquals(a: string, b: string): boolean {
  const mapA = parseCsp(a);
  const mapB = parseCsp(b);
  if (mapA.size !== mapB.size) return false;
  for (const [key, values] of mapA) {
    const bValues = mapB.get(key);
    if (!bValues || values.length !== bValues.length) return false;
    for (const v of values) {
      if (!bValues.includes(v)) return false;
    }
  }
  return true;
}
