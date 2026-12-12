/**
 * Performance telemetry — mark/measure/report for key lifecycle events.
 *
 * Product doc §9: p95 input latency <16–32ms, first paint <500ms–1s.
 * These marks provide the instrumentation to measure against those budgets.
 *
 * Usage:
 *   import { mark, measure, reportSummary } from '@nexus-note/logger/perf';
 *   mark('editor:create-start');
 *   // ... do work
 *   mark('editor:create-end');
 *   measure('editor:create', 'editor:create-start', 'editor:create-end');
 *   reportSummary(); // in DEV, prints table to console
 */

import { getLogger } from '@nexus-note/logger';

const log = getLogger('Perf');

// ── Types ────────────────────────────────────────────────────────

export interface PerfMark {
  name: string;
  timestamp: number;
}

export interface PerfMeasure {
  name: string;
  startMark: string;
  endMark: string;
  duration: number; // ms
  timestamp: number;
}

// ── State ────────────────────────────────────────────────────────

const marks = new Map<string, PerfMark[]>();
const measures: PerfMeasure[] = [];
const MAX_MARKS_PER_NAME = 100;

// ── API ──────────────────────────────────────────────────────────

/**
 * Record a performance mark at the current time.
 * Multiple marks with the same name accumulate (for sampling).
 */
export function mark(name: string): void {
  const timestamp = performance.now();
  const existing = marks.get(name) ?? [];
  if (existing.length >= MAX_MARKS_PER_NAME) {
    existing.shift(); // Keep only the most recent MAX_MARKS_PER_NAME
  }
  existing.push({ name, timestamp });
  marks.set(name, existing);
}

/**
 * Measure the duration between two marks.
 * If no endMark is provided, measures from startMark to now.
 * If no startMark is provided, uses 'navigationStart' (page load).
 */
export function measure(name: string, startMark?: string, endMark?: string): PerfMeasure | null {
  const start = startMark ? getLastMark(startMark) : { name: 'navigationStart', timestamp: 0 };

  const end = endMark ? getLastMark(endMark) : { name: 'now', timestamp: performance.now() };

  if (!start || !end) {
    log.warn('Performance measure skipped: missing marks', { name, startMark, endMark });
    return null;
  }

  const duration = end.timestamp - start.timestamp;
  const pm: PerfMeasure = {
    name,
    startMark: start.name,
    endMark: end.name,
    duration: Math.round(duration * 100) / 100,
    timestamp: Date.now(),
  };
  measures.push(pm);
  return pm;
}

function getLastMark(name: string): PerfMark | null {
  const entries = marks.get(name);
  if (!entries || entries.length === 0) return null;
  return entries[entries.length - 1];
}

/**
 * Get all recorded measures.
 */
export function getMeasures(): PerfMeasure[] {
  return [...measures];
}

/**
 * Reset all marks and measures.
 */
export function resetPerf(): void {
  marks.clear();
  measures.length = 0;
}

// ── Reporting ─────────────────────────────────────────────────────

/**
 * Print a summary of all performance measures to the console (DEV only).
 * In CI/build environments, returns a JSON-serializable summary object.
 */
export function reportSummary(): {
  measures: PerfMeasure[];
  summary: Record<string, { avg: number; min: number; max: number; count: number }>;
} {
  const summary: Record<string, { avg: number; min: number; max: number; count: number }> = {};

  for (const m of measures) {
    if (!summary[m.name]) {
      summary[m.name] = { avg: 0, min: Infinity, max: 0, count: 0 };
    }
    const s = summary[m.name];
    s.avg += m.duration;
    s.min = Math.min(s.min, m.duration);
    s.max = Math.max(s.max, m.duration);
    s.count++;
  }

  // Finalize averages
  for (const key of Object.keys(summary)) {
    summary[key].avg = Math.round((summary[key].avg / summary[key].count) * 100) / 100;
    summary[key].min = Math.round(summary[key].min * 100) / 100;
    summary[key].max = Math.round(summary[key].max * 100) / 100;
  }

  if (import.meta.env?.DEV) {
    log.info('Performance Summary (p95 target: input 16-32ms, first paint <500ms-1s)', summary);
    // console.table is available in browser devtools
    if (typeof console !== 'undefined' && console.table) {
      console.table(summary);
    }
  }

  return { measures: [...measures], summary };
}

// ── Convenience: navigation timing ────────────────────────────────

/**
 * Measure time from navigation start to a given mark.
 */
export function timeToMark(name: string, markName: string): PerfMeasure | null {
  mark(markName);
  return measure(name, undefined, markName);
}

// ── Helpers for lifecycle instrumentation ─────────────────────────

export const PerfEvents = {
  APP_START: 'app:start',
  SVELTE_MOUNT: 'app:svelte-mount',
  SVELTE_MOUNTED: 'app:svelte-mounted',
  EDITOR_CREATE_START: 'editor:create-start',
  EDITOR_CREATE_END: 'editor:create-end',
  EDITOR_READY: 'editor:ready',
  SPLASH_HIDE: 'app:splash-hide',
  WINDOW_SHOW: 'app:window-show',
  FIRST_LIVE_PREVIEW: 'renderers:first-build',
  BUILD_DECORATIONS: 'renderers:build-decorations',
} as const;
