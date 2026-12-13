import type { ToolHostExtension, HostUpdaterEndpointStatus } from '@nexus-note/host-contract';
import OssByokHint from './OssByokHint.svelte';

function trimUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

/**
 * Default Open-Source host extension for NexusNote:
 * - Zero cloud accounts, telemetry, or license paywalls
 * - 100% local editing, PDF/HTML export, Ollama/LM Studio, and BYOK unlocked
 * - Optional updater endpoint defaults to GitHub Releases or env override
 */
export const hostExtension: ToolHostExtension = {
  edition: 'oss',
  hasAccountUi: false,
  hasTelemetry: false,
  AccountPanelComponent: undefined,
  CreditsStatusBarComponent: undefined,
  AiEmptyKeyHintComponent: OssByokHint,

  async init(): Promise<void> {
    // No cloud or authentication initialization in OSS builds.
  },

  async handleDeepLinkArgs(_args: string[]): Promise<boolean> {
    return false;
  },

  isPlatformLlmActive(): boolean {
    return false;
  },

  async isPlatformLlmAvailable(): Promise<boolean> {
    return false;
  },

  getPlatformPlanBadge(): 'PRO' | 'FREE' {
    return 'FREE';
  },

  async login(): Promise<void> {
    // No-op in OSS builds (users configure their own keys or local models).
  },

  canUseFeature(_featureId: string): boolean {
    // Decision #3: 100% of pure local features are unlocked by default.
    return true;
  },

  isLoggedIn(): boolean {
    return false;
  },

  getUpdaterEndpointStatus(): HostUpdaterEndpointStatus {
    const explicit =
      trimUrl(import.meta.env.VITE_NEXUSNOTE_UPDATER_ENDPOINT) ??
      trimUrl(import.meta.env.VITE_TAURI_UPDATER_ENDPOINT);
    if (explicit) return { kind: 'ready', endpoint: explicit };
    return {
      kind: 'external-only',
      releasesUrl: 'https://github.com/nexus-tools-tech/nexusnote/releases',
    };
  },
};

export default hostExtension;
