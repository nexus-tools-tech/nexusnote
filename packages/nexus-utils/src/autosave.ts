/**
 * Debounced auto-save manager for the editor.
 */

import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('Autosave');

export type AutosaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface AutosaveOptions {
  /** Delay in milliseconds before auto-saving after last edit. Default: 1500ms */
  delay: number;
  /** Callback to persist content to disk. */
  onSave: (content: string) => Promise<void>;
  /** Callback for status changes (for UI feedback). */
  onStatusChange?: (state: AutosaveState) => void;
}

export class AutosaveManager {
  private delay: number;
  private onSave: (content: string) => Promise<void>;
  private onStatusChange?: (state: AutosaveState) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private state: AutosaveState = 'idle';
  private pendingContent: string | null = null;

  constructor(options: AutosaveOptions) {
    this.delay = options.delay;
    this.onSave = options.onSave;
    this.onStatusChange = options.onStatusChange;
  }

  private setState(state: AutosaveState): void {
    this.state = state;
    this.onStatusChange?.(state);
  }

  /** Notify the manager that content has changed. Resets the debounce timer. */
  schedule(content: string): void {
    this.pendingContent = content;
    this.setState('idle');

    if (this.timer) {
      clearTimeout(this.timer);
    }

    this.timer = setTimeout(() => {
      void this.flush();
    }, this.delay);
  }

  /** Immediately flush pending save (bypasses debounce). */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (this.pendingContent === null || this.state === 'saving') {
      return;
    }

    const content = this.pendingContent;
    this.pendingContent = null;

    try {
      this.setState('saving');
      await this.onSave(content);
      this.setState('saved');
    } catch (e) {
      log.error('Auto-save failed', { ...errorFields(e) });
      this.pendingContent = content;
      this.setState('error');
    }
  }

  /** Cancel any pending auto-save. */
  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingContent = null;
    this.setState('idle');
  }

  /** Current autosave state. */
  get currentState(): AutosaveState {
    return this.state;
  }

  /** Dispose of the manager. */
  dispose(): void {
    this.cancel();
  }
}
