import { createButton, createElement, setupModalTitleBar } from './utils';

export type PdfPaperSize = 'a4' | 'letter';
export type PdfOrientation = 'portrait' | 'landscape';

export interface PdfPrepareResult {
  exportId: string;
  pageCount: number;
  thumbnails: (string | null)[];
}

export interface PdfExportModalOptions {
  defaultDirectory: string | null;
  defaultFileName: string;
  initialPrepare: PdfPrepareResult;
  prepareCapture: (paperSize: PdfPaperSize, orientation: PdfOrientation) => Promise<PdfPrepareResult>;
  onClose: () => void;
}

export interface PdfExportModalController {
  readonly element: HTMLElement;
  focus(): void;
  close(): void;
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    throw new Error('Desktop backend is unavailable.');
  }
  return await invoke(cmd, args) as T;
}

async function discardExportSilently(exportId: string): Promise<void> {
  try {
    await invokeTauri('discard_pdf_export', { exportId });
  } catch {
    // Ignore cleanup errors when an export session has already been discarded.
  }
}

/**
 * Parses a human page range specification like `"1-3, 5, 7-9"` against `1..totalPages`.
 * Returns `null` if the string is empty, malformed, or references out-of-range pages.
 */
export function parsePageSelection(input: string, totalPages: number): number[] | null {
  const trimmed = input.trim();
  if (trimmed.length === 0 || totalPages <= 0) {
    return null;
  }
  if (/^all$/i.test(trimmed) || trimmed === '*') {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const selected = new Set<number>();
  const parts = trimmed.split(',');
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (part.length === 0) {
      return null;
    }
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (rangeMatch !== null) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > totalPages || start > end) {
        return null;
      }
      for (let page = start; page <= end; page += 1) {
        selected.add(page);
      }
      continue;
    }

    if (!/^\d+$/.test(part)) {
      return null;
    }
    const single = Number(part);
    if (!Number.isInteger(single) || single < 1 || single > totalPages) {
      return null;
    }
    selected.add(single);
  }

  if (selected.size === 0) {
    return null;
  }
  return Array.from(selected).sort((a, b) => a - b);
}

/** Formats 1-based page numbers into compact ranges (e.g. `[1,2,3,5]` -> `"1-3, 5"`). */
export function formatPageSelection(pages: number[]): string {
  const sorted = Array.from(new Set(pages)).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return '';
  }

  const parts: string[] = [];
  let index = 0;
  while (index < sorted.length) {
    const start = sorted[index];
    let end = start;
    while (index + 1 < sorted.length && sorted[index + 1] === end + 1) {
      index += 1;
      end = sorted[index];
    }
    parts.push(start === end ? `${start}` : `${start}-${end}`);
    index += 1;
  }
  return parts.join(', ');
}

