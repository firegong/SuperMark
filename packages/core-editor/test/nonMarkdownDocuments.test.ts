import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { Config } from '../src/config';
import { tryGetEditor } from '../src/common/utils';
import { isMarkdownFilePath, isSupportedDocumentPath, previewCodeLanguageForPath } from '../src/common/documentKind';
import { setDocumentPath } from '../src/common/documentPath';
import { setMarkdownPreviewMode } from '../src/chrome/markdownPreview';
import { setEditorLivePreview } from '../src/chrome/liveEditorPreview';
import { openFolder } from '../src/chrome/sidebar';
import { renderCodeDocumentHtml } from '../src/modules/markdown-renderer';
import { diagramBlockHtml } from '../src/modules/markdown-renderer/plugins/builtin';
import { resetEditor } from '../src/core';
import * as search from '../src/modules/search';

describe('Non-Markdown text & source files and diagram source copy', () => {
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    tryGetEditor()?.destroy();
    delete (window as { editor?: unknown }).editor;
    document.body.innerHTML = '<div id="editor"></div>';
    setDocumentPath(null);
    window.webModules = {
      core: {
        getEditorText: () => window.editor.state.doc.toString(),
      },
    } as unknown as typeof window.webModules;
    window.config = {
      theme: 'github-light',
      typewriterMode: false,
      focusMode: false,
      readOnlyMode: false,
      showLineNumbers: true,
      showActiveLineIndicator: false,
      lineWrapping: true,
      autoCharacterPairs: true,
      lineHeight: 1.5,
      fontSize: 14,
      fontFace: { family: 'monospace' },
      invisiblesBehavior: 'never',
      indentBehavior: 'never',
    } as unknown as Config;
    setEditorLivePreview(false);
  });

  afterEach(() => {
    setMarkdownPreviewMode('editor');
    setDocumentPath(null);
    tryGetEditor()?.destroy();
    delete (window as { editor?: unknown }).editor;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: originalClipboard,
    });
    jest.restoreAllMocks();
  });

  test('classifies Markdown vs source/text extensions consistently', () => {
    expect(isMarkdownFilePath(null)).toBe(true);
    expect(isMarkdownFilePath('')).toBe(true);
    expect(isMarkdownFilePath('C:\\docs\\readme.md')).toBe(true);
    expect(isMarkdownFilePath('/tmp/note.markdown')).toBe(true);
    expect(previewCodeLanguageForPath('C:\\docs\\readme.md')).toBeNull();

    expect(isMarkdownFilePath('src/main.rs')).toBe(false);
    expect(previewCodeLanguageForPath('src/main.rs')).toBe('rust');
    expect(previewCodeLanguageForPath('src/main.c')).toBe('c');
    expect(previewCodeLanguageForPath('include/header.h')).toBe('c');
    expect(previewCodeLanguageForPath('src/engine.cpp')).toBe('cpp');
    expect(previewCodeLanguageForPath('script.py')).toBe('python');
    expect(previewCodeLanguageForPath('notes.txt')).toBe('text');
    expect(previewCodeLanguageForPath('Dockerfile')).toBe('dockerfile');
  });

  test('renders non-Markdown text and source files as preview code blocks without Markdown headings', () => {
    const pyHtml = renderCodeDocumentHtml('# Python comment\ndef greet():\n    return "hi"\n', 'python');
    expect(pyHtml).toContain('markedit-preview-code-block');
    expect(pyHtml).toContain('markedit-preview-code-copy');
    expect(pyHtml).toContain('data-language="python"');
    expect(pyHtml).not.toContain('<h1');
    expect(pyHtml).toContain('tok-keyword');

    const rustHtml = renderCodeDocumentHtml('fn main() { println!("hi"); }', 'rust');
    expect(rustHtml).toContain('data-language="rust"');
    expect(rustHtml).toContain('tok-keyword');

    const cppHtml = renderCodeDocumentHtml('#include <iostream>\nint main() { return 0; }', 'cpp');
    expect(cppHtml).toContain('data-language="cpp"');
    expect(cppHtml).toContain('tok-');

    const txtHtml = renderCodeDocumentHtml('# Just plain text\n**not bold**', 'text');
    expect(txtHtml).toContain('data-language="text"');
    expect(txtHtml).toContain('markedit-preview-code-copy');
    expect(txtHtml).not.toContain('<h1');
    expect(txtHtml).not.toContain('<strong');
  });

  test('disables Markdown rendering and live preview in the editor for non-Markdown files', async () => {
    const sample = '# Heading or Comment\n\n**bold** and [ ] task\n';
    setEditorLivePreview(true);

    setDocumentPath('/tmp/script.py');
    await resetEditor(sample);

    const contentDom = window.editor.contentDOM;
    expect(contentDom.dataset.language).toBe('python');
    expect(contentDom.querySelector('.cm-md-heading1')).toBeNull();
    expect(contentDom.querySelector('.cm-md-bold')).toBeNull();
    expect(contentDom.querySelector('.cm-lp-heading')).toBeNull();

    setDocumentPath('/tmp/notes.txt');
    setEditorLivePreview(true);
    expect(window.editor.contentDOM.dataset.language).toBe('text');
    expect(window.editor.contentDOM.querySelector('.cm-md-heading1')).toBeNull();
    expect(window.editor.contentDOM.querySelector('.cm-lp-heading')).toBeNull();

    setDocumentPath('/tmp/note.md');
    expect(window.editor.contentDOM.dataset.language).toBe('markdown');
  });

  test('renders non-Markdown open files as code blocks in Markdown View preview', async () => {
    setDocumentPath('/tmp/main.rs');
    await resetEditor('# comment\nfn main() {}\n');
    setMarkdownPreviewMode('preview');

    const previewBody = document.querySelector('.markedit-preview-body');
    expect(previewBody).not.toBeNull();
    expect(previewBody?.querySelector('.markedit-preview-code-block')).not.toBeNull();
    expect(previewBody?.querySelector('.markedit-preview-code-lang')?.textContent).toBe('rust');
    expect(previewBody?.querySelector('.markedit-preview-code-copy')?.textContent).toBe('Copy');
    expect(previewBody?.querySelector('h1')).toBeNull();
  });

  test('diagram Source view includes a top-right Copy button that copies diagram source code', async () => {
    const writeText = jest.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const diagramCode = 'graph TD\nA[Start] --> B[End]';
    const html = diagramBlockHtml('mermaid', diagramCode, '<svg><rect /></svg>');
    expect(html).toContain('markedit-mermaid-source');
    expect(html).toContain('markedit-preview-code-block');
    expect(html).toContain('markedit-preview-code-copy');

    setDocumentPath('/tmp/diagram.md');
    await resetEditor(`\`\`\`mermaid\n${diagramCode}\n\`\`\`\n`);
    setMarkdownPreviewMode('preview');

    const toggleBtn = document.querySelector('.markedit-mermaid-toggle') as HTMLButtonElement | null;
    const copySourceBtn = document.querySelector('.markedit-mermaid-source .markedit-preview-code-copy') as HTMLButtonElement | null;
    expect(toggleBtn).not.toBeNull();
    expect(copySourceBtn).not.toBeNull();

    toggleBtn?.click();
    expect(document.querySelector('.markedit-preview-mermaid')?.classList.contains('is-source-visible')).toBe(true);

    copySourceBtn?.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith(diagramCode);
  });

  test('unsupported files in the sidebar file tree cannot be selected or opened', async () => {
    expect(isSupportedDocumentPath('/tmp/readme.md')).toBe(true);
    expect(isSupportedDocumentPath('/tmp/main.rs')).toBe(true);
    expect(isSupportedDocumentPath('/tmp/notes.txt')).toBe(true);
    expect(isSupportedDocumentPath('/tmp/Dockerfile')).toBe(true);
    expect(isSupportedDocumentPath('/tmp/logo.png')).toBe(false);
    expect(isSupportedDocumentPath('/tmp/manual.pdf')).toBe(false);
    expect(isSupportedDocumentPath('/tmp/tool.exe')).toBe(false);
    expect(isSupportedDocumentPath('/tmp/bundle.zip')).toBe(false);

    const invokeMock = jest.fn(async (cmd: string, _args?: Record<string, unknown>) => {
      if (cmd === 'list_folder_tree') {
        return {
          name: 'Workspace',
          path: '/workspace',
          is_dir: true,
          children: [
            { name: 'README.md', path: '/workspace/README.md', is_dir: false, children: [] },
            { name: 'main.rs', path: '/workspace/main.rs', is_dir: false, children: [] },
            { name: 'logo.png', path: '/workspace/logo.png', is_dir: false, children: [] },
            { name: 'tool.exe', path: '/workspace/tool.exe', is_dir: false, children: [] },
          ],
        };
      }
      return null;
    });
    (window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invokeMock } }).__TAURI_INTERNALS__ = {
      invoke: invokeMock,
    };

    setDocumentPath('/workspace/README.md');
    await openFolder('/workspace');

    const readmeItem = document.querySelector('.markedit-filetree-file[data-path="/workspace/README.md"]') as HTMLElement | null;
    const rustItem = document.querySelector('.markedit-filetree-file[data-path="/workspace/main.rs"]') as HTMLElement | null;
    const pngItem = document.querySelector('.markedit-filetree-file[data-path="/workspace/logo.png"]') as HTMLElement | null;
    const exeItem = document.querySelector('.markedit-filetree-file[data-path="/workspace/tool.exe"]') as HTMLElement | null;

    expect(readmeItem?.classList.contains('is-active')).toBe(true);
    expect(rustItem?.classList.contains('is-unsupported')).toBe(false);
    expect(pngItem?.classList.contains('is-unsupported')).toBe(false);
    expect(exeItem?.classList.contains('is-unsupported')).toBe(true);
    expect(exeItem?.getAttribute('aria-disabled')).toBe('true');

    exeItem?.click();
    expect(invokeMock).not.toHaveBeenCalledWith('open_document', expect.anything());
    expect(exeItem?.classList.contains('is-active')).toBe(false);
    expect(readmeItem?.classList.contains('is-active')).toBe(true);

    pngItem?.click();
    await Promise.resolve();
    expect(document.body.classList.contains('markedit-viewing-image')).toBe(true);

    rustItem?.click();
    await Promise.resolve();
    expect(invokeMock).toHaveBeenCalledWith('open_document', { path: '/workspace/main.rs' });
  });

  test('Find navigation scrolls built-in preview in split and preview modes', async () => {
    const lines = [
      '# Title',
      'targetWord near top',
      ...Array.from({ length: 80 }, (_, index) => `Paragraph line ${index + 1}`),
      'targetWord near bottom',
    ];
    setDocumentPath('/workspace/note.md');

    for (const mode of ['split', 'preview'] as const) {
      await resetEditor(lines.join('\n'), { anchor: 0, head: 0 });
      setMarkdownPreviewMode(mode);
      const previewBody = document.querySelector<HTMLElement>('.markedit-preview-body');
      expect(previewBody).not.toBeNull();
      if (!previewBody) {
        continue;
      }

      Object.defineProperty(previewBody, 'scrollHeight', { value: 2000, configurable: true });
      Object.defineProperty(previewBody, 'clientHeight', { value: 400, configurable: true });
      previewBody.scrollTop = 0;

      search.updateQuery({
        search: 'targetWord',
        caseSensitive: false,
        diacriticInsensitive: false,
        wholeWord: false,
        literal: true,
        regexp: false,
        refocus: false,
      });

      search.findNext('targetWord');
      const topMatchScroll = previewBody.scrollTop;

      search.findNext('targetWord');
      const bottomMatchScroll = previewBody.scrollTop;
      expect(bottomMatchScroll).toBeGreaterThan(topMatchScroll);
      expect(bottomMatchScroll).toBeGreaterThan(1000);

      search.findPrevious('targetWord');
      expect(previewBody.scrollTop).toBeLessThan(bottomMatchScroll);
    }

    setMarkdownPreviewMode('editor');
  });
});
