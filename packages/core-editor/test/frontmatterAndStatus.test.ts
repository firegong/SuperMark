import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test, beforeEach, afterEach } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  applyFrontmatterProperties,
  initFrontmatterCard,
  parseFrontmatterBlock,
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

  test('inserts frontmatter at document top and updates existing YAML atomically', () => {
    const view = createEditorHost('# Heading\n\nParagraph');
    applyFrontmatterProperties(view, {
      title: 'Draft One',
      author: 'Alice',
      date: '2026-12-15',
      tags: ['alpha', 'beta'],
      syntax: 'super',
      extraLines: [],
    });

    expect(view.state.doc.toString()).toContain('title: Draft One');
    expect(view.state.doc.toString()).toContain('# Heading');

    const card = initFrontmatterCard(document.body);
    expect(card.hidden).toBe(false);
    expect(card.querySelector('.markedit-frontmatter-summary')?.textContent).toContain('Draft One');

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
