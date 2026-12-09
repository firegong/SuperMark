import { describe, expect, jest, test } from '@jest/globals';
import { createFindBar } from '../src/chrome/findBar';
import { SearchOperation } from '../src/modules/search/operations';

function createSearchMock() {
  return {
    setState: jest.fn(),
    updateQuery: jest.fn(),
    findNext: jest.fn(() => true),
    findPrevious: jest.fn(() => true),
    replaceNext: jest.fn(),
    replaceAll: jest.fn(),
    performOperation: jest.fn(),
    getCounterInfo: jest.fn(() => ({ numberOfItems: 0, currentIndex: 0 })),
  };
}

function pressKey(target: Element, key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe('Find bar: keyboard flow', () => {
  test('Tab moves focus from the find field to the replace field', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);
    bar.focus();

    const findInput = bar.element.querySelector('input[placeholder="Find"]') as HTMLInputElement;
    const replaceInput = bar.element.querySelector('input[placeholder="Replace"]') as HTMLInputElement;

    pressKey(findInput, 'Tab');
    expect(document.activeElement).toBe(replaceInput);
    bar.dispose();
  });

  test('Tab keeps focus inside the panel and wraps around', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);
    bar.focus();

    const findInput = bar.element.querySelector('input[placeholder="Find"]') as HTMLInputElement;
    const selectionButton = bar.element.querySelector('.markedit-chrome-findbar-in-selection') as HTMLButtonElement;

    selectionButton.focus();
    pressKey(selectionButton, 'Tab');
    expect(document.activeElement).toBe(findInput);
    bar.dispose();
  });

  test('Enter in the replace field replaces the current match without refocusing', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);
    bar.focus();

    const findInput = bar.element.querySelector('input[placeholder="Find"]') as HTMLInputElement;
    const replaceInput = bar.element.querySelector('input[placeholder="Replace"]') as HTMLInputElement;

    findInput.value = 'one';
    findInput.dispatchEvent(new Event('input'));
    pressKey(findInput, 'Tab');
    replaceInput.value = 'ONE';
    replaceInput.dispatchEvent(new Event('input'));
    pressKey(replaceInput, 'Enter');

    expect(search.replaceNext).toHaveBeenCalledTimes(1);
    const lastOptions = (search.updateQuery as jest.Mock).mock.calls.at(-1)?.[0] as { options: { refocus: boolean } };
    expect(lastOptions.options.refocus).toBe(false);
    bar.dispose();
  });

  test('Replace All in selection still uses the selection operation', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);

    const findInput = bar.element.querySelector('input[placeholder="Find"]') as HTMLInputElement;
    findInput.value = 'one';
    findInput.dispatchEvent(new Event('input'));

    (bar.element.querySelector('.markedit-chrome-findbar-in-selection') as HTMLButtonElement).click();
    const replaceAll = Array.from(bar.element.querySelectorAll('button')).find(button => button.textContent === 'Replace All') as HTMLButtonElement;
    replaceAll.click();

    expect(search.performOperation).toHaveBeenCalledWith({ operation: SearchOperation.replaceAllInSelection });
    bar.dispose();
  });
});
