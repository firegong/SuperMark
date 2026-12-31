import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { SuperMarkdownEngine } from '../src/modules/markdown-renderer/formats/markdownSuperSet/engine';
import { includeOptions, clearIncludeCache } from '../src/modules/markdown-renderer/preview/includeLoader';
import { renderLinks } from '../src/chrome/linksPanel';
import { exportDocumentWithPandoc, preprocessMarkdownForPandoc } from '../src/chrome/pandocExport';
import { createTemplateModal, expandTemplateVariables } from '../src/chrome/templateModal';
import { createSlideDeckOverlay, splitPreviewHtmlIntoSlides } from '../src/chrome/slidePreview';
import { getActiveTab, resetTabsForTesting } from '../src/chrome/documentTabs';
import { setUp } from './utils/editor';

describe('Phase 9 features: Note embeds (M7.4), Backlinks/Tags (M9.1), Pandoc (M9.2), Templates & Slides (M9.3)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    clearIncludeCache(true);
    setUp('');
    resetTabsForTesting();
    delete (window as unknown as { __markeditCurrentFolderPath?: unknown }).__markeditCurrentFolderPath;
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  afterEach(() => {
    document.body.innerHTML = '';
    clearIncludeCache(true);
    resetTabsForTesting();
    delete (window as unknown as { __markeditCurrentFolderPath?: unknown }).__markeditCurrentFolderPath;
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    delete (window as unknown as { nativeModules?: unknown }).nativeModules;
  });

  test('M7.4 renders ![[note]] and ![[note#heading]] embeds and blocks cycles', () => {
    const engine = new SuperMarkdownEngine();
    const files: Record<string, string> = {
      '/ws/guide.md': '---\ntitle: Guide\n---\n\n# Intro\nIntro text.\n\n## Architecture\nLayer details here.\n\n## Next\nOther section.\n',
      '/ws/cycle-a.md': '# A\n\n![[cycle-b]]\n',
      '/ws/cycle-b.md': '# B\n\n![[cycle-a]]\n',
    };
    const resolver = (p: string) => files[`/ws/${p}`] ?? null;

    const sectionHtml = engine.render('![[guide#Architecture]]', {
      documentPath: '/ws/index.md',
      includeResolver: resolver,
    });
    expect(sectionHtml).toContain('msm-note-embed');
    expect(sectionHtml).toContain('Architecture');
    expect(sectionHtml).toContain('Layer details here.');
    expect(sectionHtml).not.toContain('Intro text.');
    expect(sectionHtml).not.toContain('Other section.');

    const cycleHtml = engine.render('![[cycle-a]]', {
      documentPath: '/ws/index.md',
      includeResolver: resolver,
    });
    expect(cycleHtml).toContain('Circular note embed blocked');
  });

  test('M7.4 includeOptions activates for non-image ![[note]] embeds and resolves .md automatically', () => {
    (window as unknown as { nativeModules?: unknown }).nativeModules = {
      api: {
        getFileContent: jest.fn(async () => '# Note'),
        getFileInfo: jest.fn(async () => JSON.stringify({ filePath: '/ws/main.md' })),
      },
    };
    expect(includeOptions('See ![[architecture]] here.', () => {})).toBeDefined();
  });

  test('M9.1 Backlinks & Tags panel renders backlinks, unlinked mentions, and filters workspace tags', async () => {
    (window as unknown as { __markeditCurrentFolderPath?: string }).__markeditCurrentFolderPath = '/ws';
    const invoke = jest.fn(async (cmd: string) => {
      if (cmd === 'workspace_tags') {
        return [{
          tag: 'project/alpha',
          count: 1,
          files: [{ path: '/ws/plan.md', name: 'plan.md', relativePath: 'plan.md', line: 2 }],
        }];
      }
      if (cmd === 'workspace_backlinks') {
        return {
          targetPath: '/ws/arch.md',
          targetName: 'arch',
          incomingLinks: [{
            sourcePath: '/ws/plan.md',
            sourceName: 'plan.md',
            relativePath: 'plan.md',
            line: 5,
            excerpt: 'Uses [[arch]] module',
            linkText: 'arch',
          }],
          unlinkedMentions: [],
          fileTags: ['project/alpha'],
        };
      }
      return null;
    });
    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invoke } }).__TAURI_INTERNALS__ = { invoke };

    const container = document.createElement('div');
    document.body.appendChild(container);
    renderLinks(container);
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(container.textContent).toContain('Workspace #tags (1)');
    expect(container.textContent).toContain('#project (1)');
    expect(container.textContent).toContain('#alpha (1)');
    const chip = container.querySelector('.markedit-links-tag-chip') as HTMLButtonElement;
    chip.click();
    expect(container.textContent).toContain('plan.md');
  });

  test('M9.2 preprocessMarkdownForPandoc renders diagrams to staged assets and normalizes callouts', async () => {
    const md = [
      '> [!NOTE] Important Note',
      '> Body line',
      '',
      '```mermaid caption="Flow"',
      'flowchart LR',
      '  A --> B',
      '```',
    ].join('\n');

    const { stagedMarkdown, assets } = await preprocessMarkdownForPandoc(md, async () => 'AQID');
    expect(stagedMarkdown).toContain('> **NOTE: Important Note**');
    expect(stagedMarkdown).toContain('![Flow](__supermark_assets__/diagram-1.png)');
    expect(assets).toEqual([{ relativePath: '__supermark_assets__/diagram-1.png', base64Data: 'AQID' }]);
  });

  test('M9.3 template expansion replaces variables and places cursor offset cleanly', () => {
    const fixed = new Date(2026, 11, 16, 9, 5);
    const expanded = expandTemplateVariables(
      '# {{title}}\nFile: {{filename}}\nDate: {{date}} {{time}}\nBody: {{cursor}}end',
      { title: 'Phase 9 Plan', now: fixed },
    );
    expect(expanded.text).toBe('# Phase 9 Plan\nFile: phase-9-plan.md\nDate: 2026-12-16 09:05\nBody: end');
    expect(expanded.text.slice(expanded.cursorOffset)).toBe('end');

    const modal = createTemplateModal(() => {});
    document.body.appendChild(modal.element);
    const titleInput = modal.element.querySelector('.markedit-template-title-input') as HTMLInputElement;
    titleInput.value = 'Sprint Sync';
    titleInput.dispatchEvent(new Event('input'));
    const createBtn = modal.element.querySelector('.markedit-chrome-button-primary') as HTMLButtonElement;
    createBtn.click();
    expect(getActiveTab()?.title).toBe('Sprint Sync');
    expect(getActiveTab()?.editorState?.doc.toString()).toContain('# Sprint Sync');
  });

  test('M9.3 Slide Preview splits by hr or headings and navigates via keyboard', () => {
    const hrSlides = splitPreviewHtmlIntoSlides('<h1>One</h1><p>a</p><hr><h2>Two</h2><p>b</p>', 'auto');
    expect(hrSlides.length).toBe(2);
    expect(hrSlides[0]).toContain('One');
    expect(hrSlides[1]).toContain('Two');

    const headingSlides = splitPreviewHtmlIntoSlides('<h1>Intro</h1><p>x</p><h2>Details</h2><p>y</p>', 'auto');
    expect(headingSlides.length).toBe(2);

    const pane = document.createElement('div');
    const previewBody = document.createElement('div');
    previewBody.innerHTML = '<h1>Slide 1</h1><hr><h1>Slide 2</h1>';
    document.body.appendChild(pane);

    const onExit = jest.fn();
    const deck = createSlideDeckOverlay(pane, onExit);
    deck.updateFromPreviewBody(previewBody);
    expect(pane.querySelector('.markedit-slide-counter')?.textContent).toBe('1 / 2');

    deck.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(pane.querySelector('.markedit-slide-counter')?.textContent).toBe('2 / 2');
    expect(pane.querySelector('.markedit-slide-card')?.textContent).toContain('Slide 2');

    deck.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    deck.dispose();
  });

  test('M9.2 HWPX export exports natively without requiring pandoc_status', async () => {
    setUp('# HWPX Test\n\nBody text.');
    const called: string[] = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        called.push(cmd);
        if (cmd === 'choose_export_path') {
          return '/tmp/out.hwpx';
        }
        if (cmd === 'pandoc_export') {
          return { outputPath: '/tmp/out.hwpx', format: 'hwpx' };
        }
        return null;
      },
    };

    await exportDocumentWithPandoc('hwpx');
    expect(called).not.toContain('pandoc_status');
    expect(called).toContain('choose_export_path');
    expect(called).toContain('pandoc_export');
  });
});
