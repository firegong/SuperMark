import { createButton, createElement, setupModalTitleBar } from './utils';
import { t, tf } from './i18n';

export type ImageExportFormat = 'png' | 'jpg';

export interface ImagePrepareResult {
  supported: boolean;
  exportId: string;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
  effectiveScale: number;
  previewDataUrl: string | null;
}

export interface ImageExportModalOptions {
  initialFormat: ImageExportFormat;
  defaultDirectory: string | null;
  baseFileName: string;
  initialPrepare: ImagePrepareResult;
  prepareCapture: (width: number, scale: number) => Promise<ImagePrepareResult>;
  saveFallback: (targetPath: string, width: number, format: ImageExportFormat, scale: number, quality: number) => Promise<void>;
  onSwitchToPaginated: (format: ImageExportFormat) => void;
  onClose: () => void;
}

export interface ImageExportModalController {
  readonly element: HTMLElement;
  focus(): void;
  close(): void;
}

const MAX_EXPORT_SIDE = 16_384;
const MAX_EXPORT_AREA = 64_000_000;

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    throw new Error('Desktop backend is unavailable.');
  }
  return await invoke(cmd, args) as T;
}

async function discardExportSilently(exportId: string): Promise<void> {
  if (exportId === '') {
    return;
  }
  try {
    await invokeTauri('discard_pdf_export', { exportId });
  } catch {
    // Ignore cleanup errors for already-discarded sessions.
  }
}

function replaceExtension(fileName: string, extension: string): string {
  const stem = fileName.replace(/\.[^.]+$/, '');
  return `${stem.length > 0 ? stem : 'Untitled'}.${extension}`;
}

function computePixelSize(width: number, height: number, scale: number): { pxW: number; pxH: number; effective: number } {
  const maxSide = Math.min(MAX_EXPORT_SIDE / Math.max(1, width), MAX_EXPORT_SIDE / Math.max(1, height));
  const maxArea = Math.sqrt(MAX_EXPORT_AREA / Math.max(1, width * height));
  const effective = Math.max(0.1, Math.min(scale, maxSide, maxArea));
  return {
    pxW: Math.max(1, Math.round(width * effective)),
    pxH: Math.max(1, Math.round(height * effective)),
    effective,
  };
}

