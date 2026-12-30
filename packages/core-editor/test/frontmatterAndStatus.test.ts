import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  createFrontmatterModal,
  hasActiveDocumentFrontmatter,
  parseFrontmatterBlock,
  removeFrontmatterBlock,
  serializeFrontmatterBlock,
} from '../src/chrome/frontmatterCard';
import {
  estimateReadingMinutes,
  getWordTarget,
  initStatusBar,
  setWordTarget,
  updateStatusBar,
} from '../src/chrome/statusBar';
import { setDocumentPath } from '../src/common/documentPath';

function createEditorHost(doc: string): EditorView {
  const host = document.createElement('div');
  host.id = 'editor';
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({ doc }),
    parent: host,
  });
  (window as unknown as { editor?: EditorView }).editor = view;
  return view;
}

describe('Frontmatter Properties Card & Reading Goals (M8.5)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    setDocumentPath('/repo/article.md');
  });

  afterEach(() => {
    setDocumentPath(null);
    delete (window as unknown as { editor?: EditorView }).editor;
    document.body.innerHTML = '';
  });

  test('parses and serializes YAML frontmatter while preserving unknown keys and comments', () => {
    const doc = [
      '---',
      '# Custom comment',
      'title: "SuperMark Guide"',
      'author: Jane Doe',
      'date: 2026-12-15',
      'tags: [markdown, editor]',
      'syntax: super',
      'custom_meta:',
      '  nested: true',
      '---',
      '',
      '# Body Heading',
    ].join('\n');

    const parsed = parseFrontmatterBlock(doc);
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.properties.title).toBe('SuperMark Guide');
    expect(parsed.properties.author).toBe('Jane Doe');
    expect(parsed.properties.date).toBe('2026-12-15');
    expect(parsed.properties.tags).toEqual(['markdown', 'editor']);
    expect(parsed.properties.syntax).toBe('super');
    expect(parsed.properties.extraLines).toEqual([
      '# Custom comment',
      'custom_meta:',
      '  nested: true',
    ]);

    const serialized = serializeFrontmatterBlock({
      ...parsed.properties,
      title: 'Updated: Title',
    });
    expect(serialized).toContain('title: "Updated: Title"');
    expect(serialized).toContain('custom_meta:\n  nested: true');
    expect(serialized).toContain('# Custom comment');
  });

  test('inserts, edits via modal, and removes YAML frontmatter cleanly', () => {
    const view = createEditorHost('# Heading\n\nParagraph');
    expect(hasActiveDocumentFrontmatter()).toBe(false);

    let closed = false;
    const modal = createFrontmatterModal({ onClose: () => { closed = true; } });
    document.body.appendChild(modal.element);

    const inputs = modal.element.querySelectorAll<HTMLInputElement>('input');
    inputs[0].value = 'Draft One';
    inputs[1].value = 'Alice';
    inputs[2].value = '2026-12-15';
    inputs[3].value = 'alpha, beta';
    const select = modal.element.querySelector<HTMLSelectElement>('select');
    if (select !== null) select.value = 'super';
    const extra = modal.element.querySelector<HTMLTextAreaElement>('textarea');
    if (extra !== null) extra.value = 'custom_key: true';

    const applyBtn = modal.element.querySelector<HTMLButtonElement>('.markedit-chrome-action-button');
    applyBtn?.click();

    expect(closed).toBe(true);
    expect(hasActiveDocumentFrontmatter()).toBe(true);
    const updated = view.state.doc.toString();
    expect(updated).toContain('title: Draft One');
    expect(updated).toContain('author: Alice');
    expect(updated).toContain('tags: [alpha, beta]');
    expect(updated).toContain('custom_key: true');
    expect(updated).toContain('# Heading');

    // Re-open modal: Remove YAML button is shown and strips frontmatter cleanly.
    const modal2 = createFrontmatterModal({ onClose: () => {} });
    document.body.appendChild(modal2.element);
    const removeBtn = modal2.element.querySelector<HTMLButtonElement>('.markedit-frontmatter-remove-btn');
    expect(removeBtn).not.toBeNull();
    removeBtn?.click();
    expect(hasActiveDocumentFrontmatter()).toBe(false);
    expect(view.state.doc.toString()).toBe('# Heading\n\nParagraph');

    expect(removeFrontmatterBlock(view)).toBe(false);

    // Ensure entrypoint no longer mounts the removed top Properties bar.
    const entrySrc = fs.readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8');
    expect(entrySrc).not.toContain('initFrontmatterCard');

    view.destroy();
  });

  test('computes reading time and updates status bar word target progress', () => {
    expect(estimateReadingMinutes(0)).toBe(0);
    expect(estimateReadingMinutes(120)).toBe(1);
    expect(estimateReadingMinutes(450)).toBe(2);

    const words = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
    const view = createEditorHost(words);

    const bar = initStatusBar(document.body);
    setWordTarget(250, '/repo/article.md');
    expect(getWordTarget('/repo/article.md')).toBe(250);

    updateStatusBar();
    const text = bar.textContent;
    expect(text).toContain('300 words');
    expect(text).toContain('~2 min read');
    expect(text).toContain('Goal 300/250 (120%)');

    const goalBtn = bar.querySelector('.is-goal-reached');
    expect(goalBtn).not.toBeNull();
    view.destroy();
  });

  test('editor container uses 100% height instead of 100vh so Properties and Tabs do not clip scroll', () => {
    const baseCss = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
    const sidebarCss = fs.readFileSync(path.resolve(__dirname, '../src/chrome/sidebar.css'), 'utf8');
    expect(baseCss).toContain('.cm-editor {\n  height: 100%;\n  min-height: 0;');
    expect(baseCss).not.toContain('.cm-editor {\n  height: 100vh;');
    expect(sidebarCss).toContain('#editor > .cm-editor {\n  flex: 1 1 0;\n  min-height: 0;\n  height: 100%;');
  });
});
