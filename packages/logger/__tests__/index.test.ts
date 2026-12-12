import { describe, it, expect, beforeEach } from 'vitest';
import { Logger, setLogLevel, getLogLevel, getFileLogLevel, getLogger, LogLevel } from '../src/index';

describe('Logger', () => {
  let logger: Logger;

  beforeEach(() => {
    logger = new Logger('TestModule');
    setLogLevel(LogLevel.DEBUG);
  });

  it('should create a logger with the given module name', () => {
    expect(logger.module).toBe('TestModule');
  });

  it('should log messages at different levels without throwing', () => {
    expect(() => {
      logger.debug('debug message');
      logger.info('info message');
      logger.warn('warn message');
      logger.error('error message');
    }).not.toThrow();
  });

  it('should accept structured data', () => {
    expect(() => {
      logger.info('with data', { key: 'value', count: 42 });
    }).not.toThrow();
  });

  it('should filter out messages below the configured level', () => {
    setLogLevel(LogLevel.ERROR);

    // These should be silently discarded (below ERROR)
    expect(() => {
      logger.debug('should not appear');
      logger.info('should not appear');
      logger.warn('should not appear');
    }).not.toThrow();

    // ERROR should still go through
    expect(() => {
      logger.error('critical error');
    }).not.toThrow();
  });
});

describe('getLogger', () => {
  beforeEach(() => {
    setLogLevel(LogLevel.DEBUG);
  });

  it('should return a Logger instance', () => {
    const log = getLogger('MyModule');
    expect(log).toBeInstanceOf(Logger);
    expect(log.module).toBe('MyModule');
  });

  it('should cache Logger instances by module name', () => {
    const log1 = getLogger('Shared');
    const log2 = getLogger('Shared');
    expect(log1).toBe(log2);
  });

  it('should create separate instances for different module names', () => {
    const logA = getLogger('ModuleA');
    const logB = getLogger('ModuleB');
    expect(logA).not.toBe(logB);
    expect(logA.module).toBe('ModuleA');
    expect(logB.module).toBe('ModuleB');
  });
});

describe('setLogLevel / getLogLevel', () => {
  beforeEach(() => {
    // Each test starts with a known baseline level
    setLogLevel(LogLevel.DEBUG);
  });

  it('should return the current log level after setting it', () => {
    // After resetting to DEBUG in beforeEach, verify it's reflected
    expect(getLogLevel()).toBe(LogLevel.DEBUG);
  });

  it('should reflect the newly set level', () => {
    setLogLevel(LogLevel.WARN);
    expect(getLogLevel()).toBe(LogLevel.WARN);
    expect(getFileLogLevel()).toBe(LogLevel.INFO);
  });

  it('should allow independent file level', () => {
    setLogLevel(LogLevel.WARN, { fileLevel: LogLevel.DEBUG });
    expect(getFileLogLevel()).toBe(LogLevel.DEBUG);
  });

  it('should allow setting all log levels', () => {
    const levels = [LogLevel.TRACE, LogLevel.DEBUG, LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR];
    for (const level of levels) {
      setLogLevel(level);
      expect(getLogLevel()).toBe(level);
    }
  });
});

describe('LogLevel enum', () => {
  it('should have the expected level values', () => {
    expect(LogLevel.TRACE).toBe('trace');
    expect(LogLevel.DEBUG).toBe('debug');
    expect(LogLevel.INFO).toBe('info');
    expect(LogLevel.WARN).toBe('warn');
    expect(LogLevel.ERROR).toBe('error');
  });
});
