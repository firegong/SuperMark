import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import * as editor from './utils/editor';
import { history, undo } from '@codemirror/commands';
import {
  addOutlineHeading,
  canMoveOutlineSection,
  changeOutlineHeadingLevel,
  deleteOutlineHeading,
  moveOutlineSection,
  parseOutlineHeadings,
  renameOutlineHeading,
  reorderOutlineSection,
} from '../src/chrome/outlineEditor';
import { initSidebar, refreshOutline, setActiveTab } from '../src/chrome/sidebar';

describe('outlineEditor pure transforms', () => {
  test('parses ATX headings while skipping YAML frontmatter and fenced code blocks', () => {
    const doc = [
      '---',
      '# not a heading in yaml',
      'title: Demo',
      '---',
      '',
      '# Chapter 1',
      'Intro text.',
      '```bash',
      '# bash comment',
      'echo hi',
      '```',
      '## Section 1.1',
      'Sub text.',
      '## Section 1.2',
      'More text.',
      '# Chapter 2',
      'End.',
    ].join('\n');

    const headings = parseOutlineHeadings(doc);
    expect(headings.map(h => ({ level: h.level, text: h.text }))).toEqual([
      { level: 1, text: 'Chapter 1' },
      { level: 2, text: 'Section 1.1' },
      { level: 2, text: 'Section 1.2' },
      { level: 1, text: 'Chapter 2' },
    ]);
    // Chapter 1 spans through Section 1.2 line 14 (right before Chapter 2 on line 15)
    expect(headings[0].sectionEndLine).toBe(14);
    expect(headings[1].sectionEndLine).toBe(12);
    expect(headings[2].sectionEndLine).toBe(14);
    expect(headings[3].sectionEndLine).toBe(16);
  });

  test('renames heading text while preserving heading level', () => {
    const doc = '# Alpha\n\nBody\n\n## Beta\n';
    const edit = renameOutlineHeading(doc, 1, 'Beta Revised');
    expect(edit).not.toBeNull();
    if (edit === null) return;
    const updated = doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to);
    expect(updated).toBe('# Alpha\n\nBody\n\n## Beta Revised\n');
  });

  test('promotes and demotes heading and optional subtree clamped to H1-H6', () => {
    const doc = '# Root\n\n## Parent\n\n### Child\n\n###### Deep';
    const demoteSubtree = changeOutlineHeadingLevel(doc, 1, 1, true);
    expect(demoteSubtree?.insert).toBe('# Root\n\n### Parent\n\n#### Child\n\n###### Deep');

    const promoteRoot = changeOutlineHeadingLevel(doc, 0, -1, false);
    expect(promoteRoot).toBeNull();

    const demoteDeep = changeOutlineHeadingLevel(doc, 3, 1, false);
    expect(demoteDeep).toBeNull();
  });

  test('moves full sections up and down across siblings and respects boundaries', () => {
    const doc = [
      '# One',
      'Body 1',
      '',
      '## Sub 1',
      'Sub body 1',
      '',
      '# Two',
      'Body 2',
    ].join('\n');

    const headings = parseOutlineHeadings(doc);
    expect(canMoveOutlineSection(headings, 0, 'up')).toBe(false);
    expect(canMoveOutlineSection(headings, 0, 'down')).toBe(true);
    expect(canMoveOutlineSection(headings, 1, 'down')).toBe(false);

    const movedDown = moveOutlineSection(doc, 0, 'down');
    expect(movedDown?.insert).toBe([
      '# Two',
      'Body 2',
      '',
      '# One',
      'Body 1',
      '',
      '## Sub 1',
      'Sub body 1',
    ].join('\n'));
    if (movedDown === null) return;

    const movedBackUp = moveOutlineSection(movedDown.insert, 1, 'up');
    expect(movedBackUp?.insert).toBe(doc);
  });

  test('reorderOutlineSection rejects dropping a section inside its own subtree', () => {
    const doc = '# Parent\n\n## Child\n\n# Sibling';
    expect(reorderOutlineSection(doc, 0, 1, 'after')).toBeNull();
    const reordered = reorderOutlineSection(doc, 2, 0, 'before');
    expect(reordered?.insert).toBe('# Sibling\n\n# Parent\n\n## Child');
  });

  test('adds heading and deletes heading line without losing body text', () => {
    const doc = '# Title\n\nParagraph text.';
    const added = addOutlineHeading(doc, 0, { level: 2, title: 'Details' });
    expect(added.insert).toBe('# Title\n\nParagraph text.\n\n## Details\n');

    const deleted = deleteOutlineHeading(added.insert, 0);
    expect(deleted?.insert).toContain('Paragraph text.');
    expect(deleted?.insert).not.toContain('# Title');
    expect(deleted?.insert).toContain('## Details');
  });
});

describe('Editable Outline Sidebar UI', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);
    editor.setUp('# First\n\nBody 1\n\n## Second\n\nBody 2\n\n## Third\n\nBody 3', history());
    initSidebar();
    setActiveTab('outline');
    refreshOutline();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('clicking navigates editor cursor and toolbar edits document undoably', () => {
    const items = document.querySelectorAll<HTMLElement>('.markedit-outline-item');
    expect(items.length).toBe(3);

    // Click navigates cursor directly to "## Second"
    items[1].click();
    const secondHeading = parseOutlineHeadings(window.editor.state.doc.toString())[1];
    expect(window.editor.state.selection.main.head).toBe(secondHeading.from);
    expect(items[1].classList.contains('is-selected')).toBe(true);

    // Promote "## Second" -> "# Second"
    const promoteBtn = document.querySelector<HTMLButtonElement>('[data-outline-action="promote"]');
    expect(promoteBtn?.disabled).toBe(false);
    promoteBtn?.click();
    expect(window.editor.state.doc.toString()).toContain('# Second');

    // Undo restores "## Second"
    expect(undo(window.editor)).toBe(true);
    expect(window.editor.state.doc.toString()).toContain('## Second');
    refreshOutline();

    // Re-select second heading and move it down past "## Third"
    document.querySelectorAll<HTMLElement>('.markedit-outline-item')[1].click();
    document.querySelector<HTMLButtonElement>('[data-outline-action="move-down"]')?.click();
    const afterMove = parseOutlineHeadings(window.editor.state.doc.toString());
    expect(afterMove.map(h => h.text)).toEqual(['First', 'Third', 'Second']);

    // Inline rename selected heading ("Second" -> "Final")
    document.querySelector<HTMLButtonElement>('[data-outline-action="rename"]')?.click();
    const renameInput = document.querySelector<HTMLInputElement>('.markedit-outline-inline-input');
    expect(renameInput).not.toBeNull();
    if (renameInput === null) return;
    renameInput.value = 'Final';
    renameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(parseOutlineHeadings(window.editor.state.doc.toString()).map(h => h.text)).toEqual([
      'First',
      'Third',
      'Final',
    ]);

    // Remove heading line preserves body text
    document.querySelectorAll<HTMLButtonElement>('[data-outline-action="delete"]')[0].click();
    expect(window.editor.state.doc.toString()).toContain('Body 2');
    expect(window.editor.state.doc.toString()).not.toContain('## Final');
  });
});
