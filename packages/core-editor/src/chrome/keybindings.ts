/**
 * User-configurable keyboard shortcuts.
 *
 * Shortcuts live in settings.json as `editor.keybindings`, a JSON object that maps a key
 * combination to an action id (the same shape VS Code uses in keybindings.json). This module is
 * the single source of truth for the action list, the defaults, combo normalization and the
 * lookup performed on every keydown, so the settings UI and the handler cannot drift apart.
 */

export interface KeybindingActionDefinition {
  id: string;
  label: string;
  category: string;
  /** Default combo; empty when the action has no default binding. */
  defaultCombo: string;
  description?: string;
}

/** Actions the chrome window can run from a keyboard shortcut. Order drives the settings UI. */
export const KEYBINDING_ACTIONS: KeybindingActionDefinition[] = [
  { id: 'openFind', label: 'Find', category: 'Search & Navigation', defaultCombo: 'Ctrl+F' },
  { id: 'openReplace', label: 'Replace', category: 'Search & Navigation', defaultCombo: 'Ctrl+H' },
  { id: 'searchInFiles', label: 'Search in Files', category: 'Search & Navigation', defaultCombo: 'Ctrl+Shift+F' },
  { id: 'quickOpen', label: 'Quick Open File', category: 'Search & Navigation', defaultCombo: 'Ctrl+Alt+P' },
  { id: 'commandPalette', label: 'Command Palette', category: 'Search & Navigation', defaultCombo: 'F1' },
  { id: 'gotoLine', label: 'Go to Line', category: 'Search & Navigation', defaultCombo: 'Ctrl+G' },
  { id: 'toggleToc', label: 'Toggle Table of Contents', category: 'Search & Navigation', defaultCombo: 'Ctrl+Shift+O' },
  { id: 'toggleStatistics', label: 'Toggle Statistics', category: 'Search & Navigation', defaultCombo: 'Ctrl+Shift+I' },
  { id: 'toggleSplitPreview', label: 'Toggle Split Preview', category: 'View', defaultCombo: 'Ctrl+Shift+P' },
  { id: 'togglePreview', label: 'Toggle Preview', category: 'View', defaultCombo: 'Ctrl+Shift+V' },
  { id: 'openFiles', label: 'Show Files Sidebar', category: 'View', defaultCombo: 'Ctrl+Shift+E' },
  { id: 'toggleSidebar', label: 'Toggle Sidebar', category: 'View', defaultCombo: '' },
  { id: 'openDailyNote', label: 'Open Today\'s Daily Note', category: 'PKM & Notes', defaultCombo: 'Ctrl+Alt+D' },
  { id: 'openGraph', label: 'Open Knowledge Graph', category: 'PKM & Notes', defaultCombo: '' },
  { id: 'toggleReferencePane', label: 'Toggle Reference Note Pane', category: 'View', defaultCombo: '' },
  { id: 'openCompileModal', label: 'Compile Book / Export EPUB', category: 'Publishing', defaultCombo: 'Ctrl+Alt+E' },
  { id: 'newTab', label: 'New Tab', category: 'Tabs', defaultCombo: 'Ctrl+T' },
  { id: 'closeTab', label: 'Close Active Tab', category: 'Tabs', defaultCombo: 'Ctrl+Alt+W' },
  { id: 'reopenClosedTab', label: 'Reopen Closed Tab', category: 'Tabs', defaultCombo: 'Ctrl+Shift+T' },
  { id: 'nextTab', label: 'Switch to Next Tab', category: 'Tabs', defaultCombo: 'Ctrl+PageDown' },
  { id: 'prevTab', label: 'Switch to Previous Tab', category: 'Tabs', defaultCombo: 'Ctrl+PageUp' },
];

const actionIds = new Set(KEYBINDING_ACTIONS.map(action => action.id));

const modifierAliases: Record<string, string> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmd: 'Ctrl',
  command: 'Ctrl',
  meta: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  shift: 'Shift',
};

const keyAliases: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  space: 'Space',
  spacebar: 'Space',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  del: 'Delete',
  delete: 'Delete',
  backspace: 'Backspace',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  insert: 'Insert',
};

/** Canonical form: Ctrl, Alt, Shift order, then a normalized key name. */
export function normalizeKeyCombo(combo: string): string {
  const parts = combo.split('+').map(part => part.trim()).filter(part => part.length > 0);
  if (parts.length === 0) {
    return '';
  }

  const modifiers = new Set<string>();
  const keys: string[] = [];
  for (const part of parts) {
    const modifier = (modifierAliases as Record<string, string | undefined>)[part.toLowerCase()];
    if (modifier !== undefined) {
      modifiers.add(modifier);
    } else {
      keys.push(part);
    }
  }

  if (keys.length !== 1) {
    return '';
  }

  const rawKey = keys[0];
  const lower = rawKey.toLowerCase();
  const key = keyAliases[lower] ?? (rawKey.length === 1 ? rawKey.toUpperCase() : rawKey);
  const ordered = ['Ctrl', 'Alt', 'Shift'].filter(modifier => modifiers.has(modifier));
  return [...ordered, key].join('+');
}

