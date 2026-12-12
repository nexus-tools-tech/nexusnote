import { getLogger } from '@nexus-note/logger';

import type { AiPreferences } from '../types';
import type { AgentRole, PermissionAction, PermissionReply, PermissionRule } from './types';

const log = getLogger('AI:PermissionGate');

/** OpenCode build-agent style: editor defaults to allow writes; analyst/planner deny. */
export function defaultRulesForRole(role: AgentRole): PermissionRule[] {
  const base: PermissionRule[] = [
    { permission: 'read', pattern: '*', action: 'allow' },
    { permission: 'grep', pattern: '*', action: 'allow' },
    { permission: 'glob', pattern: '*', action: 'allow' },
    { permission: 'search', pattern: '*', action: 'allow' },
    { permission: 'doom_loop', pattern: '*', action: 'ask' },
    { permission: 'external_path', pattern: '*', action: 'deny' },
    { permission: 'task', pattern: '*', action: 'ask' },
    { permission: 'shell', pattern: '*', action: 'deny' },
  ];

  if (role === 'analyst' || role === 'planner') {
    return [...base, { permission: 'write', pattern: '*', action: 'deny' }];
  }

  // Editor/build: allow writes by default; specific paths override (findLast wins).
  return [
    ...base,
    { permission: 'write', pattern: '*', action: 'allow' },
    { permission: 'write', pattern: '*.env', action: 'deny' },
    { permission: 'write', pattern: '*.pem', action: 'deny' },
    { permission: 'write', pattern: '.*', action: 'ask' },
  ];
}

/** @deprecated Use defaultRulesForRole('editor') */
export const DEFAULT_PERMISSION_RULES = defaultRulesForRole('editor');

function wildcardMatch(text: string, pattern: string): boolean {
  if (pattern === '*') return true;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(text);
}

export function evaluatePermission(
  permission: string,
  pattern: string,
  rulesets: PermissionRule[][],
): { action: PermissionAction; permission: string; pattern: string } {
  const rules = rulesets.flat();
  const matches = (rule: PermissionRule) =>
    wildcardMatch(permission, rule.permission) && wildcardMatch(pattern, rule.pattern);

  // Explicit deny rules always win — session "always allow" must not override them.
  const denyMatch = [...rules].reverse().find((rule) => rule.action === 'deny' && matches(rule));
  if (denyMatch) {
    return { action: 'deny', permission: denyMatch.permission, pattern: denyMatch.pattern };
  }

  const match = [...rules].reverse().find(matches);
  return match ?? { action: 'ask', permission, pattern: '*' };
}

type PendingPermission = {
  permission: string;
  pattern: string;
  resolve: (granted: boolean) => void;
};

export class PermissionGate {
  private sessionRules: PermissionRule[] = [];
  private pending = new Map<string, PendingPermission>();
  private shellEnabledFlag = false;

  constructor(
    private prefs: AiPreferences,
    private role: AgentRole,
    private onAsk: (input: {
      id: string;
      permission: string;
      pattern: string;
      description: string;
      diff?: string;
      metadata?: Record<string, unknown>;
    }) => void,
  ) {}

  getRulesets(shellEnabled: boolean): PermissionRule[][] {
    const base = defaultRulesForRole(this.role);
    if (shellEnabled) {
      base.push({ permission: 'shell', pattern: '*', action: 'ask' });
    }
    const userRules = this.prefs.agentPermissionRules ?? [];
    return [base, userRules, this.sessionRules];
  }

  /** OpenCode-style batch reply: always unlocks matching pending; reject cancels all pending. */
  reply(id: string, reply: PermissionReply): boolean {
    const item = this.pending.get(id);
    if (!item) return false;

    if (reply === 'reject') {
      for (const [pid, pending] of [...this.pending.entries()]) {
        pending.resolve(false);
        this.pending.delete(pid);
      }
      return true;
    }

    if (reply === 'always') {
      this.sessionRules.push({
        permission: item.permission,
        pattern: item.pattern,
        action: 'allow',
      });
    }

    item.resolve(true);
    this.pending.delete(id);

    if (reply === 'always') {
      for (const [pid, pending] of [...this.pending.entries()]) {
        const result = evaluatePermission(
          pending.permission,
          pending.pattern,
          this.getRulesets(this.shellEnabledFlag),
        );
        if (result.action === 'allow') {
          pending.resolve(true);
          this.pending.delete(pid);
        }
      }
    }

    return true;
  }

  async check(
    permission: string,
    pattern: string,
    description: string,
    shellEnabled: boolean,
    diff?: string,
    metadata?: Record<string, unknown>,
  ): Promise<boolean> {
    this.shellEnabledFlag = shellEnabled;
    const result = evaluatePermission(permission, pattern, this.getRulesets(shellEnabled));
    if (result.action === 'allow') return true;
    if (result.action === 'deny') {
      log.warn('Permission denied by rule', { permission, pattern: result.pattern, role: this.role });
      return false;
    }

    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `perm-${Date.now()}`;

    return new Promise<boolean>((resolve) => {
      this.pending.set(id, { permission, pattern, resolve });
      this.onAsk({ id, permission, pattern, description, diff, metadata });
    });
  }
}