export function createPdfExportModal(options: PdfExportModalOptions): PdfExportModalController {
  let exportId = options.initialPrepare.exportId;
  let pageCount = options.initialPrepare.pageCount;
  let thumbnails: (string | null)[] = [...options.initialPrepare.thumbnails];
  let paperSize: PdfPaperSize = 'a4';
  let orientation: PdfOrientation = 'portrait';
  let rangeMode: 'all' | 'custom' = 'all';
  let selectedPages = new Set<number>(Array.from({ length: pageCount }, (_, i) => i + 1));
  let rangeText = formatPageSelection(Array.from(selectedPages));
  let rangeError = '';
  let errorMessage = '';
  let busy = false;
  let closed = false;

  const core = window.webModules.core as unknown as { restoreFocus?: () => void } | undefined;

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-pdf-modal-backdrop');
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop && !busy) {
      close();
    }
  });

  const dialog = createElement('div', 'markedit-chrome-panel markedit-pdf-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', 'Export as PDF');

  const header = createElement('div', 'markedit-chrome-versions-header', dialog);
  const titleRow = createElement('div', 'markedit-chrome-versions-title-row', header);
  const titleEl = createElement('div', 'markedit-chrome-versions-title', titleRow, 'Export as PDF');
  setupModalTitleBar(titleRow, titleEl, () => {
    if (!busy) {
      close();
    }
  }, { centeredTitle: true });

  const body = createElement('div', 'markedit-pdf-modal-body', dialog);

  // Left: visual page gallery with per-page selection
  const galleryPane = createElement('div', 'markedit-pdf-modal-gallery', body);
  const galleryToolbar = createElement('div', 'markedit-pdf-gallery-toolbar', galleryPane);
  const summaryLabel = createElement('span', 'markedit-pdf-gallery-summary', galleryToolbar);
  const galleryActions = createElement('div', 'markedit-pdf-gallery-actions', galleryToolbar);
  const selectAllBtn = createButton('Select All', () => {
    rangeMode = 'all';
    selectedPages = new Set(Array.from({ length: pageCount }, (_, i) => i + 1));
    rangeText = formatPageSelection(Array.from(selectedPages));
    rangeError = '';
    render();
  }, 'markedit-chrome-button');
  const deselectAllBtn = createButton('Deselect All', () => {
    rangeMode = 'custom';
    selectedPages.clear();
    rangeText = '';
    rangeError = 'Select at least one page.';
    render();
  }, 'markedit-chrome-button');
  galleryActions.appendChild(selectAllBtn);
  galleryActions.appendChild(deselectAllBtn);

  const pageGrid = createElement('div', 'markedit-pdf-page-grid', galleryPane);

  // Right: page range, paper settings, default destination info
  const sidebar = createElement('div', 'markedit-pdf-modal-sidebar', body);

  // Pages section
  const pagesSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', pagesSection, 'Pages');

  const allRadioRow = createElement('label', 'markedit-pdf-radio-row', pagesSection);
  const allRadio = createElement('input', '', allRadioRow) as HTMLInputElement;
  allRadio.type = 'radio';
  allRadio.name = 'markedit-pdf-page-mode';
  allRadio.value = 'all';
  createElement('span', '', allRadioRow);
  const allRadioText = allRadioRow.querySelector('span') as HTMLSpanElement;

  const customRadioRow = createElement('label', 'markedit-pdf-radio-row', pagesSection);
  const customRadio = createElement('input', '', customRadioRow) as HTMLInputElement;
  customRadio.type = 'radio';
  customRadio.name = 'markedit-pdf-page-mode';
  customRadio.value = 'custom';
  createElement('span', '', customRadioRow, 'Selected pages');

  const rangeInput = createElement('input', 'markedit-pdf-range-input', pagesSection) as HTMLInputElement;
  rangeInput.type = 'text';
  rangeInput.placeholder = 'e.g. 1-3, 5';
  rangeInput.setAttribute('aria-label', 'Page range');

  const rangeHint = createElement('div', 'markedit-pdf-option-hint', pagesSection);

  // Layout section (Paper Size & Orientation)
  const layoutSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', layoutSection, 'Layout');

  const paperRow = createElement('label', 'markedit-pdf-select-row', layoutSection);
  createElement('span', '', paperRow, 'Paper size');
  const paperSelect = createElement('select', 'markedit-pdf-select', paperRow) as HTMLSelectElement;
  paperSelect.innerHTML = '<option value="a4">A4</option><option value="letter">Letter</option>';

  const orientRow = createElement('label', 'markedit-pdf-select-row', layoutSection);
  createElement('span', '', orientRow, 'Orientation');
  const orientSelect = createElement('select', 'markedit-pdf-select', orientRow) as HTMLSelectElement;
  orientSelect.innerHTML = '<option value="portrait">Portrait</option><option value="landscape">Landscape</option>';

  // Destination info section
  const destSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', destSection, 'Default Destination');
  createElement('div', 'markedit-pdf-dest-file', destSection, options.defaultFileName);
  createElement(
    'div',
    'markedit-pdf-dest-dir',
    destSection,
    options.defaultDirectory ?? 'Choose save location on export',
  );

  const errorBanner = createElement('div', 'markedit-pdf-modal-error', dialog);

  const footer = createElement('div', 'markedit-chrome-versions-footer', dialog);
  const cancelButton = createButton('Cancel', () => {
    if (!busy) {
      close();
    }
  }, 'markedit-chrome-button');
  const exportButton = createButton('Export PDF...', () => {
    void handleSavePdf();
  }, 'markedit-chrome-button markedit-chrome-action-button');
  exportButton.dataset.action = 'export-pdf-save';
  footer.appendChild(cancelButton);
  footer.appendChild(exportButton);

  allRadio.addEventListener('change', () => {
    if (allRadio.checked) {
      rangeMode = 'all';
      selectedPages = new Set(Array.from({ length: pageCount }, (_, i) => i + 1));
      rangeText = formatPageSelection(Array.from(selectedPages));
      rangeError = '';
      render();
    }
  });

  customRadio.addEventListener('change', () => {
    if (customRadio.checked) {
      rangeMode = 'custom';
      rangeText = formatPageSelection(Array.from(selectedPages));
      render();
      rangeInput.focus();
    }
  });

  rangeInput.addEventListener('focus', () => {
    if (rangeMode !== 'custom') {
      rangeMode = 'custom';
      render();
    }
  });

  rangeInput.addEventListener('input', () => {
    rangeMode = 'custom';
    rangeText = rangeInput.value;
    const parsed = parsePageSelection(rangeText, pageCount);
    if (parsed === null) {
      rangeError = `Enter pages between 1 and ${pageCount} (e.g. 1-3, 5).`;
    } else {
      rangeError = '';
      selectedPages = new Set(parsed);
    }
    updateSelectionVisuals();
  });

  async function regenerateLayout(): Promise<void> {
    if (busy) {
      return;
    }
    busy = true;
    errorMessage = '';
    const previousId = exportId;
    render();

    try {
      const next = await options.prepareCapture(paperSize, orientation);
      void discardExportSilently(previousId);
      exportId = next.exportId;
      pageCount = next.pageCount;
      thumbnails = [...next.thumbnails];
      if (rangeMode === 'all') {
        selectedPages = new Set(Array.from({ length: pageCount }, (_, i) => i + 1));
        rangeText = formatPageSelection(Array.from(selectedPages));
        rangeError = '';
      } else {
        const clamped = Array.from(selectedPages).filter(p => p >= 1 && p <= pageCount);
        selectedPages = new Set(clamped.length > 0 ? clamped : [1]);
        rangeText = formatPageSelection(Array.from(selectedPages));
        rangeError = '';
      }
      void loadMissingThumbnails();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
      render();
    }
  }

  paperSelect.addEventListener('change', () => {
    paperSize = paperSelect.value as PdfPaperSize;
    void regenerateLayout();
  });

  orientSelect.addEventListener('change', () => {
    orientation = orientSelect.value as PdfOrientation;
    void regenerateLayout();
  });

  async function loadMissingThumbnails(): Promise<void> {
    const missingStart = thumbnails.findIndex(item => item === null);
    if (missingStart < 0) {
      return;
    }
    const batchSize = 20;
    const startPage = missingStart + 1;
    const currentId = exportId;
    try {
      const batch = await invokeTauri<(string | null)[]>('render_pdf_thumbnails', {
        exportId: currentId,
        startPage,
        count: batchSize,
      });
      if (closed || exportId !== currentId || !Array.isArray(batch) || batch.length === 0) {
        return;
      }
      for (let i = 0; i < batch.length; i += 1) {
        if (missingStart + i < thumbnails.length) {
          thumbnails[missingStart + i] = batch[i];
        }
      }
      renderGrid();
      if (thumbnails.some(item => item === null)) {
        void loadMissingThumbnails();
      }
    } catch {
      // Non-fatal: page cards still display cleanly without thumbnails.
    }
  }

  async function handleSavePdf(): Promise<void> {
    if (busy || rangeError.length > 0 || selectedPages.size === 0) {
      return;
    }
    busy = true;
    errorMessage = '';
    render();

    try {
      const target = await invokeTauri<string | null>('choose_pdf_path', {
        defaultDirectory: options.defaultDirectory,
        fileName: options.defaultFileName,
      });
      if (typeof target !== 'string' || target.length === 0) {
        return;
      }

      const pages = Array.from(selectedPages).sort((a, b) => a - b);
      await invokeTauri('save_pdf_pages', {
        exportId,
        path: target,
        pages,
      });
      busy = false;
      close();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    } finally {
      if (!closed) {
        busy = false;
        render();
      }
    }
  }

  function togglePage(page: number): void {
    if (busy) {
      return;
    }
    if (selectedPages.has(page)) {
      selectedPages.delete(page);
    } else {
      selectedPages.add(page);
    }
    rangeMode = selectedPages.size === pageCount ? 'all' : 'custom';
    rangeText = formatPageSelection(Array.from(selectedPages));
    rangeError = selectedPages.size === 0 ? 'Select at least one page.' : '';
    render();
  }

  function renderGrid(): void {
    pageGrid.innerHTML = '';
    for (let page = 1; page <= pageCount; page += 1) {
      const card = createElement('button', 'markedit-pdf-page-card', pageGrid) as HTMLButtonElement;
      card.type = 'button';
      card.dataset.page = String(page);
      card.classList.toggle('is-selected', selectedPages.has(page));
      card.disabled = busy;
      card.addEventListener('click', () => togglePage(page));

      const preview = createElement('div', 'markedit-pdf-page-thumb', card);
      const thumb = thumbnails[page - 1] ?? null;
      if (thumb !== null) {
        const img = createElement('img', '', preview) as HTMLImageElement;
        img.src = thumb;
        img.alt = `Page ${page}`;
        img.draggable = false;
      } else {
        createElement('span', 'markedit-pdf-page-placeholder', preview, `Page ${page}`);
      }

      const meta = createElement('div', 'markedit-pdf-page-meta', card);
      const badge = createElement('span', 'markedit-pdf-page-check', meta, selectedPages.has(page) ? '✓' : '');
      badge.setAttribute('aria-hidden', 'true');
      createElement('span', 'markedit-pdf-page-label', meta, `Page ${page}`);
    }
  }

  function updateSelectionVisuals(): void {
    summaryLabel.textContent = `${selectedPages.size} of ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} selected`;
    allRadio.checked = rangeMode === 'all';
    customRadio.checked = rangeMode === 'custom';
    rangeHint.textContent = rangeError.length > 0 ? rangeError : 'Click pages or enter ranges like 1-3, 5.';
    rangeHint.classList.toggle('is-error', rangeError.length > 0);
    exportButton.disabled = busy || rangeError.length > 0 || selectedPages.size === 0;

    pageGrid.querySelectorAll<HTMLButtonElement>('.markedit-pdf-page-card').forEach(card => {
      const page = Number(card.dataset.page ?? '0');
      const isSelected = selectedPages.has(page);
      card.classList.toggle('is-selected', isSelected);
      const check = card.querySelector('.markedit-pdf-page-check');
      if (check !== null) {
        check.textContent = isSelected ? '✓' : '';
      }
    });
  }

  function render(): void {
    allRadioText.textContent = pageCount === 1 ? 'All pages (1)' : `All pages (1–${pageCount})`;
    paperSelect.value = paperSize;
    orientSelect.value = orientation;
    if (document.activeElement !== rangeInput) {
      rangeInput.value = rangeText;
    }
    rangeInput.disabled = busy;
    allRadio.disabled = busy;
    customRadio.disabled = busy;
    paperSelect.disabled = busy;
    orientSelect.disabled = busy;
    selectAllBtn.disabled = busy || selectedPages.size === pageCount;
    deselectAllBtn.disabled = busy || selectedPages.size === 0;
    cancelButton.disabled = busy;

    errorBanner.textContent = errorMessage;
    errorBanner.style.display = errorMessage.length > 0 ? 'block' : 'none';
    exportButton.textContent = busy ? 'Working...' : 'Export PDF...';

    renderGrid();
    updateSelectionVisuals();
  }

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) {
        close();
      }
    }
  };
  document.addEventListener('keydown', handleKeyDown, true);

  function close(): void {
    if (closed) {
      return;
    }
    closed = true;
    document.removeEventListener('keydown', handleKeyDown, true);
    void discardExportSilently(exportId);
    backdrop.remove();
    options.onClose();
    core?.restoreFocus?.();
  }

  const focus = () => {
    exportButton.focus();
  };

  render();
  void loadMissingThumbnails();

  return { element: backdrop, focus, close };
}