/** Combo for a keydown event; `null` while only modifiers are held or for Esc (cancel). */
export function keyComboFromEvent(event: KeyboardEvent): string | null {
  const key = event.key;
  if (typeof key !== 'string' || key === '') {
    // Synthetic events (and some IME keys) carry no key; they cannot be a shortcut.
    return null;
  }
  if (key === 'Control' || key === 'Meta' || key === 'Alt' || key === 'Shift') {
    return null;
  }
  if (key === 'Escape') {
    return null;
  }

  const modifiers: string[] = [];
  // One primary-modifier token: Ctrl on Windows/Linux, Cmd on macOS. Stored as `Ctrl` in JSON so
  // a settings file stays portable; the UI renders it as ⌘ on macOS.
  if (event.ctrlKey || event.metaKey) {
    modifiers.push('Ctrl');
  }
  if (event.altKey) {
    modifiers.push('Alt');
  }
  if (event.shiftKey) {
    modifiers.push('Shift');
  }

  const normalizedKey = normalizeKeyCombo(key.length === 1 ? key : keyAliases[key.toLowerCase()] ?? key);
  if (normalizedKey === '') {
    return null;
  }
  if (modifiers.length === 0 && !/^F\d{1,2}$/.test(normalizedKey)) {
    // Plain letters would make typing impossible; require a modifier (function keys are fine).
    return null;
  }
  return [...modifiers, normalizedKey].join('+');
}

/** Parse the stored JSON without throwing; invalid entries are dropped. */
export function parseKeybindings(raw: string | undefined): Record<string, string> {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {};
  }

  const out: Record<string, string> = {};
  for (const [combo, action] of Object.entries(parsed as Record<string, unknown>)) {
    const normalizedCombo = normalizeKeyCombo(combo);
    if (normalizedCombo === '' || typeof action !== 'string' || !actionIds.has(action)) {
      continue;
    }
    out[normalizedCombo] = action;
  }
  return out;
}

/**
 * Defaults with user overrides applied. A user entry moves its action to the new combo and wins any
 * collision, so one combo never runs two actions.
 */
export function effectiveKeybindings(raw: string | undefined): Record<string, string> {
  const bindings: Record<string, string> = {};
  for (const action of KEYBINDING_ACTIONS) {
    if (action.defaultCombo !== '') {
      bindings[normalizeKeyCombo(action.defaultCombo)] = action.id;
    }
  }

  for (const [combo, action] of Object.entries(parseKeybindings(raw))) {
    // Drop the action's previous combo (default or earlier user entry).
    for (const [existingCombo, existingAction] of Object.entries(bindings)) {
      if (existingAction === action) {
        delete bindings[existingCombo];
      }
    }
    // A combo can only run one action.
    delete bindings[combo];
    bindings[combo] = action;
  }

  return bindings;
}

/** Action id bound to this event, if any. */
export function resolveKeybinding(raw: string | undefined, event: KeyboardEvent): string | undefined {
  const combo = keyComboFromEvent(event);
  if (combo === null) {
    return undefined;
  }
  return effectiveKeybindings(raw)[combo];
}

/** The action bound to a combo, honoring defaults and user overrides. */
export function actionForCombo(raw: string | undefined, combo: string): string | undefined {
  const normalized = normalizeKeyCombo(combo);
  if (normalized === '') {
    return undefined;
  }
  return effectiveKeybindings(raw)[normalized];
}

/** Combo a user explicitly assigned to an action, if any. */
export function userComboForAction(raw: string | undefined, actionId: string): string | undefined {
  for (const [combo, action] of Object.entries(parseKeybindings(raw))) {
    if (action === actionId) {
      return combo;
    }
  }
  return undefined;
}

/** Render a stored combo for the current platform (Cmd on macOS). */
export function displayKeyCombo(combo: string): string {
  const normalized = normalizeKeyCombo(combo);
  if (normalized === '') {
    return '';
  }
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return normalized
    .split('+')
    .map(part => {
      if (!isMac) {
        return part;
      }
      switch (part) {
        case 'Ctrl': return '⌘';
        case 'Shift': return '⇧';
        case 'Alt': return '⌥';
        case 'ArrowUp': return '↑';
        case 'ArrowDown': return '↓';
        case 'ArrowLeft': return '←';
        case 'ArrowRight': return '→';
        case 'Backspace': return '⌫';
        case 'Delete': return '⌦';
        case 'Enter': return '↩';
        default: return part;
      }
    })
    .join('+');
}
