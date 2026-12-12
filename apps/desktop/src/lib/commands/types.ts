/**
 * Command registry types — unified command system for menus, keybindings, and palette.
 */

import type { CodiconName } from '../ui/codicon-map';

/** Unique command identifier. */
export type CommandId = string;

/** Menu category for grouping in the menu bar and command palette. */
export type CommandCategory = 'file' | 'edit' | 'view' | 'appearance' | 'help';

/** Condition under which a command is enabled/visible. */
export interface CommandWhen {
  /** Command is only available when this returns true. */
  (): boolean;
}

/** A single command definition — the canonical representation. */
export interface CommandDef {
  /** Unique identifier (e.g., 'file.new', 'view.toggle-source'). */
  id: CommandId;
  /** Menu category for grouping. */
  category: CommandCategory;
  /** i18n key for the display name (e.g., 'file.new'). */
  i18nKey: string;
  /** i18n key for the description shown in the command palette. */
  descriptionKey?: string;
  /** VS Code codicon id (see codicon-map.ts). */
  icon?: CodiconName;
  /** Keyboard shortcut string (e.g., 'Ctrl+N', 'CmdOrCtrl+S'). Display only; keybindings.ts handles registration. */
  shortcut?: string;
  /** Condition under which this command is available. Omit for always-available commands. */
  when?: CommandWhen;
  /** When false, the command is shown but disabled (e.g. Save with no editable tab). */
  enabled?: CommandWhen;
  /** For toggle commands: returns the current checked state. */
  checked?: () => boolean;
  /** The action to execute. Receives nothing; handlers access stores directly. */
  run: () => void;
}

/** Full menu structure consumed by MenuBar. */
export interface MenuStructure {
  /** Top-level menu items. */
  items: Array<{ type: 'command'; id: CommandId } | { type: 'separator' }>;
}

/** A menu row — either a command or a visual separator. */
export type MenuEntry = CommandDef | { id: 'separator'; type: 'separator' };

export function isMenuSeparator(entry: MenuEntry): entry is { id: 'separator'; type: 'separator' } {
  return 'type' in entry && entry.type === 'separator';
}
