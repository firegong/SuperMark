import { createButton, createElement, setupModalTitleBar } from './utils';
import { t, tf } from './i18n';

export type PdfPaperSize = 'a4' | 'letter';
export type PdfOrientation = 'portrait' | 'landscape';
export type PaginatedExportFormat = 'pdf' | 'png' | 'jpg';
export type PdfSlotPosition = 'left' | 'center' | 'right';

export interface PdfSlotContent {
  text: string;
  imageDataUrl: string | null;
  imageName?: string | null;
}

export interface PdfBandSlots {
  left: PdfSlotContent;
  center: PdfSlotContent;
  right: PdfSlotContent;
}

export interface PdfExportDecorations {
  header: string;
  footer: string;
  headerAlign: PdfSlotPosition;
  footerAlign: PdfSlotPosition;
  headerSlots: PdfBandSlots;
  footerSlots: PdfBandSlots;
  skipFirstPage: boolean;
  watermarkText: string;
  watermarkOpacity: number;
  title: string;
  date: string;
}

export interface PdfPrepareResult {
  exportId: string;
  pageCount: number;
  thumbnails: (string | null)[];
}

export interface PdfExportModalOptions {
  initialFormat?: PaginatedExportFormat;
  defaultDirectory: string | null;
  defaultFileName: string;
  initialPrepare: PdfPrepareResult;
  prepareCapture: (paperSize: PdfPaperSize, orientation: PdfOrientation) => Promise<PdfPrepareResult>;
  printWithDecorations?: (decorations: PdfExportDecorations, runPrint: () => Promise<void>) => Promise<void>;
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

function replaceFileExtension(fileName: string, extension: string): string {
  const stem = fileName.replace(/\.[^.]+$/, '');
  return `${stem.length > 0 ? stem : 'Untitled'}.${extension}`;
}

function emptySlot(text = ''): PdfSlotContent {
  return { text, imageDataUrl: null, imageName: null };
}

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isSupportedPngOrJpgDataUrl(dataUrl: string): boolean {
  return /^data:image\/(?:png|jpeg|jpg);base64,[a-z0-9+/=\s]+$/i.test(dataUrl.trim());
}

function readBrowserImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const ext = file.name.toLowerCase();
    const mimeOk = file.type === 'image/png' || file.type === 'image/jpeg'
      || ext.endsWith('.png') || ext.endsWith('.jpg') || ext.endsWith('.jpeg');
    if (!mimeOk) {
      reject(new Error(t('Only PNG and JPG images are supported.')));
      return;
    }
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string' && isSupportedPngOrJpgDataUrl(reader.result)) {
        resolve(reader.result);
      } else {
        reject(new Error(t('Only PNG and JPG images are supported.')));
      }
    });
    reader.addEventListener('error', () => {
      reject(new Error('Failed to read selected image file.'));
    });
    reader.readAsDataURL(file);
  });
}

function expandSlotPreviewTokens(
  template: string,
  title: string,
  page: number,
  total: number,
  date: string,
): string {
  return template
    .replaceAll('{bookTitle}', title)
    .replaceAll('{title}', title)
    .replaceAll('{page}', String(page))
    .replaceAll('{pages}', String(total))
    .replaceAll('{date}', date);
}

