import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import * as editor from './utils/editor';
import { initSidebar, refreshOutline, setActiveTab } from '../src/chrome/sidebar';
import { attachOverlayScrollIndicator } from '../src/chrome/scrollIndicator';
import {
  captureViewportCenterLine,
  setMarkdownPreviewMode,
} from '../src/chrome/markdownPreview';
import {
  applySidebarFontFamily,
  applySidebarFontSize,
  applyUiFontSize,
  createSettingsModal,
  getSystemDisplayFontSize,
} from '../src/chrome/settingsModal';

describe('Outline navigation, overlay scroll indicator, center-anchored mode switch, and system font size', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    const editorDiv = document.createElement('div');
    editorDiv.id = 'editor';
    document.body.appendChild(editorDiv);
    setMarkdownPreviewMode('editor');
  });

  afterEach(() => {
    setMarkdownPreviewMode('editor');
    delete (window as unknown as { __SUPERMARK_SYSTEM_FONT_SIZE__?: number }).__SUPERMARK_SYSTEM_FONT_SIZE__;
    document.body.innerHTML = '';
    jest.useRealTimers();
  });

  test('Outline click navigates to exact CodeMirror line offset even when source text had CRLF', () => {
    const rawCrlf = '# Heading 1\r\nLine A\r\nLine B\r\n## Heading 2\r\nLine C\r\n### Heading 3\r\nEnd';
    editor.setUp(rawCrlf);
    // Simulate host returning CRLF text while CodeMirror state.doc uses LF internally.
    window.webModules = {
      core: { getEditorText: () => rawCrlf },
    } as unknown as typeof window.webModules;

    initSidebar();
    setActiveTab('outline');
    refreshOutline();

    const items = document.querySelectorAll<HTMLElement>('.markedit-outline-item');
    expect(items.length).toBe(3);

    // Click "### Heading 3" (0-based line 5 -> 1-based line 6 in CodeMirror)
    items[2].click();
    const expectedPos = window.editor.state.doc.line(6).from;
    expect(window.editor.state.selection.main.head).toBe(expectedPos);
  });

  test('overlay scroll indicator is hidden at rest, visible while scrolling, and fades out after idle', () => {
    jest.useFakeTimers();

    const host = document.createElement('div');
    const scroller = document.createElement('div');
    host.appendChild(scroller);
    document.body.appendChild(host);

    Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true });
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000, configurable: true });
    scroller.scrollTop = 400;

    const detach = attachOverlayScrollIndicator(scroller);
    const track = host.querySelector<HTMLElement>('.markedit-overlay-scrollbar');
    const thumb = host.querySelector<HTMLElement>('.markedit-overlay-scrollbar-thumb');
    expect(track).not.toBeNull();
    expect(thumb).not.toBeNull();
    expect(track?.classList.contains('is-visible')).toBe(false);

    scroller.dispatchEvent(new Event('scroll'));
    expect(track?.classList.contains('is-visible')).toBe(true);
    expect(thumb?.style.height).not.toBe('');
    expect(thumb?.style.transform).toContain('translateY(');

    jest.advanceTimersByTime(1000);
    expect(track?.classList.contains('is-visible')).toBe(false);

    detach();
    expect(host.querySelector('.markedit-overlay-scrollbar')).toBeNull();
  });

  test('captures viewport center line and preserves it across view mode transitions', () => {
    const lines = Array.from({ length: 100 }, (_, i) => (i % 10 === 0 ? `## Section ${i}` : `Paragraph line ${i}`));
    editor.setUp(lines.join('\n'));

    const scroller = window.editor.scrollDOM;
    Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true });
    Object.defineProperty(scroller, 'scrollHeight', { value: 1400, configurable: true });
    // Scroll so the center of the 200px viewport is at 700px (~line 50 in CodeMirror's 14px line height).
    scroller.scrollTop = 600;

    const captured = captureViewportCenterLine();
    expect(captured).toBeGreaterThan(40);
    expect(captured).toBeLessThan(60);

    setMarkdownPreviewMode('preview');
    setMarkdownPreviewMode('editor');

    // Center line should remain near 50 (~600px scrollTop, not reset to 0).
    expect(scroller.scrollTop).toBeGreaterThan(450);
  });

  test('getSystemDisplayFontSize respects native host display font size override', () => {
    (window as unknown as { __SUPERMARK_SYSTEM_FONT_SIZE__?: number }).__SUPERMARK_SYSTEM_FONT_SIZE__ = 19;
    expect(getSystemDisplayFontSize()).toBe(19);
  });

  test('applyUiFontSize scales chrome typography variables and Window settings exposes UI Font Size control', () => {
    (window as unknown as { __SUPERMARK_SYSTEM_FONT_SIZE__?: number }).__SUPERMARK_SYSTEM_FONT_SIZE__ = 17;

    expect(applyUiFontSize(20)).toBe(20);
    expect(document.documentElement.style.getPropertyValue('--chrome-ui-font-size')).toBe('20px');
    expect(document.documentElement.style.getPropertyValue('--chrome-ui-font-sm')).toBe('18px');

    expect(applyUiFontSize(0)).toBe(17);
    expect(document.documentElement.style.getPropertyValue('--chrome-ui-font-size')).toBe('17px');

    const modal = createSettingsModal('window', () => {});
    document.body.appendChild(modal.element);
    expect(modal.element.textContent).toContain('Interface Typography');
    expect(modal.element.textContent).toContain('UI Font Size (px)');
    expect(modal.element.textContent).toContain('Use System Default (17px)');
    expect(modal.element.textContent).toContain('Folder Tree & Sidebar Typography');
    expect(modal.element.textContent).toContain('Folder Tree Font');
    expect(modal.element.textContent).toContain('Folder Tree Font Size (px)');
    modal.element.remove();

    expect(applySidebarFontSize(15)).toBe(15);
    expect(document.documentElement.style.getPropertyValue('--chrome-sidebar-font-size')).toBe('15px');
    expect(applySidebarFontSize(0)).toBe(0);
    expect(document.documentElement.style.getPropertyValue('--chrome-sidebar-font-size')).toBe('');

    expect(applySidebarFontFamily('D2Coding')).toContain('D2Coding');
    expect(document.documentElement.style.getPropertyValue('--chrome-sidebar-font-family')).toContain('D2Coding');
    expect(applySidebarFontFamily('')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--chrome-sidebar-font-family')).toBe('');
  });
});
