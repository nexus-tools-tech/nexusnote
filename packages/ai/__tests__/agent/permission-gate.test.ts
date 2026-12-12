import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERMISSION_RULES,
  defaultRulesForRole,
  evaluatePermission,
} from '../../src/agent/permission-gate';

describe('permission-gate', () => {
  it('allows read by default', () => {
    const result = evaluatePermission('read', 'notes.md', [DEFAULT_PERMISSION_RULES]);
    expect(result.action).toBe('allow');
  });

  it('allows write for editor role (OpenCode build style)', () => {
    const rules = defaultRulesForRole('editor');
    const result = evaluatePermission('write', 'notes.md', [rules]);
    expect(result.action).toBe('allow');
  });

  it('denies write for analyst role', () => {
    const rules = defaultRulesForRole('analyst');
    const result = evaluatePermission('write', 'notes.md', [rules]);
    expect(result.action).toBe('deny');
  });

  it('denies .env write', () => {
    const result = evaluatePermission('write', 'config.env', [DEFAULT_PERMISSION_RULES]);
    expect(result.action).toBe('deny');
  });

  it('respects later rules (findLast)', () => {
    const rules = [
      ...DEFAULT_PERMISSION_RULES,
      { permission: 'write', pattern: 'secret.md', action: 'deny' as const },
    ];
    const result = evaluatePermission('write', 'secret.md', [rules]);
    expect(result.action).toBe('deny');
  });

  it('deny rules beat later session allow-all patterns', () => {
    const rules = [
      ...DEFAULT_PERMISSION_RULES,
      { permission: 'write', pattern: 'config.env', action: 'allow' as const },
    ];
    const result = evaluatePermission('write', 'config.env', [rules]);
    expect(result.action).toBe('deny');
  });
});