export function createPdfExportModal(options: PdfExportModalOptions): PdfExportModalController {
  let exportId = options.initialPrepare.exportId;
  let pageCount = options.initialPrepare.pageCount;
  let thumbnails: (string | null)[] = [...options.initialPrepare.thumbnails];
  let paperSize: PdfPaperSize = 'a4';
  let orientation: PdfOrientation = 'portrait';
  let outputFormat: PaginatedExportFormat = options.initialFormat ?? 'pdf';
  const headerSlots: PdfBandSlots = {
    left: emptySlot(''),
    center: emptySlot(''),
    right: emptySlot(''),
  };
  const footerSlots: PdfBandSlots = {
    left: emptySlot(''),
    center: emptySlot('{page} / {pages}'),
    right: emptySlot(''),
  };
  let skipFirstPage = true;
  let watermarkText = '';
  let watermarkOpacity = 0.14;
  let imageScale = 2;
  let jpegQuality = 0.9;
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
  dialog.setAttribute('aria-label', t('Export as PDF'));

  const header = createElement('div', 'markedit-chrome-versions-header', dialog);
  const titleRow = createElement('div', 'markedit-chrome-versions-title-row', header);
  const titleEl = createElement('div', 'markedit-chrome-versions-title', titleRow, t('Export as PDF'));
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
  const selectAllBtn = createButton(t('Select All'), () => {
    rangeMode = 'all';
    selectedPages = new Set(Array.from({ length: pageCount }, (_, i) => i + 1));
    rangeText = formatPageSelection(Array.from(selectedPages));
    rangeError = '';
    render();
  }, 'markedit-chrome-button');
  const deselectAllBtn = createButton(t('Deselect All'), () => {
    rangeMode = 'custom';
    selectedPages.clear();
    rangeText = '';
    rangeError = t('Select at least one page.');
    render();
  }, 'markedit-chrome-button');
  galleryActions.appendChild(selectAllBtn);
  galleryActions.appendChild(deselectAllBtn);

  const pageGrid = createElement('div', 'markedit-pdf-page-grid', galleryPane);

  // Right: page range, paper settings, default destination info
  const sidebar = createElement('div', 'markedit-pdf-modal-sidebar', body);

  // Pages section
  const pagesSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', pagesSection, t('Pages'));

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
  createElement('span', '', customRadioRow, t('Selected pages'));

  const rangeInput = createElement('input', 'markedit-pdf-range-input', pagesSection) as HTMLInputElement;
  rangeInput.type = 'text';
  rangeInput.placeholder = t('e.g. 1-3, 5');
  rangeInput.setAttribute('aria-label', t('Page range'));

  const rangeHint = createElement('div', 'markedit-pdf-option-hint', pagesSection);

  // Format section (PDF vs per-page PNG / JPG)
  const formatSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', formatSection, t('Format'));

  const formatRow = createElement('label', 'markedit-pdf-select-row', formatSection);
  createElement('span', '', formatRow, t('Export as'));
  const formatSelect = createElement('select', 'markedit-pdf-select', formatRow) as HTMLSelectElement;
  formatSelect.innerHTML = [
    `<option value="pdf">${t('PDF Document (.pdf)')}</option>`,
    `<option value="png">${t('PNG Pages (.png)')}</option>`,
    `<option value="jpg">${t('JPG Pages (.jpg)')}</option>`,
  ].join('');
  formatSelect.dataset.control = 'pdf-output-format';

  const scaleRow = createElement('label', 'markedit-pdf-select-row', formatSection);
  createElement('span', '', scaleRow, t('Resolution'));
  const scaleSelect = createElement('select', 'markedit-pdf-select', scaleRow) as HTMLSelectElement;
  scaleSelect.innerHTML = `<option value="1">${t('1x (72 DPI)')}</option><option value="2">${t('2x (144 DPI)')}</option><option value="3">${t('3x (216 DPI)')}</option>`;
  scaleSelect.value = '2';

  const qualityRow = createElement('label', 'markedit-pdf-select-row', formatSection);
  createElement('span', '', qualityRow, t('JPEG quality'));
  const qualitySelect = createElement('select', 'markedit-pdf-select', qualityRow) as HTMLSelectElement;
  qualitySelect.innerHTML = [
    `<option value="1">${t('100% (Maximum)')}</option>`,
    `<option value="0.9">${t('90% (High)')}</option>`,
    `<option value="0.75">${t('75% (Balanced)')}</option>`,
    `<option value="0.6">${t('60% (Compact)')}</option>`,
  ].join('');
  qualitySelect.value = '0.9';

  // Layout section (Paper Size & Orientation)
  const layoutSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', layoutSection, t('Layout'));

  const paperRow = createElement('label', 'markedit-pdf-select-row', layoutSection);
  createElement('span', '', paperRow, t('Paper size'));
  const paperSelect = createElement('select', 'markedit-pdf-select', paperRow) as HTMLSelectElement;
  paperSelect.innerHTML = `<option value="a4">${t('A4')}</option><option value="letter">${t('Letter')}</option>`;

  const orientRow = createElement('label', 'markedit-pdf-select-row', layoutSection);
  createElement('span', '', orientRow, t('Orientation'));
  const orientSelect = createElement('select', 'markedit-pdf-select', orientRow) as HTMLSelectElement;
  orientSelect.innerHTML = `<option value="portrait">${t('Portrait')}</option><option value="landscape">${t('Landscape')}</option>`;

  // Header / Footer / Watermark section (PDF only)
  const decoSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', decoSection, t('Header / Footer / Watermark'));

  const slotChipUpdaters: (() => void)[] = [];

  async function selectSlotImage(slot: PdfSlotContent, updateChip: () => void): Promise<void> {
    if (busy) {
      return;
    }
    errorMessage = '';
    try {
      if (window.__TAURI_INTERNALS__?.invoke !== undefined) {
        const picked = await invokeTauri<{ fileName: string; dataUrl: string } | null | undefined>(
          'pick_pdf_decoration_image',
        );
        if (picked !== undefined && picked !== null) {
          if (!isSupportedPngOrJpgDataUrl(picked.dataUrl)) {
            errorMessage = t('Only PNG and JPG images are supported.');
            render();
            return;
          }
          slot.imageDataUrl = picked.dataUrl;
          slot.imageName = picked.fileName;
          updateChip();
          updateThumbnailOverlays();
          return;
        }
        if (picked === null) {
          return;
        }
      }

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/png,image/jpeg,.png,.jpg,.jpeg';
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (file === undefined) {
          return;
        }
        void (async () => {
          try {
            const dataUrl = await readBrowserImageAsDataUrl(file);
            slot.imageDataUrl = dataUrl;
            slot.imageName = file.name;
            updateChip();
            updateThumbnailOverlays();
          } catch (err) {
            errorMessage = err instanceof Error ? err.message : String(err);
            render();
          }
        })();
      });
      fileInput.click();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
      render();
    }
  }

  function renderBandControls(band: 'header' | 'footer', titleText: string, slots: PdfBandSlots): void {
    const group = createElement('div', 'markedit-pdf-band-group', decoSection);
    createElement('div', 'markedit-pdf-band-label', group, titleText);
    const headerPositions: { pos: PdfSlotPosition; label: string; placeholder: string }[] = [
      { pos: 'left', label: 'Left', placeholder: 'e.g. Company / {date}' },
      { pos: 'center', label: 'Center', placeholder: 'e.g. {title}' },
      { pos: 'right', label: 'Right', placeholder: 'e.g. Draft' },
    ];
    const footerPositions: { pos: PdfSlotPosition; label: string; placeholder: string }[] = [
      { pos: 'left', label: 'Left', placeholder: 'e.g. Confidential' },
      { pos: 'center', label: 'Center', placeholder: 'e.g. {page} / {pages}' },
      { pos: 'right', label: 'Right', placeholder: 'e.g. {date}' },
    ];
    const positions = band === 'header' ? headerPositions : footerPositions;

    for (const item of positions) {
      const slot = slots[item.pos];
      const slotKey = `${band}-${item.pos}`;
      const row = createElement('div', 'markedit-pdf-slot-row', group);
      createElement('span', 'markedit-pdf-slot-pos', row, t(item.label));

      const input = createElement('input', 'markedit-pdf-range-input markedit-pdf-slot-input', row) as HTMLInputElement;
      input.type = 'text';
      input.placeholder = t(item.placeholder);
      input.value = slot.text;
      input.dataset.pdfSlot = slotKey;
      input.addEventListener('input', () => {
        slot.text = input.value;
        updateThumbnailOverlays();
      });

      const chipWrap = createElement('div', 'markedit-pdf-slot-chip-wrap', row);
      const updateChip = (): void => {
        chipWrap.innerHTML = '';
        if (slot.imageDataUrl !== null && slot.imageDataUrl.length > 0) {
          const chip = createElement('span', 'markedit-pdf-slot-chip', chipWrap);
          const thumbImg = createElement('img', 'markedit-pdf-slot-chip-img', chip) as HTMLImageElement;
          thumbImg.src = slot.imageDataUrl;
          thumbImg.alt = slot.imageName ?? 'image';
          createElement('span', 'markedit-pdf-slot-chip-name', chip, slot.imageName ?? 'image');
          const clearBtn = createButton('×', () => {
            slot.imageDataUrl = null;
            slot.imageName = null;
            updateChip();
            updateThumbnailOverlays();
          }, 'markedit-pdf-slot-chip-clear') as HTMLButtonElement;
          clearBtn.title = t('Remove image');
          clearBtn.dataset.pdfImageClear = slotKey;
          chip.appendChild(clearBtn);
        }
      };

      const imgBtn = createButton(t('PNG/JPG'), () => {
        void selectSlotImage(slot, updateChip);
      }, 'markedit-chrome-button markedit-pdf-slot-img-btn') as HTMLButtonElement;
      imgBtn.title = t('Insert PNG or JPG image');
      imgBtn.dataset.pdfImagePick = slotKey;
      row.appendChild(imgBtn);

      updateChip();
      slotChipUpdaters.push(updateChip);
    }
  }

  renderBandControls('header', t('Header'), headerSlots);
  renderBandControls('footer', t('Footer'), footerSlots);

  const skipFirstRow = createElement('label', 'markedit-pdf-radio-row', decoSection);
  const skipFirstCb = createElement('input', '', skipFirstRow) as HTMLInputElement;
  skipFirstCb.type = 'checkbox';
  skipFirstCb.checked = skipFirstPage;
  skipFirstCb.addEventListener('change', () => {
    skipFirstPage = skipFirstCb.checked;
    updateThumbnailOverlays();
  });
  createElement('span', '', skipFirstRow, t('Skip header/footer on page 1'));

  const watermarkInput = createElement('input', 'markedit-pdf-range-input', decoSection) as HTMLInputElement;
  watermarkInput.type = 'text';
  watermarkInput.placeholder = t('Watermark (e.g. DRAFT)');
  watermarkInput.value = watermarkText;
  watermarkInput.addEventListener('input', () => {
    watermarkText = watermarkInput.value;
    updateThumbnailOverlays();
  });

  const opacityRow = createElement('label', 'markedit-pdf-select-row', decoSection);
  createElement('span', '', opacityRow, t('Opacity'));
  const opacitySelect = createElement('select', 'markedit-pdf-select', opacityRow) as HTMLSelectElement;
  opacitySelect.innerHTML = '<option value="0.08">8%</option><option value="0.14" selected>14%</option><option value="0.22">22%</option><option value="0.32">32%</option>';
  opacitySelect.addEventListener('change', () => {
    watermarkOpacity = Number(opacitySelect.value);
    updateThumbnailOverlays();
  });

  createElement('div', 'markedit-pdf-option-hint', decoSection, t('Tokens: {title}, {page}, {pages}, {date} · Images: PNG/JPG'));

  // Destination info section
  const destSection = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', destSection, t('Default Destination'));
  const destFileEl = createElement('div', 'markedit-pdf-dest-file', destSection);
  createElement(
    'div',
    'markedit-pdf-dest-dir',
    destSection,
    options.defaultDirectory ?? t('Choose save location on export'),
  );
  const destNoteEl = createElement('div', 'markedit-pdf-option-hint', destSection);

  const errorBanner = createElement('div', 'markedit-pdf-modal-error', dialog);

  const footer = createElement('div', 'markedit-chrome-versions-footer', dialog);
  const cancelButton = createButton(t('Cancel'), () => {
    if (!busy) {
      close();
    }
  }, 'markedit-chrome-button');
  const exportButton = createButton(t('Export PDF...'), () => {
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
      rangeError = tf('Enter pages between 1 and {count} (e.g. 1-3, 5).', { count: pageCount });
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

  formatSelect.addEventListener('change', () => {
    outputFormat = formatSelect.value as PaginatedExportFormat;
    render();
  });

  scaleSelect.addEventListener('change', () => {
    imageScale = Number(scaleSelect.value);
  });

  qualitySelect.addEventListener('change', () => {
    jpegQuality = Number(qualitySelect.value);
  });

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
      const targetName = replaceFileExtension(options.defaultFileName, outputFormat);
      const filterConfig: Record<PaginatedExportFormat, { filterName: string; extensions: string[] }> = {
        pdf: { filterName: 'PDF Document', extensions: ['pdf'] },
        png: { filterName: 'PNG Image', extensions: ['png'] },
        jpg: { filterName: 'JPEG Image', extensions: ['jpg', 'jpeg'] },
      };
      const { filterName, extensions } = filterConfig[outputFormat];
      const target = await invokeTauri<string | null>('choose_export_path', {
        filterName,
        extensions,
        defaultDirectory: options.defaultDirectory,
        fileName: targetName,
      });
      if (typeof target !== 'string' || target.length === 0) {
        return;
      }

      const pages = Array.from(selectedPages).sort((a, b) => a - b);
      if (outputFormat === 'pdf') {
        const stemTitle = options.defaultFileName.replace(/\.[^.]+$/, '') || 'Document';
        const cloneSlot = (s: PdfSlotContent) => ({
          text: s.text,
          imageDataUrl: s.imageDataUrl,
        });
        const decorations: PdfExportDecorations = {
          header: headerSlots.center.text || headerSlots.left.text || headerSlots.right.text,
          footer: footerSlots.center.text || footerSlots.left.text || footerSlots.right.text,
          headerAlign: headerSlots.left.text.trim().length > 0 && headerSlots.center.text.trim().length === 0
            ? 'left'
            : headerSlots.right.text.trim().length > 0 && headerSlots.center.text.trim().length === 0
              ? 'right'
              : 'center',
          footerAlign: footerSlots.left.text.trim().length > 0 && footerSlots.center.text.trim().length === 0
            ? 'left'
            : footerSlots.right.text.trim().length > 0 && footerSlots.center.text.trim().length === 0
              ? 'right'
              : 'center',
          headerSlots: {
            left: cloneSlot(headerSlots.left),
            center: cloneSlot(headerSlots.center),
            right: cloneSlot(headerSlots.right),
          },
          footerSlots: {
            left: cloneSlot(footerSlots.left),
            center: cloneSlot(footerSlots.center),
            right: cloneSlot(footerSlots.right),
          },
          skipFirstPage,
          watermarkText,
          watermarkOpacity,
          title: stemTitle,
          date: todayYmd(),
        };
        const runSave = async () => {
          await invokeTauri('save_pdf_pages', {
            exportId,
            path: target,
            pages,
            decorations,
          });
        };
        if (options.printWithDecorations !== undefined) {
          await options.printWithDecorations(decorations, runSave);
        } else {
          await runSave();
        }
      } else {
        await invokeTauri('save_pdf_pages_as_images', {
          exportId,
          path: target,
          pages,
          format: outputFormat,
          scale: imageScale,
          quality: jpegQuality,
        });
      }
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
    rangeError = selectedPages.size === 0 ? t('Select at least one page.') : '';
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
      const pageLabel = tf('Page {page}', { page });
      if (thumb !== null) {
        const img = createElement('img', 'markedit-pdf-thumb-base', preview) as HTMLImageElement;
        img.src = thumb;
        img.alt = pageLabel;
        img.draggable = false;
      } else {
        createElement('span', 'markedit-pdf-page-placeholder', preview, pageLabel);
      }
      const overlay = createElement('div', 'markedit-pdf-thumb-overlay', preview);
      overlay.dataset.overlayPage = String(page);

      const meta = createElement('div', 'markedit-pdf-page-meta', card);
      const badge = createElement('span', 'markedit-pdf-page-check', meta, selectedPages.has(page) ? '✓' : '');
      badge.setAttribute('aria-hidden', 'true');
      createElement('span', 'markedit-pdf-page-label', meta, pageLabel);
    }
    updateThumbnailOverlays();
  }

  function renderBandOverlay(
    overlay: HTMLElement,
    bandClass: string,
    slots: PdfBandSlots,
    title: string,
    page: number,
    total: number,
    date: string,
  ): void {
    const band = createElement('div', `markedit-pdf-thumb-band ${bandClass}`, overlay);
    let bandHasContent = false;
    for (const pos of ['left', 'center', 'right'] as const) {
      const slot = slots[pos];
      const slotEl = createElement('div', `markedit-pdf-thumb-slot is-${pos}`, band);
      if (slot.imageDataUrl !== null && slot.imageDataUrl.length > 0) {
        const img = createElement('img', 'markedit-pdf-thumb-slot-img', slotEl) as HTMLImageElement;
        img.src = slot.imageDataUrl;
        img.alt = '';
        bandHasContent = true;
      }
      const text = expandSlotPreviewTokens(slot.text.trim(), title, page, total, date);
      if (text.length > 0) {
        createElement('span', 'markedit-pdf-thumb-slot-text', slotEl, text);
        bandHasContent = true;
      }
    }
    if (bandHasContent) {
      band.classList.add('has-content');
    }
  }

  function updateThumbnailOverlays(): void {
    const stemTitle = options.defaultFileName.replace(/\.[^.]+$/, '') || 'Document';
    const date = todayYmd();
    const selectedSorted = Array.from(selectedPages).sort((a, b) => a - b);
    const total = Math.max(selectedSorted.length, 1);

    pageGrid.querySelectorAll<HTMLElement>('.markedit-pdf-thumb-overlay').forEach(overlay => {
      overlay.innerHTML = '';
      if (outputFormat !== 'pdf') {
        return;
      }
      const rawPage = Number(overlay.dataset.overlayPage ?? '1');
      const selectedIdx = selectedSorted.indexOf(rawPage);
      const displayPage = selectedIdx >= 0 ? selectedIdx + 1 : rawPage;
      const effectiveTotal = selectedIdx >= 0 ? total : pageCount;
      const isSkippedFirst = skipFirstPage && displayPage === 1;

      if (!isSkippedFirst) {
        renderBandOverlay(overlay, 'is-header', headerSlots, stemTitle, displayPage, effectiveTotal, date);
        renderBandOverlay(overlay, 'is-footer', footerSlots, stemTitle, displayPage, effectiveTotal, date);
      }

      const wm = watermarkText.trim();
      if (wm.length > 0) {
        const wmEl = createElement('div', 'markedit-pdf-thumb-watermark', overlay, wm);
        wmEl.style.opacity = String(Math.min(0.6, Math.max(0.06, watermarkOpacity * 1.4)));
      }
    });
  }

  function updateSelectionVisuals(): void {
    summaryLabel.textContent = pageCount === 1
      ? tf('{selected} of {total} page selected', { selected: selectedPages.size, total: pageCount })
      : tf('{selected} of {total} pages selected', { selected: selectedPages.size, total: pageCount });
    allRadio.checked = rangeMode === 'all';
    customRadio.checked = rangeMode === 'custom';
    rangeHint.textContent = rangeError.length > 0 ? rangeError : t('Click pages or enter ranges like 1-3, 5.');
    rangeHint.classList.toggle('is-error', rangeError.length > 0);
    exportButton.disabled = busy || rangeError.length > 0 || selectedPages.size === 0;
    destNoteEl.textContent = outputFormat !== 'pdf' && selectedPages.size > 1
      ? tf('Multiple pages save as <name>-page-N.{ext}.', { ext: outputFormat })
      : '';

    pageGrid.querySelectorAll<HTMLButtonElement>('.markedit-pdf-page-card').forEach(card => {
      const page = Number(card.dataset.page ?? '0');
      const isSelected = selectedPages.has(page);
      card.classList.toggle('is-selected', isSelected);
      const check = card.querySelector('.markedit-pdf-page-check');
      if (check !== null) {
        check.textContent = isSelected ? '✓' : '';
      }
    });
    updateThumbnailOverlays();
  }

  function render(): void {
    allRadioText.textContent = pageCount === 1
      ? t('All pages (1)')
      : tf('All pages (1–{count})', { count: pageCount });
    formatSelect.value = outputFormat;
    scaleRow.style.display = outputFormat === 'pdf' ? 'none' : 'flex';
    qualityRow.style.display = outputFormat === 'jpg' ? 'flex' : 'none';
    decoSection.style.display = outputFormat === 'pdf' ? 'flex' : 'none';
    paperSelect.value = paperSize;
    orientSelect.value = orientation;
    destFileEl.textContent = replaceFileExtension(options.defaultFileName, outputFormat);
    if (document.activeElement !== rangeInput) {
      rangeInput.value = rangeText;
    }
    rangeInput.disabled = busy;
    allRadio.disabled = busy;
    customRadio.disabled = busy;
    formatSelect.disabled = busy;
    scaleSelect.disabled = busy;
    qualitySelect.disabled = busy;
    paperSelect.disabled = busy;
    orientSelect.disabled = busy;
    selectAllBtn.disabled = busy || selectedPages.size === pageCount;
    deselectAllBtn.disabled = busy || selectedPages.size === 0;
    cancelButton.disabled = busy;

    errorBanner.textContent = errorMessage;
    errorBanner.style.display = errorMessage.length > 0 ? 'block' : 'none';
    const labelMap: Record<PaginatedExportFormat, string> = {
      pdf: t('Export PDF...'),
      png: t('Export PNG...'),
      jpg: t('Export JPG...'),
    };
    exportButton.textContent = busy ? t('Working...') : labelMap[outputFormat];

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
