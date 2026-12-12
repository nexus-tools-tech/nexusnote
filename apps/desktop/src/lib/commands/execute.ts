/**
 * Unified command execution entry point.
 *
 * Usage:
 *   import { executeCommand } from '$lib/commands/execute';
 *   executeCommand('file.save');
 *
 * This is the ONLY way commands should be invoked programmatically.
 * Components should never call handler functions directly.
 */

import { getCommand } from './registry';
import { getLogger, errorFields } from '@nexus-note/logger'

const log = getLogger('CommandExecute');

/**
 * Execute a command by its ID.
 *
 * @param id - Command ID from the registry (e.g., 'file.save', 'view.toggleSidebar').
 * @returns true if the command was found and executed, false otherwise.
 */
export function executeCommand(id: string): boolean {
  const cmd = getCommand(id);
  if (!cmd) {
    log.warn('Command not found', { id });
    return false;
  }

  // Check visibility condition (palette / execution)
  if (cmd.when && !cmd.when()) {
    log.debug('Command condition not met, skipping', { id });
    return false;
  }

  // Check enabled state (disabled menu items)
  if (cmd.enabled && !cmd.enabled()) {
    log.debug('Command disabled, skipping', { id });
    return false;
  }

  try {
    cmd.run();
    log.debug('Command executed', { id });
    return true;
  } catch (e) {
    log.error('Command execution failed', { id, ...errorFields(e) });
    return false;
  }
}