export function createImageExportModal(options: ImageExportModalOptions): ImageExportModalController {
  let prepared = options.initialPrepare;
  let format: ImageExportFormat = options.initialFormat;
  let width = prepared.width;
  let scale = 2;
  let quality = 0.9;
  let errorMessage = '';
  let busy = false;
  let closed = false;

  const core = window.webModules.core as unknown as { restoreFocus?: () => void } | undefined;

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-image-modal-backdrop');
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop && !busy) {
      close();
    }
  });

  const dialog = createElement('div', 'markedit-chrome-panel markedit-pdf-modal markedit-image-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', t('Export as Image'));

  const header = createElement('div', 'markedit-chrome-versions-header', dialog);
  const titleRow = createElement('div', 'markedit-chrome-versions-title-row', header);
  const titleEl = createElement('div', 'markedit-chrome-versions-title', titleRow, t('Export as Image'));
  setupModalTitleBar(titleRow, titleEl, () => {
    if (!busy) {
      close();
    }
  }, { centeredTitle: true });

  const body = createElement('div', 'markedit-pdf-modal-body', dialog);

  // Left: scrollable preview of full captured document
  const previewPane = createElement('div', 'markedit-pdf-modal-gallery', body);
  const previewToolbar = createElement('div', 'markedit-pdf-gallery-toolbar', previewPane);
  const sizeBadge = createElement('span', 'markedit-pdf-gallery-summary', previewToolbar);
  const paginatedBtn = createButton(t('Switch to Paginated Pages...'), () => {
    const selectedFormat = format;
    close();
    options.onSwitchToPaginated(selectedFormat);
  }, 'markedit-chrome-button');
  previewToolbar.appendChild(paginatedBtn);

  const previewViewport = createElement('div', 'markedit-image-preview-viewport', previewPane);

  // Right: format, quality, resolution, width, destination
  const sidebar = createElement('div', 'markedit-pdf-modal-sidebar', body);

  const formatGroup = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', formatGroup, t('Format'));

  const formatRow = createElement('label', 'markedit-pdf-select-row', formatGroup);
  createElement('span', '', formatRow, t('Image type'));
  const formatSelect = createElement('select', 'markedit-pdf-select', formatRow) as HTMLSelectElement;
  formatSelect.innerHTML = `<option value="png">${t('PNG (.png)')}</option><option value="jpg">${t('JPG (.jpg)')}</option>`;
  formatSelect.dataset.control = 'image-format';

  const qualityRow = createElement('label', 'markedit-pdf-select-row', formatGroup);
  createElement('span', '', qualityRow, t('JPEG quality'));
  const qualitySelect = createElement('select', 'markedit-pdf-select', qualityRow) as HTMLSelectElement;
  qualitySelect.innerHTML = [
    `<option value="1">${t('100% (Maximum)')}</option>`,
    `<option value="0.9">${t('90% (High)')}</option>`,
    `<option value="0.75">${t('75% (Balanced)')}</option>`,
    `<option value="0.6">${t('60% (Compact)')}</option>`,
  ].join('');
  qualitySelect.value = '0.9';
  qualitySelect.dataset.control = 'image-quality';

  const layoutGroup = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', layoutGroup, t('Dimensions & Scale'));

  const widthRow = createElement('label', 'markedit-pdf-select-row', layoutGroup);
  createElement('span', '', widthRow, t('Page width'));
  const widthSelect = createElement('select', 'markedit-pdf-select', widthRow) as HTMLSelectElement;
  widthSelect.innerHTML = `<option value="800">${t('800 px (Compact)')}</option><option value="900">${t('900 px (Standard)')}</option><option value="1200">${t('1200 px (Wide)')}</option>`;
  widthSelect.value = String(width);

  const scaleRow = createElement('label', 'markedit-pdf-select-row', layoutGroup);
  createElement('span', '', scaleRow, t('Resolution'));
  const scaleSelect = createElement('select', 'markedit-pdf-select', scaleRow) as HTMLSelectElement;
  scaleSelect.innerHTML = `<option value="1">${t('1x (Standard)')}</option><option value="2">${t('2x (Retina)')}</option><option value="3">${t('3x (Ultra)')}</option>`;
  scaleSelect.value = '2';

  const clampNotice = createElement('div', 'markedit-pdf-option-hint', layoutGroup);

  const destGroup = createElement('div', 'markedit-pdf-option-group', sidebar);
  createElement('div', 'markedit-pdf-option-title', destGroup, t('Default Destination'));
  const destFileEl = createElement('div', 'markedit-pdf-dest-file', destGroup);
  createElement(
    'div',
    'markedit-pdf-dest-dir',
    destGroup,
    options.defaultDirectory ?? t('Choose save location on export'),
  );

  const errorBanner = createElement('div', 'markedit-pdf-modal-error', dialog);

  const footer = createElement('div', 'markedit-chrome-versions-footer', dialog);
  const cancelButton = createButton(t('Cancel'), () => {
    if (!busy) {
      close();
    }
  }, 'markedit-chrome-button');
  const exportButton = createButton(t('Export...'), () => {
    void handleSave();
  }, 'markedit-chrome-button markedit-chrome-action-button');
  exportButton.dataset.action = 'export-image-save';
  footer.appendChild(cancelButton);
  footer.appendChild(exportButton);

  formatSelect.addEventListener('change', () => {
    format = formatSelect.value as ImageExportFormat;
    render();
  });

  qualitySelect.addEventListener('change', () => {
    quality = Number(qualitySelect.value);
    render();
  });

  scaleSelect.addEventListener('change', () => {
    scale = Number(scaleSelect.value);
    render();
  });

  widthSelect.addEventListener('change', () => {
    const nextWidth = Number(widthSelect.value);
    if (nextWidth !== width) {
      width = nextWidth;
      void recaptureForWidth(nextWidth);
    }
  });

  async function recaptureForWidth(targetWidth: number): Promise<void> {
    if (busy) {
      return;
    }
    busy = true;
    errorMessage = '';
    const previousId = prepared.exportId;
    render();

    try {
      const next = await options.prepareCapture(targetWidth, scale);
      void discardExportSilently(previousId);
      prepared = next;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
      render();
    }
  }

  async function handleSave(): Promise<void> {
    if (busy) {
      return;
    }
    busy = true;
    errorMessage = '';
    render();

    try {
      const defaultName = replaceExtension(options.baseFileName, format);
      const filterName = format === 'jpg' ? t('JPEG Image') : t('PNG Image');
      const extensions = format === 'jpg' ? ['jpg', 'jpeg'] : ['png'];
      const target = await invokeTauri<string | null>('choose_export_path', {
        filterName,
        extensions,
        defaultDirectory: options.defaultDirectory,
        fileName: defaultName,
      });
      if (typeof target !== 'string' || target.length === 0) {
        return;
      }

      if (prepared.supported && prepared.exportId !== '') {
        await invokeTauri('save_image_export', {
          exportId: prepared.exportId,
          path: target,
          format,
          scale,
          quality,
        });
      } else {
        await options.saveFallback(target, width, format, scale, quality);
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

  function renderPreview(): void {
    previewViewport.innerHTML = '';
    if (prepared.previewDataUrl !== null) {
      const img = createElement('img', 'markedit-image-preview-img', previewViewport) as HTMLImageElement;
      img.src = prepared.previewDataUrl;
      img.alt = t('Document export preview');
      img.draggable = false;
    } else {
      const dims = computePixelSize(prepared.width, prepared.height, scale);
      createElement(
        'div',
        'markedit-image-preview-fallback',
        previewViewport,
        tf('Full document ready ({w} × {h} px {format})', {
          w: dims.pxW,
          h: dims.pxH,
          format: format.toUpperCase(),
        }),
      );
    }
  }

  function render(): void {
    const dims = computePixelSize(prepared.width, prepared.height, scale);
    formatSelect.value = format;
    qualityRow.style.display = format === 'jpg' ? 'flex' : 'none';
    titleEl.textContent = format === 'jpg' ? t('Export as JPG') : t('Export as PNG');
    destFileEl.textContent = replaceExtension(options.baseFileName, format);
    sizeBadge.textContent = tf('Output: {w} × {h} px ({format})', {
      w: dims.pxW,
      h: dims.pxH,
      format: format.toUpperCase(),
    });

    if (dims.effective < scale - 0.05) {
      clampNotice.textContent = tf('Tall document: scaled automatically to {scale}x to fit image limits. Try Paginated Pages for full 2x clarity.', {
        scale: dims.effective.toFixed(2),
      });
    } else {
      clampNotice.textContent = t('Continuous full-document capture.');
    }

    formatSelect.disabled = busy;
    qualitySelect.disabled = busy;
    widthSelect.disabled = busy;
    scaleSelect.disabled = busy;
    paginatedBtn.disabled = busy;
    cancelButton.disabled = busy;
    exportButton.disabled = busy;
    exportButton.textContent = busy ? t('Working...') : tf('Export {format}...', { format: format.toUpperCase() });

    errorBanner.textContent = errorMessage;
    errorBanner.style.display = errorMessage.length > 0 ? 'block' : 'none';

    renderPreview();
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
    void discardExportSilently(prepared.exportId);
    backdrop.remove();
    options.onClose();
    core?.restoreFocus?.();
  }

  const focus = () => {
    exportButton.focus();
  };

  render();

  return { element: backdrop, focus, close };
}
