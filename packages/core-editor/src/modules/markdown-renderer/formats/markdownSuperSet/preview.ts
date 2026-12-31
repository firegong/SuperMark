import { clearIncludeCache, includeOptions } from '../../preview/includeLoader';
import { removePreviewFrame } from '../../preview/framePreview';
import { patchPreviewHtml } from '../../preview/htmlPreview';
import { attachTabSets } from '../../preview/tabSets';
import { getDocumentPath, resolvePreviewImages } from '../../../../common/documentPath';
import type { PreviewRenderer } from '../../types';

const MAX_CHUNK_CACHE = 120;
const chunkResultCache = new Map<string, string>();
export const NATIVE_RENDER_CHAR_THRESHOLD = 20_000;
const previewRenderSequences = new WeakMap<HTMLElement, number>();

interface NativeRenderResponse {
  handled?: boolean;
  html?: string;
}

interface TauriHostWindow {
  __TAURI_INTERNALS__?: {
    invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
}

export async function tryRenderMarkdownNative(markdown: string): Promise<string | null> {
  const invoke = (window as unknown as TauriHostWindow).__TAURI_INTERNALS__?.invoke;
  if (invoke === undefined) {
    return null;
  }
  try {
    const raw = await invoke('render_markdown_native', { markdown });
    if (typeof raw === 'object' && raw !== null) {
      const res = raw as NativeRenderResponse;
      if (res.handled === true && typeof res.html === 'string') {
        return res.html;
      }
    }
  } catch {
    // Fall back silently to the TypeScript SuperMarkdownEngine.
  }
  return null;
}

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
    const seq = (previewRenderSequences.get(body) ?? 0) + 1;
    previewRenderSequences.set(body, seq);

    const finishRender = (html: string): void => {
      removePreviewFrame(body);
      patchPreviewHtml(body, html);
      attachTabSets(body, host);
      resolvePreviewImages(body);
      host.didRenderHtml(body);
    };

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

    const canTryNative =
      text.length >= NATIVE_RENDER_CHAR_THRESHOLD
      && host.outputFormat !== 'pdf'
      && !text.includes('@include')
      && !text.includes('@import')
      && (window as unknown as TauriHostWindow).__TAURI_INTERNALS__?.invoke !== undefined;

    if (canTryNative) {
      void (async () => {
        const nativeHtml = await tryRenderMarkdownNative(text);
        if (previewRenderSequences.get(body) !== seq || !body.isConnected) {
          return;
        }
        finishRender(nativeHtml ?? engine.render(text, options));
      })();
      return;
    }

    finishRender(engine.render(text, options));
  },
};

/** Forgets cached included files (e.g. when the window is focused again, they may have changed). */
export function clearSuperSetIncludes(all = false): void {
  clearIncludeCache(all);
}
