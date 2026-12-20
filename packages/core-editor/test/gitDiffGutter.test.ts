import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { computeGitLineChanges, gitDiffGutterExtension, notifyGitStateChanged } from '../src/chrome/gitDiffGutter';
import { setDocumentPath } from '../src/common/documentPath';

describe('gitDiffGutter', () => {
  test('computeGitLineChanges handles identical, CRLF, added, modified, and deleted lines', () => {
    expect(computeGitLineChanges('a\nb\nc\n', 'a\nb\nc\n').size).toBe(0);
    expect(computeGitLineChanges('a\r\nb\r\nc\r\n', 'a\nb\nc\n').size).toBe(0);

    // Added line in the middle
    const added = computeGitLineChanges('line1\nline2\n', 'line1\ninserted\nline2\n');
    expect(added.get(2)).toBe('added');
    expect(added.size).toBe(1);

    // Modified line
    const modified = computeGitLineChanges('line1\nold\nline3\n', 'line1\nnew\nline3\n');
    expect(modified.get(2)).toBe('modified');
    expect(modified.size).toBe(1);

    // Modified + extra added line in same hunk
    const modAdd = computeGitLineChanges('a\nb\nc\n', 'a\nb-edited\nextra\nc\n');
    expect(modAdd.get(2)).toBe('modified');
    expect(modAdd.get(3)).toBe('added');
    expect(modAdd.size).toBe(2);

    // Deleted line marks preceding anchor line
    const deleted = computeGitLineChanges('a\nb\nc\n', 'a\nc\n');
    expect(deleted.get(1)).toBe('deleted');
    expect(deleted.size).toBe(1);

    // Deleted first line anchors at line 1
    const deletedTop = computeGitLineChanges('first\nsecond\n', 'second\n');
    expect(deletedTop.get(1)).toBe('deleted');
    expect(deletedTop.size).toBe(1);
  });

  describe('EditorView gutter integration', () => {
    let host: HTMLDivElement;
    let view: EditorView | null = null;

    beforeEach(() => {
      host = document.createElement('div');
      document.body.appendChild(host);
    });

    afterEach(() => {
      view?.destroy();
      view = null;
      host.remove();
      setDocumentPath(null);
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
      delete (window as unknown as { __markeditCurrentFolderPath?: unknown }).__markeditCurrentFolderPath;
    });

    test('renders modified and added gutter markers next to line numbers and clears after commit', async () => {
      let headContent = 'alpha\nbeta\ngamma\n';
      (window as unknown as { __markeditCurrentFolderPath?: string }).__markeditCurrentFolderPath = '/repo';
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
        invoke: async (cmd: string) => {
          if (cmd === 'git_file_head_content') {
            return { inRepo: true, tracked: true, content: headContent };
          }
          return null;
        },
      };
      setDocumentPath('/repo/note.md');

      view = new EditorView({
        state: EditorState.create({
          doc: 'alpha\nbeta-edited\ngamma\ndelta\n',
          extensions: [lineNumbers(), gitDiffGutterExtension()],
        }),
        parent: host,
      });

      await new Promise(resolve => setTimeout(resolve, 30));

      const gutterEl = host.querySelector('.cm-git-diff-gutter');
      expect(gutterEl).not.toBeNull();
      expect(host.querySelectorAll('.cm-git-diff-marker.is-modified').length).toBeGreaterThanOrEqual(1);
      expect(host.querySelectorAll('.cm-git-diff-marker.is-added').length).toBeGreaterThanOrEqual(1);

      // Simulate commit updating HEAD to match current editor content
      headContent = 'alpha\nbeta-edited\ngamma\ndelta\n';
      notifyGitStateChanged();
      await new Promise(resolve => setTimeout(resolve, 30));

      // Only the hidden initialSpacer remains; no active line diff markers
      const activeMarkers = Array.from(host.querySelectorAll('.cm-git-diff-gutter .cm-gutterElement'))
        .filter(el => (el as HTMLElement).style.visibility !== 'hidden')
        .flatMap(el => Array.from(el.querySelectorAll('.cm-git-diff-marker')));
      expect(activeMarkers.length).toBe(0);
    });
  });
});
