import type { PreviewHost } from '../types';

const tabHosts = new WeakMap<HTMLElement, PreviewHost>();
const delegatedBodies = new WeakSet<HTMLElement>();

/**
 * Tab sets (`.msm-tabset`): clicking a tab shows its panel. Used by previews whose parsers render
 * tabs (SuperMark Format §26, gmarkdown code tabs).
 */
export function attachTabSets(body: HTMLElement, host: PreviewHost): void {
  tabHosts.set(body, host);
  if (delegatedBodies.has(body)) {
    return;
  }
  delegatedBodies.add(body);
  body.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('.msm-tab-button');
    if (button === null || button === undefined || !body.contains(button)) {
      return;
    }
    const tabset = button.closest('.msm-tabset');
    if (tabset === null) {
      return;
    }

    const index = button.dataset.tab;
    tabset.querySelectorAll<HTMLElement>(':scope > .msm-tab-list > .msm-tab-button, :scope > .msm-tab-panel').forEach(element => {
      element.classList.toggle('is-active', element.dataset.tab === index);
    });
    tabHosts.get(body)?.didChangeLayout();
  });
}
