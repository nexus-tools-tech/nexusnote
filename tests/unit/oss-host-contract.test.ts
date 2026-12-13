import { describe, expect, it } from 'vitest';
import ossHost from '../../apps/desktop/src/lib/host/oss-host';

describe('OSS hostExtension contract', () => {
  it('identifies as oss edition without commercial account UI', () => {
    expect(ossHost.edition).toBe('oss');
    expect(ossHost.hasAccountUi).toBe(false);
    expect(ossHost.AccountPanelComponent).toBeUndefined();
    expect(ossHost.CreditsStatusBarComponent).toBeUndefined();
    expect(ossHost.updater).toBeUndefined();
    expect(ossHost.isLoggedIn()).toBe(false);
    expect(ossHost.isPlatformLlmActive()).toBe(false);
  });

  it('unlocks 100% of pure local features including export', () => {
    expect(ossHost.canUseFeature('advanced_export')).toBe(true);
    expect(ossHost.canUseFeature('snapshots')).toBe(true);
    expect(ossHost.canUseFeature('pdf_export')).toBe(true);
  });

  it('points open-source updater to external GitHub Releases without unsigned check errors', () => {
    const status = ossHost.getUpdaterEndpointStatus();
    expect(status.kind).toBe('external-only');
    if (status.kind === 'external-only') {
      expect(status.releasesUrl).toBe('https://github.com/nexus-tools-tech/nexusnote/releases');
    }
  });
});
