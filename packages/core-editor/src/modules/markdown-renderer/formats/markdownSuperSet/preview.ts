import { clearIncludeCache, includeOptions } from '../../preview/includeLoader';
import { removePreviewFrame } from '../../preview/framePreview';
import { patchPreviewHtml } from '../../preview/htmlPreview';
import { attachTabSets } from '../../preview/tabSets';
import { resolvePreviewImages } from '../../../../common/documentPath';
import type { PreviewRenderer } from '../../types';

/**
 * Preview for SuperMark Format: an HTML fragment like the shared htmlPreview, plus what only this format
 * has — files included with `@include` (read ahead; the preview renders again when they arrive)
 * and tab sets (§26).
 */
export const superSetPreview: PreviewRenderer = {
  id: 'super-set',
  render(body, text, engine, host) {
    removePreviewFrame(body);
    const includeOpts = includeOptions(text, () => host.rerender());
    const options = host.outputFormat !== undefined
      ? { ...includeOpts, outputFormat: host.outputFormat }
      : includeOpts;
    patchPreviewHtml(body, engine.render(text, options));
    attachTabSets(body, host);
    resolvePreviewImages(body);
    host.didRenderHtml(body);
  },
};

/** Forgets cached included files (e.g. when the window is focused again, they may have changed). */
export function clearSuperSetIncludes(all = false): void {
  clearIncludeCache(all);
}
