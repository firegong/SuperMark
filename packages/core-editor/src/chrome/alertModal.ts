import { createButton, createElement } from './utils';
import { t } from './i18n';

export interface AlertOptions {
  title?: string;
  message?: string;
  buttons?: string[];
}

export interface AlertModalController {
  readonly element: HTMLElement;
  readonly promise: Promise<number>;
  focus(): void;
  close(): void;
}

export function createAlertModal(options: AlertOptions = {}, onClose: () => void): AlertModalController {
  const core = window.webModules.core as unknown as { restoreFocus?: () => void } | undefined;
  const trimmedTitle = options.title?.trim();
  const title = trimmedTitle !== undefined && trimmedTitle.length > 0 ? trimmedTitle : 'SuperMark';
  const message = options.message ?? '';
  const buttons = Array.isArray(options.buttons) && options.buttons.length > 0
    ? options.buttons
    : [t('OK')];

  let resolvePromise: (index: number) => void;
  const promise = new Promise<number>(resolve => {
    resolvePromise = resolve;
  });

  let settled = false;
  const cancelIndex = buttons.length > 1 ? buttons.length - 1 : 0;
  const close = (index = cancelIndex) => {
    if (settled) {
      return;
    }

    settled = true;
    resolvePromise(index);
    backdrop.remove();
    document.removeEventListener('keydown', onKeyDown, true);
    onClose();
    core?.restoreFocus?.();
  };

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop');
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close(cancelIndex);
    }
  });

  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal', backdrop);
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-modal', 'true');
  createElement('div', 'markedit-chrome-modal-title', dialog, title);

  if (message.length > 0) {
    createElement('div', 'markedit-chrome-modal-message', dialog, message);
  }

  const footer = createElement('div', 'markedit-chrome-modal-footer', dialog);
  const buttonEls: HTMLButtonElement[] = [];

  buttons.forEach((label, index) => {
    const className = index === 0
      ? 'markedit-chrome-button markedit-chrome-action-button'
      : 'markedit-chrome-button';
    const button = createButton(label, () => close(index), className);
    footer.appendChild(button);
    buttonEls.push(button);
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      close(cancelIndex);
      event.preventDefault();
      event.stopPropagation();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);

  const focus = () => {
    buttonEls[0]?.focus();
  };

  return { element: backdrop, promise, focus, close: () => close(cancelIndex) };
}
