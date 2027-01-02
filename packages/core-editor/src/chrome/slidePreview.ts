import { createButton, createElement } from './utils';
import { t } from './i18n';

export type SlideSplitMode = 'auto' | 'hr' | 'headings';

function serializeNodes(nodes: Node[]): string {
  const holder = document.createElement('div');
  for (const node of nodes) {
    holder.appendChild(node.cloneNode(true));
  }
  return holder.innerHTML.trim();
}

function isHrElement(node: Node): boolean {
  if (!(node instanceof Element)) {
    return false;
  }
  if (node.tagName === 'HR') {
    return true;
  }
  // SuperMarkdown/CommonMark can wrap <hr> or attach attributes directly.
  return node.children.length === 1 && node.firstElementChild?.tagName === 'HR' && node.textContent.trim() === '';
}

function isSlideHeading(node: Node): boolean {
  return node instanceof Element && (node.tagName === 'H1' || node.tagName === 'H2');
}

/**
 * Splits rendered preview HTML into individual slide fragments cleanly on `<hr>` or `<h1>`/`<h2>`.
 */
export function splitPreviewHtmlIntoSlides(bodyHtml: string, mode: SlideSplitMode = 'auto'): string[] {
  const template = document.createElement('template');
  template.innerHTML = bodyHtml;
  const children = Array.from(template.content.childNodes).filter(node => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? '').trim().length > 0;
    }
    return true;
  });

  if (children.length === 0) {
    return [''];
  }

  const hasHr = children.some(isHrElement);
  const useHr = mode === 'hr' || (mode === 'auto' && hasHr);
  const useHeadings = mode === 'headings' || (mode === 'auto' && !hasHr);

  const slides: string[] = [];
  let bucket: Node[] = [];

  for (const node of children) {
    if (useHr && isHrElement(node)) {
      const html = serializeNodes(bucket);
      if (html.length > 0) {
        slides.push(html);
      }
      bucket = [];
      continue;
    }

    if (useHeadings && isSlideHeading(node) && bucket.length > 0) {
      const html = serializeNodes(bucket);
      if (html.length > 0) {
        slides.push(html);
      }
      bucket = [node];
      continue;
    }

    bucket.push(node);
  }

  const tail = serializeNodes(bucket);
  if (tail.length > 0) {
    slides.push(tail);
  }

  return slides.length > 0 ? slides : [bodyHtml];
}

export interface SlideDeckController {
  readonly element: HTMLElement;
  updateFromPreviewBody(previewBody: HTMLElement): void;
  step(delta: number): void;
  setIndex(index: number): void;
  dispose(): void;
}

export function createSlideDeckOverlay(
  hostPane: HTMLElement,
  onExit: () => void,
): SlideDeckController {
  const overlay = createElement('div', 'markedit-slide-deck', hostPane);
  overlay.tabIndex = 0;

  const toolbar = createElement('div', 'markedit-slide-toolbar', overlay);
  const navGroup = createElement('div', 'markedit-slide-nav', toolbar);
  const prevBtn = createButton(t('‹ Prev'), () => step(-1), 'markedit-chrome-button');
  const counterEl = createElement('span', 'markedit-slide-counter', navGroup, '1 / 1');
  const nextBtn = createButton(t('Next ›'), () => step(1), 'markedit-chrome-button');
  navGroup.prepend(prevBtn);
  navGroup.appendChild(nextBtn);

  const rightGroup = createElement('div', 'markedit-slide-controls', toolbar);
  const splitSelect = createElement('select', 'markedit-chrome-select markedit-slide-split-select', rightGroup) as HTMLSelectElement;
  for (const [val, label] of [['auto', 'Split: Auto'], ['hr', 'Split: ---'], ['headings', 'Split: Headings']] as const) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = t(label);
    splitSelect.appendChild(opt);
  }

  let isFullscreen = false;
  const fsBtn = createButton(t('Fullscreen'), () => {
    isFullscreen = !isFullscreen;
    overlay.classList.toggle('is-fullscreen', isFullscreen);
    fsBtn.textContent = isFullscreen ? t('Exit Fullscreen') : t('Fullscreen');
    void (async () => {
      try {
        if (isFullscreen && typeof overlay.requestFullscreen === 'function') {
          await overlay.requestFullscreen();
        } else if (!isFullscreen && document.fullscreenElement === overlay) {
          await document.exitFullscreen();
        }
      } catch {
        // Fallback CSS fullscreen class already toggled.
      }
    })();
  }, 'markedit-chrome-button');
  const exitBtn = createButton(t('Exit Slides'), onExit, 'markedit-chrome-button');
  rightGroup.append(fsBtn, exitBtn);

  const stage = createElement('div', 'markedit-slide-stage', overlay);
  const card = createElement('div', 'markedit-slide-card markedit-preview-body', stage);

  let splitMode: SlideSplitMode = 'auto';
  let lastHtml = '';
  let slides: string[] = [''];
  let currentIndex = 0;

  const renderSlide = () => {
    currentIndex = Math.max(0, Math.min(currentIndex, slides.length - 1));
    card.innerHTML = slides[currentIndex] ?? '';
    counterEl.textContent = `${currentIndex + 1} / ${slides.length}`;
    prevBtn.disabled = currentIndex === 0;
    nextBtn.disabled = currentIndex >= slides.length - 1;
    card.scrollTop = 0;
  };

  const step = (delta: number) => {
    setIndex(currentIndex + delta);
  };

  const setIndex = (index: number) => {
    currentIndex = Math.max(0, Math.min(index, slides.length - 1));
    renderSlide();
  };

  const updateFromPreviewBody = (previewBody: HTMLElement) => {
    lastHtml = previewBody.innerHTML;
    slides = splitPreviewHtmlIntoSlides(lastHtml, splitMode);
    renderSlide();
  };

  splitSelect.addEventListener('change', () => {
    splitMode = splitSelect.value as SlideSplitMode;
    slides = splitPreviewHtmlIntoSlides(lastHtml, splitMode);
    renderSlide();
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (!overlay.isConnected) {
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setIndex(slides.length - 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (isFullscreen) {
        fsBtn.click();
      } else {
        onExit();
      }
    }
  };
  overlay.addEventListener('keydown', onKeyDown);

  return {
    element: overlay,
    updateFromPreviewBody,
    step,
    setIndex,
    dispose() {
      if (document.fullscreenElement === overlay) {
        void (async () => {
          try {
            await document.exitFullscreen();
          } catch {
            // Ignore exitFullscreen errors on teardown.
          }
        })();
      }
      overlay.remove();
    },
  };
}
