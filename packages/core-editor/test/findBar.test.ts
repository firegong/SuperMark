import { describe, expect, jest, test } from '@jest/globals';
import { createFindBar } from '../src/chrome/findBar';
import { SearchOperation } from '../src/modules/search/operations';

function createSearchMock() {
  return {
    setState: jest.fn(),
    updateQuery: jest.fn(),
    findNext: jest.fn((_args: { search: string }) => true),
    findPrevious: jest.fn((_args: { search: string }) => true),
    replaceNext: jest.fn(),
    replaceAll: jest.fn(),
    performOperation: jest.fn(),
    getCounterInfo: jest.fn(() => ({ numberOfItems: 0, currentIndex: 0 })),
  };
}

function lastRefocus(search: ReturnType<typeof createSearchMock>) {
  const call = (search.updateQuery as jest.Mock).mock.calls.at(-1)?.[0] as { options: { refocus: boolean } } | undefined;
  return call?.options.refocus;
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

  test('the next and previous buttons do not refocus the first match', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);
    bar.focus();

    const findInput = bar.element.querySelector('input[placeholder="Find"]') as HTMLInputElement;
    findInput.value = 'one';
    findInput.dispatchEvent(new Event('input'));

    const next = bar.element.querySelector('button[title^="Next Match"]') as HTMLButtonElement;
    const previous = bar.element.querySelector('button[title^="Previous Match"]') as HTMLButtonElement;
    next.click();
    expect(search.findNext).toHaveBeenCalledWith({ search: 'one' });
    expect(lastRefocus(search)).toBe(false);

    previous.click();
    expect(search.findPrevious).toHaveBeenCalledWith({ search: 'one' });
    expect(lastRefocus(search)).toBe(false);

    bar.dispose();
  });

  test('ArrowDown and ArrowUp move through matches', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);
    bar.focus();

    const findInput = bar.element.querySelector('input[placeholder="Find"]') as HTMLInputElement;
    findInput.value = 'one';
    findInput.dispatchEvent(new Event('input'));

    pressKey(findInput, 'ArrowDown');
    expect(search.findNext).toHaveBeenCalledWith({ search: 'one' });

    pressKey(findInput, 'ArrowUp');
    expect(search.findPrevious).toHaveBeenCalledWith({ search: 'one' });

    bar.dispose();
  });

  test('clicking a panel button keeps the caret in the find field', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);
    bar.focus();

    const next = bar.element.querySelector('button[title^="Next Match"]') as HTMLButtonElement;
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    next.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    bar.dispose();
  });

  test('the replace actions use icons instead of text labels', () => {
    const search = createSearchMock();
    window.webModules = { search } as unknown as typeof window.webModules;
    const bar = createFindBar(true, () => undefined);
    document.body.appendChild(bar.element);

    const replace = bar.element.querySelector('button[aria-label="Replace"]') as HTMLButtonElement;
    const replaceAll = bar.element.querySelector('button[aria-label="Replace All"]') as HTMLButtonElement;
    expect(replace.querySelector('svg')).not.toBeNull();
    expect(replaceAll.querySelector('svg')).not.toBeNull();
    expect(replace.textContent).toBe('');
    expect(replaceAll.textContent).toBe('');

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
    const replaceAll = bar.element.querySelector('button[aria-label="Replace All"]') as HTMLButtonElement;
    replaceAll.click();

    expect(search.performOperation).toHaveBeenCalledWith({ operation: SearchOperation.replaceAllInSelection });
    bar.dispose();
  });
});
