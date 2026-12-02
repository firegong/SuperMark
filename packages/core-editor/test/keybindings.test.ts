import { describe, expect, test } from '@jest/globals';
import {
  KEYBINDING_ACTIONS,
  actionForCombo,
  displayKeyCombo,
  effectiveKeybindings,
  keyComboFromEvent,
  normalizeKeyCombo,
  parseKeybindings,
  resolveKeybinding,
} from '../src/chrome/keybindings';

// jsdom does not set modifier-derived `key` values for us; build a minimal event shape.
function keyEvent(key: string, init: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}): KeyboardEvent {
  return {
    key,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
  } as KeyboardEvent;
}

describe('keybindings', () => {
  test('normalizes modifier order, aliases and key case', () => {
    expect(normalizeKeyCombo('shift+ctrl+p')).toBe('Ctrl+Shift+P');
    expect(normalizeKeyCombo('cmd+option+ArrowUp')).toBe('Ctrl+Alt+ArrowUp');
    expect(normalizeKeyCombo('esc')).toBe('Escape');
    expect(normalizeKeyCombo('Ctrl+')).toBe('');
    expect(normalizeKeyCombo('Ctrl+A+B')).toBe('');
  });

  test('parses stored JSON defensively', () => {
    expect(parseKeybindings('')).toEqual({});
    expect(parseKeybindings('not json')).toEqual({});
    expect(parseKeybindings('[]')).toEqual({});
    expect(parseKeybindings('{"ctrl+f":"notAnAction","Ctrl+G":"gotoLine","Ctrl+X":"openFind"}')).toEqual({
      'Ctrl+G': 'gotoLine',
      'Ctrl+X': 'openFind',
    });
  });

  test('defaults are present and the user override moves the action', () => {
    const defaults = effectiveKeybindings('{}');
    expect(defaults['Ctrl+F']).toBe('openFind');
    expect(defaults['Ctrl+Shift+P']).toBe('toggleSplitPreview');

    const custom = effectiveKeybindings('{"Ctrl+Shift+Y":"openFind"}');
    expect(custom['Ctrl+F']).toBeUndefined();
    expect(custom['Ctrl+Shift+Y']).toBe('openFind');
    // Other actions keep their defaults.
    expect(custom['Ctrl+Shift+P']).toBe('toggleSplitPreview');
  });

  test('a combo runs exactly one action', () => {
    const bindings = effectiveKeybindings('{"Ctrl+Shift+P":"openFind"}');
    expect(bindings['Ctrl+Shift+P']).toBe('openFind');
    // The displaced action is unassigned rather than running alongside.
    expect(Object.keys(bindings).filter(combo => bindings[combo] === 'toggleSplitPreview')).toEqual([]);
  });

  test('user entries replace the previous combo for that action', () => {
    const bindings = effectiveKeybindings('{"Ctrl+F":"gotoLine","Ctrl+G":"openFind"}');
    // openFind moved to Ctrl+G, so Ctrl+F belongs to gotoLine only.
    expect(actionForCombo('{"Ctrl+F":"gotoLine","Ctrl+G":"openFind"}', 'Ctrl+F')).toBe('gotoLine');
    expect(bindings['Ctrl+G']).toBe('openFind');
  });

  test('records combos from keydown events', () => {
    expect(keyComboFromEvent(keyEvent('p', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+P');
    expect(keyComboFromEvent(keyEvent('P', { metaKey: true, shiftKey: true }))).toBe('Ctrl+Shift+P');
    expect(keyComboFromEvent(keyEvent('F5'))).toBe('F5');
    expect(keyComboFromEvent(keyEvent('p'))).toBeNull();
    expect(keyComboFromEvent(keyEvent('Shift', { shiftKey: true }))).toBeNull();
    expect(keyComboFromEvent(keyEvent('Escape'))).toBeNull();
  });

  test('resolves the action for an event including user overrides', () => {
    expect(resolveKeybinding('{}', keyEvent('f', { metaKey: true }))).toBe('openFind');
    expect(resolveKeybinding('{"Ctrl+Shift+S":"toggleSidebar"}', keyEvent('s', { ctrlKey: true, shiftKey: true }))).toBe('toggleSidebar');
    expect(resolveKeybinding('{"Ctrl+Shift+S":"toggleSidebar"}', keyEvent('f', { ctrlKey: true }))).toBe('openFind');
    expect(resolveKeybinding('{}', keyEvent('z', { ctrlKey: true }))).toBeUndefined();
  });

  test('every action id is unique and defaults are valid combos', () => {
    const ids = KEYBINDING_ACTIONS.map(action => action.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const action of KEYBINDING_ACTIONS) {
      if (action.defaultCombo !== '') {
        expect(normalizeKeyCombo(action.defaultCombo)).not.toBe('');
      }
    }
  });

  test('display combos use platform symbols only on macOS', () => {
    const platform = Object.getOwnPropertyDescriptor(window.navigator, 'platform');
    Object.defineProperty(window.navigator, 'platform', { value: 'MacIntel', configurable: true });
    expect(displayKeyCombo('Ctrl+Shift+P')).toBe('⌘+⇧+P');
    Object.defineProperty(window.navigator, 'platform', { value: 'Win32', configurable: true });
    expect(displayKeyCombo('Ctrl+Shift+P')).toBe('Ctrl+Shift+P');
    if (platform !== undefined) {
      Object.defineProperty(window.navigator, 'platform', platform);
    }
  });
});
