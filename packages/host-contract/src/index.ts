import type { Component } from 'svelte';

export type HostUpdaterFailureKind =
  | 'missing-config'
  | 'network'
  | 'no-manifest'
  | 'signature'
  | 'cancelled'
  | 'timeout'
  | 'needs-save'
  | 'install'
  | 'unknown';

export interface HostUpdaterDownloadProgress {
  readonly contentLength: number | null;
  readonly downloaded: number;
  readonly progress: number | null;
}

export interface HostUpdaterState {
  readonly updateAvailable: boolean;
  readonly checking: boolean;
  readonly downloading: boolean;
  readonly installing: boolean;
  readonly downloadProgress: HostUpdaterDownloadProgress | null;
  readonly readyToRestart: boolean;
  readonly error: string | null;
  readonly failureKind: HostUpdaterFailureKind | null;
  readonly remoteVersion: string | null;
  readonly updateNotes: string | null;
  readonly lastCheckAt: string | null;
  readonly skippedVersion: string | null;
}

export interface HostUpdaterAdapter {
  start(autoCheckEnabled?: boolean): void;
  checkForUpdates(): Promise<void>;
  downloadAvailableUpdate(): Promise<void>;
  cancelDownload(): void;
  skipAvailableVersion(): void;
  clearSkippedVersion(): void;
  restartApp(): Promise<void>;
  isStoreDistribution(): Promise<boolean>;
  getState(): HostUpdaterState;
  getMetrics(): unknown;
}

export type HostUpdaterEndpointStatus =
  | { kind: 'ready'; endpoint: string }
  | { kind: 'external-only'; releasesUrl: string }
  | { kind: 'missing-config' };

/**
 * Host extension contract decoupled from NexusNote core.
 *
 * Open-source builds bind `@nexus-note/host-extension` to `OssHost`
 * (zero cloud dependencies, zero telemetry, 100% local + BYOK features unlocked).
 * Official commercial builds bind it to an external distribution host extension.
 */
export interface ToolHostExtension {
  readonly edition: 'oss' | 'official';
  readonly hasAccountUi: boolean;
  readonly hasTelemetry?: boolean;

  /** Optional Svelte components mounted in TitleBar / StatusBar for commercial builds. */
  readonly AccountPanelComponent?: Component;
  readonly CreditsStatusBarComponent?: Component;
  /** Optional hint component rendered when no AI provider / key is configured yet. */
  readonly AiEmptyKeyHintComponent?: Component;

  /** Initialize host auth, HTTP transport bridge, and deep-link listeners. */
  init(): Promise<void>;

  /** Process OS deep-link arguments (returns true if handled). */
  handleDeepLinkArgs(args: string[]): Promise<boolean>;

  /** Synchronous check for whether a hosted platform LLM tier is active. */
  isPlatformLlmActive(): boolean;

  /** Async check for whether a hosted platform LLM tier can serve requests. */
  isPlatformLlmAvailable(): Promise<boolean>;

  /** Label for the active platform plan tier ("PRO" | "FREE") when platformActive is true. */
  getPlatformPlanBadge(): 'PRO' | 'FREE';

  /** Open login flow when commercial cloud credits / login is required. */
  login(): Promise<void>;

  /** Check whether a named feature is enabled (OSS returns true for all local features). */
  canUseFeature(featureId: string): boolean;

  /** Whether user is currently signed into a commercial host account. */
  isLoggedIn(): boolean;

  /** Open commercial checkout page for an optional gated upgrade flow. */
  openPurchasePage?(): Promise<void>;

  /** Optional crash report uploader provided by commercial distributions. */
  sendCrashReport?(payload: unknown, dsn?: string): Promise<string | null>;

  /** Optional updater controller provided by commercial distributions. */
  readonly updater?: HostUpdaterAdapter;

  /** Resolve auto-updater manifest endpoint for this distribution. */
  getUpdaterEndpointStatus(): HostUpdaterEndpointStatus;
}
