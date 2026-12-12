/**
 * Unit tests for performance telemetry module.
 * P1-4: mark, measure, reportSummary
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  mark,
  measure,
  getMeasures,
  resetPerf,
  reportSummary,
  timeToMark,
  PerfEvents,
} from '@nexus-note/logger/perf';

beforeEach(() => {
  resetPerf();
});

describe('mark', () => {
  it('should record a performance mark', () => {
    mark('test:start');
    const result = measure('test', 'test:start');
    expect(result).not.toBeNull();
    expect(result!.name).toBe('test');
  });

  it('should allow multiple marks with the same name', () => {
    mark('test:iter');
    mark('test:iter');
    mark('test:iter');
    // Should not throw
    expect(() => mark('test:iter')).not.toThrow();
  });
});

describe('measure', () => {
  it('should measure duration between two marks', () => {
    mark('start');
    // Simulate some time passing
    mark('end');
    const result = measure('test-op', 'start', 'end');
    expect(result).not.toBeNull();
    expect(result!.duration).toBeGreaterThanOrEqual(0);
  });

  it('should measure from navigationStart if no start mark', () => {
    mark('end');
    const result = measure('from-nav', undefined, 'end');
    expect(result).not.toBeNull();
    expect(result!.duration).toBeGreaterThanOrEqual(0);
  });

  it('should measure to now if no end mark', () => {
    mark('start');
    const result = measure('to-now', 'start');
    expect(result).not.toBeNull();
    expect(result!.duration).toBeGreaterThanOrEqual(0);
  });

  it('should return null for missing marks when both required', () => {
    const result = measure('bad', 'nonexistent-start', 'nonexistent-end');
    expect(result).toBeNull();
  });
});

describe('getMeasures', () => {
  it('should return all recorded measures', () => {
    mark('a');
    mark('b');
    measure('op1', 'a', 'b');
    expect(getMeasures()).toHaveLength(1);
  });
});

describe('reportSummary', () => {
  it('should return object with measures and summary', () => {
    mark('a');
    mark('b');
    measure('op', 'a', 'b');
    const report = reportSummary();
    expect(report.measures).toHaveLength(1);
    expect(report.summary['op']).toBeDefined();
    expect(report.summary['op'].count).toBe(1);
  });

  it('should compute avg/min/max correctly', () => {
    mark('a1');
    mark('b1');
    measure('op', 'a1', 'b1');
    mark('a2');
    mark('b2');
    measure('op', 'a2', 'b2');

    const report = reportSummary();
    const s = report.summary['op'];
    expect(s.count).toBe(2);
    expect(s.avg).toBeGreaterThanOrEqual(0);
    expect(s.min).toBeGreaterThanOrEqual(0);
    expect(s.max).toBeGreaterThanOrEqual(0);
    expect(s.max).toBeGreaterThanOrEqual(s.min);
  });
});

describe('timeToMark', () => {
  it('should measure from navigation start to mark', () => {
    mark('loaded');
    const result = timeToMark('load-time', 'loaded');
    expect(result).not.toBeNull();
  });
});

describe('PerfEvents', () => {
  it('should have expected lifecycle event constants', () => {
    expect(PerfEvents.APP_START).toBe('app:start');
    expect(PerfEvents.SVELTE_MOUNT).toBe('app:svelte-mount');
    expect(PerfEvents.EDITOR_READY).toBe('editor:ready');
  });
});

describe('resetPerf', () => {
  it('should clear all marks and measures', () => {
    mark('a');
    mark('b');
    measure('op', 'a', 'b');
    resetPerf();
    expect(getMeasures()).toHaveLength(0);
  });
});
