import { describe, expect, test } from '@jest/globals';
import { isPdfFilePath } from '../src/common/documentKind';
import {
  closeTab,
  getActiveTab,
  getOpenTabs,
  getOpenTabTextMap,
  openDocumentInTab,
  openPdfInTab,
  switchTab,
} from '../src/chrome/documentTabs';

describe('PDF viewer tab support', () => {
  test('isPdfFilePath identifies PDF files case-insensitively', () => {
    expect(isPdfFilePath('/docs/manual.pdf')).toBe(true);
    expect(isPdfFilePath('/docs/REPORT.PDF')).toBe(true);
    expect(isPdfFilePath('C:\\books\\guide.pdf')).toBe(true);
    expect(isPdfFilePath('/docs/readme.md')).toBe(false);
    expect(isPdfFilePath('/docs/notes.txt')).toBe(false);
    expect(isPdfFilePath(null)).toBe(false);
    expect(isPdfFilePath(undefined)).toBe(false);
  });

  test('openPdfInTab opens, deduplicates, toggles viewer class, excludes from text map, and closes cleanly', async () => {
    document.body.innerHTML = '<div id="markedit-main-area"><div id="editor"></div></div>';

    const mdTab = await openDocumentInTab({
      filePath: '/book/notes.md',
      text: '# Notes',
    });
    expect(document.body.classList.contains('markedit-viewing-pdf')).toBe(false);

    const pdfTab1 = await openPdfInTab({ filePath: '/book/guide.pdf' });
    expect(pdfTab1.kind).toBe('pdf');
    expect(pdfTab1.isDirty).toBe(false);
    expect(getActiveTab()?.id).toBe(pdfTab1.id);
    expect(document.body.classList.contains('markedit-viewing-pdf')).toBe(true);

    // Clicking the same PDF again reuses the existing tab instead of duplicating.
    const pdfTab2 = await openPdfInTab({ filePath: '/book/guide.pdf' });
    expect(pdfTab2.id).toBe(pdfTab1.id);
    expect(getOpenTabs().filter(t => t.kind === 'pdf').length).toBe(1);

    // PDF tab must never appear in live Markdown text map.
    const textMap = getOpenTabTextMap();
    expect(textMap.has('/book/guide.pdf')).toBe(false);

    // Switching back to a Markdown tab hides the PDF viewer state.
    switchTab(mdTab.id);
    expect(document.body.classList.contains('markedit-viewing-pdf')).toBe(false);

    // Switching back to PDF tab restores the viewer state.
    switchTab(pdfTab1.id);
    expect(document.body.classList.contains('markedit-viewing-pdf')).toBe(true);

    await closeTab(pdfTab1.id, { force: true });
    expect(getOpenTabs().filter(t => t.kind === 'pdf').length).toBe(0);
    expect(document.body.classList.contains('markedit-viewing-pdf')).toBe(false);
  });
});
