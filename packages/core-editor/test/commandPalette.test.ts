import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import {
  createCommandPalette,
  flattenFolderTree,
  fuzzyMatchScore,
  getRecentQuickOpenFiles,
  recordRecentQuickOpenFile,
  resolvePaletteMode,
} from '../src/chrome/commandPalette';
import { FolderNode } from '../src/chrome/sidebar';
import { KEYBINDING_ACTIONS, keyComboFromEvent, resolveKeybinding } from '../src/chrome/keybindings';

describe('commandPalette & Quick Open (M8.1)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    (globalThis as unknown as { MarkEdit?: unknown }).MarkEdit = { userSettings: {} };
  });

  afterEach(() => {
    document.body.innerHTML = '';
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  test('resolves prefix modes accurately', () => {
    expect(resolvePaletteMode('readme')).toEqual({ mode: 'file', query: 'readme' });
    expect(resolvePaletteMode('> export pdf')).toEqual({ mode: 'command', query: 'export pdf' });
    expect(resolvePaletteMode('  @ architecture')).toEqual({ mode: 'heading', query: 'architecture' });
    expect(resolvePaletteMode(':42')).toEqual({ mode: 'line', query: '42' });
  });

  test('scores word-boundary and consecutive fuzzy matches higher', () => {
    const exactBoundary = fuzzyMatchScore('cp', 'commandPalette.ts');
    const scattered = fuzzyMatchScore('cp', 'conceptual_plan.txt');
    expect(exactBoundary).not.toBeNull();
    expect(scattered).not.toBeNull();
    if (exactBoundary !== null && scattered !== null) {
      expect(exactBoundary.score).toBeGreaterThan(scattered.score);
    }
    expect(fuzzyMatchScore('xyz', 'readme.md')).toBeNull();
  });

  test('flattens folder tree keeping only supported document files', () => {
    const tree: FolderNode = {
      name: 'workspace',
      path: '/repo',
      is_dir: true,
      children: [
        { name: 'README.md', path: '/repo/README.md', is_dir: false, children: [] },
        { name: 'logo.png', path: '/repo/logo.png', is_dir: false, children: [] },
        {
          name: 'src',
          path: '/repo/src',
          is_dir: true,
          children: [
            { name: 'main.rs', path: '/repo/src/main.rs', is_dir: false, children: [] },
          ],
        },
      ],
    };

    const files = flattenFolderTree(tree);
    expect(files.map(f => f.relativePath)).toEqual(['README.md', 'src/main.rs']);
  });

  test('registers Ctrl+Alt+P and F1 defaults without breaking Ctrl+Shift+P', () => {
    const ids = KEYBINDING_ACTIONS.map(a => a.id);
    expect(ids).toContain('quickOpen');
    expect(ids).toContain('commandPalette');

    const f1Event = { key: 'F1', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false } as KeyboardEvent;
    expect(keyComboFromEvent(f1Event)).toBe('F1');
    expect(resolveKeybinding(undefined, f1Event)).toBe('commandPalette');

    const ctrlAltP = { key: 'p', ctrlKey: true, metaKey: false, altKey: true, shiftKey: false } as KeyboardEvent;
    expect(resolveKeybinding(undefined, ctrlAltP)).toBe('quickOpen');

    const ctrlShiftP = { key: 'P', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true } as KeyboardEvent;
    expect(resolveKeybinding(undefined, ctrlShiftP)).toBe('toggleSplitPreview');
  });

  test('ranks MRU recent files first in file mode and opens selected file', async () => {
    recordRecentQuickOpenFile('/repo/notes.md');
    expect(getRecentQuickOpenFiles()).toEqual(['/repo/notes.md']);

    const invoke = jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<void>>(async () => undefined);
    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invoke } }).__TAURI_INTERNALS__ = { invoke };

    let closed = false;
    const palette = createCommandPalette({
      onClose: () => {
        closed = true;
      },
      filesLoader: async () => [
        { name: 'alpha.md', path: '/repo/alpha.md', relativePath: 'alpha.md' },
        { name: 'notes.md', path: '/repo/notes.md', relativePath: 'notes.md' },
      ],
    });
    document.body.appendChild(palette.element);

    await new Promise(resolve => setTimeout(resolve, 0));

    const items = palette.element.querySelectorAll('.markedit-palette-item');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('notes.md');

    const input = palette.element.querySelector('input') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(closed).toBe(true);
    expect(invoke).toHaveBeenCalledWith('open_document', { path: '/repo/notes.md' });
  });

  test('executes commands in > mode with arrow navigation and displays shortcut badges', () => {
    const firstAction = jest.fn<() => void>();
    const secondAction = jest.fn<() => void>();
    let closed = false;

    const palette = createCommandPalette({
      initialValue: '>',
      onClose: () => {
        closed = true;
      },
      filesLoader: async () => [],
      commands: [
        { id: 'cmd1', category: 'File', label: 'Quick Open File', keybindingActionId: 'quickOpen', run: firstAction },
        { id: 'cmd2', category: 'Export', label: 'Export PDF', staticShortcut: 'Ctrl+E', run: secondAction },
      ],
    });
    document.body.appendChild(palette.element);

    const shortcuts = Array.from(palette.element.querySelectorAll('.markedit-palette-shortcut')).map(el => el.textContent);
    expect(shortcuts.length).toBe(2);

    const input = palette.element.querySelector('input') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(closed).toBe(true);
    expect(firstAction).not.toHaveBeenCalled();
    expect(secondAction).toHaveBeenCalledTimes(1);
  });
});
