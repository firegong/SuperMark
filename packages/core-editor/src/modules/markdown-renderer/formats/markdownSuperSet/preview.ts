import { clearIncludeCache, includeOptions } from '../../preview/includeLoader';
import { removePreviewFrame } from '../../preview/framePreview';
import { patchPreviewHtml } from '../../preview/htmlPreview';
import { attachTabSets } from '../../preview/tabSets';
import { getDocumentPath, resolvePreviewImages } from '../../../../common/documentPath';
import type { PreviewRenderer } from '../../types';

const MAX_CHUNK_CACHE = 120;
const chunkResultCache = new Map<string, string>();

export function chunkCacheKey(lang: string, code: string, label?: string, documentPath?: string | null): string {
  return `${documentPath ?? ''}\u0000${label ?? ''}\u0000${lang.toLowerCase()}\u0000${code}`;
}

export function getCachedChunkOutput(lang: string, code: string, label?: string, documentPath?: string | null): string | null {
  return chunkResultCache.get(chunkCacheKey(lang, code, label, documentPath)) ?? null;
}

export function setCachedChunkOutput(lang: string, code: string, output: string, label?: string, documentPath?: string | null): void {
  if (chunkResultCache.size >= MAX_CHUNK_CACHE) {
    const oldest = chunkResultCache.keys().next().value;
    if (oldest !== undefined) {
      chunkResultCache.delete(oldest);
    }
  }
  chunkResultCache.set(chunkCacheKey(lang, code, label, documentPath), output);
}

export function clearChunkOutputCache(): void {
  chunkResultCache.clear();
}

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
    const docPath = getDocumentPath();
    const codeRunner = (lang: string, code: string, opts: Map<string, string>): string | null => {
      const useCache = (opts.get('cache') ?? 'true').trim().toLowerCase() !== 'false';
      if (!useCache) {
        return null;
      }
      return getCachedChunkOutput(lang, code, opts.get('label'), docPath);
    };
    const options = host.outputFormat !== undefined
      ? { ...includeOpts, outputFormat: host.outputFormat, codeRunner }
      : { ...includeOpts, codeRunner };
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
