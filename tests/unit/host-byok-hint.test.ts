import { describe, it, expect } from 'vitest';
import ossHost from '../../apps/desktop/src/lib/host/oss-host';

describe('OSS host BYOK hint & updater boundary', () => {
  it('provides AiEmptyKeyHintComponent for open-source BYOK / Ollama guidance', () => {
    expect(ossHost.edition).toBe('oss');
    expect(ossHost.hasAccountUi).toBe(false);
    expect(ossHost.hasTelemetry).toBe(false);
    expect(ossHost.AiEmptyKeyHintComponent).toBeDefined();
  });

  it('keeps updater external-only in open-source builds unless overridden', () => {
    const status = ossHost.getUpdaterEndpointStatus();
    expect(status.kind).toBe('external-only');
    if (status.kind === 'external-only') {
      expect(status.releasesUrl).toContain('nexus-tools-tech/nexusnote/releases');
    }
  });
});
