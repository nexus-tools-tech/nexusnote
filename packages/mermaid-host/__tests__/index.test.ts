import { describe, it, expect } from 'vitest';

// mermaid-host loads mermaid.min.js via <script> in a hidden iframe (no ESM import).

describe('Mermaid host public API', () => {
  it('should export scheduleRender as a function', async () => {
    const mod = await import('../src/index');
    expect(typeof mod.scheduleRender).toBe('function');
  });

  it('should export initMermaidHost as a function', async () => {
    const mod = await import('../src/index');
    expect(typeof mod.initMermaidHost).toBe('function');
  });

  it('should export flushQueue as a function', async () => {
    const mod = await import('../src/index');
    expect(typeof mod.flushQueue).toBe('function');
  });

  it('should export disposeMermaidHost as a function', async () => {
    const mod = await import('../src/index');
    expect(typeof mod.disposeMermaidHost).toBe('function');
  });

  it('mermaidDomRenderId produces a valid CSS selector fragment', async () => {
    const { mermaidDomRenderId, mermaidRenderCacheKey } = await import(
      '@nexus-note/mermaid-worker/config'
    );
    const contentHash = '7e5fada2';
    const domId = mermaidDomRenderId(contentHash);
    const cacheKey = mermaidRenderCacheKey(contentHash);
    expect(cacheKey).toBe('7e5fada2_v3');
    expect(domId).toBe('mermaid-7e5fada2');
    expect(domId).not.toContain('@');
    expect(() => document.querySelector(`#${domId}`)).not.toThrow();
  });

  it('should export resolveMermaidVendorUrl as a function', async () => {
    const mod = await import('../src/index');
    expect(typeof mod.resolveMermaidVendorUrl).toBe('function');
  });

  it('resolveMermaidVendorUrl resolves vendor path from baseURI', async () => {
    const { resolveMermaidVendorUrl } = await import('../src/index');
    const originalBaseURI = document.baseURI;
    Object.defineProperty(document, 'baseURI', {
      configurable: true,
      value: 'https://asset.localhost/index.html',
    });
    try {
      expect(resolveMermaidVendorUrl()).toBe(
        'https://asset.localhost/vendor/mermaid.min.js',
      );
    } finally {
      Object.defineProperty(document, 'baseURI', {
        configurable: true,
        value: originalBaseURI,
      });
    }
  });

  it('should have all expected exports', async () => {
    const mod = await import('../src/index');
    const exports = Object.keys(mod);
    expect(exports).toContain('scheduleRender');
    expect(exports).toContain('initMermaidHost');
    expect(exports).toContain('flushQueue');
    expect(exports).toContain('disposeMermaidHost');
    expect(exports).toContain('resolveMermaidVendorUrl');
  });
});
