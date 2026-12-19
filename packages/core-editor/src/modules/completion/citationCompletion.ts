import { CompletionContext, CompletionResult, insertCompletionText, pickedCompletion, type Completion } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { getDocumentPath, onDocumentPathChange } from '../../common/documentPath';

export interface CitationEntry {
  key: string;
  title: string;
  authors: string;
  year: string;
  venue: string;
  entryType?: string;
  sourcePath?: string;
}

const citationCache = new Map<string, CitationEntry>();
let loadedFolder: string | null = null;
let loadedDocPath: string | null = null;
let pendingRefresh: Promise<void> | null = null;

export function setCitations(entries: readonly CitationEntry[]): void {
  citationCache.clear();
  for (const entry of entries) {
    if (entry.key !== '') {
      citationCache.set(entry.key, entry);
    }
  }
}

export function clearCitations(): void {
  citationCache.clear();
  loadedFolder = null;
  loadedDocPath = null;
}

export function getCitation(key: string): CitationEntry | undefined {
  return citationCache.get(key);
}

export function getAllCitations(): CitationEntry[] {
  return Array.from(citationCache.values());
}

export function formatShortCitationAuthor(authors: string): string {
  const trimmed = authors.trim();
  if (trimmed === '') {
    return 'Unknown';
  }
  const parts = trimmed.split(/\s+and\s+/i).map(p => p.trim()).filter(Boolean);
  const first = parts[0] ?? trimmed;
  const surname = first.includes(',')
    ? first.split(',')[0].trim()
    : (first.split(/\s+/).pop() ?? first);
  if (parts.length > 2) {
    return `${surname} et al.`;
  }
  if (parts.length === 2) {
    const second = parts[1];
    const secondSurname = second.includes(',')
      ? second.split(',')[0].trim()
      : (second.split(/\s+/).pop() ?? second);
    return `${surname} & ${secondSurname}`;
  }
  return surname;
}

export async function refreshCitations(folder?: string | null, docPath?: string | null): Promise<void> {
  const inv = (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;
  if (typeof inv !== 'function') {
    return;
  }

  const targetFolder = folder !== undefined
    ? folder
    : ((window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null);
  const targetDoc = docPath !== undefined ? docPath : getDocumentPath();

  if (targetFolder === null && targetDoc === null) {
    return;
  }
  if (pendingRefresh !== null) {
    return pendingRefresh;
  }

  loadedFolder = targetFolder;
  loadedDocPath = targetDoc;

  pendingRefresh = (async () => {
    try {
      const res = await inv('workspace_citations', {
        folder: targetFolder,
        currentDocPath: targetDoc,
      }) as { entries?: CitationEntry[] } | null;
      if (res !== null && Array.isArray(res.entries)) {
        setCitations(res.entries);
      }
    } catch {
      // Ignore outside desktop runtime or unreadable bib files
    } finally {
      pendingRefresh = null;
    }
  })();

  return pendingRefresh;
}

onDocumentPathChange(filePath => {
  const folder = (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
  if (folder !== loadedFolder || filePath !== loadedDocPath) {
    void refreshCitations(folder, filePath);
  }
});

export const citationCompletion = {
  autocomplete: async (context: CompletionContext): Promise<CompletionResult | null> => {
    const insideBracket = context.matchBefore(/\[[^[\]\n]*@[A-Za-z0-9_.:-]*$/);
    const bareAt = insideBracket === null ? context.matchBefore(/(?:^|[\s(])@[A-Za-z0-9_.:-]*$/) : null;
    if (insideBracket === null && bareAt === null) {
      return null;
    }

    if (citationCache.size === 0) {
      await refreshCitations();
    }
    const entries = getAllCitations();
    if (entries.length === 0) {
      return null;
    }

    const match = insideBracket ?? bareAt;
    if (match === null) {
      return null;
    }
    const atIndex = match.text.lastIndexOf('@');
    const from = match.from + atIndex;
    const prefix = match.text.slice(atIndex + 1).toLowerCase();

    const filtered = entries.filter(entry =>
      prefix === ''
      || entry.key.toLowerCase().includes(prefix)
      || entry.title.toLowerCase().includes(prefix)
      || entry.authors.toLowerCase().includes(prefix),
    );
    if (filtered.length === 0) {
      return null;
    }

    const needsClosingBracket = insideBracket !== null && context.state.sliceDoc(context.pos, context.pos + 1) !== ']';

    return {
      from,
      options: filtered.slice(0, 40).map((entry): Completion => {
        const author = formatShortCitationAuthor(entry.authors);
        const year = entry.year !== '' ? ` (${entry.year})` : '';
        return {
          type: 'text',
          label: `@${entry.key}`,
          detail: `${author}${year}`,
          info: entry.title || entry.venue || undefined,
          apply: (view: EditorView, completion: Completion, applyFrom: number, applyTo: number) => {
            const insert = insideBracket !== null
              ? `@${entry.key}${needsClosingBracket ? ']' : ''}`
              : `[@${entry.key}]`;
            view.dispatch({
              ...insertCompletionText(view.state, insert, applyFrom, applyTo),
              annotations: pickedCompletion.of(completion),
            });
          },
        };
      }),
      validFor: /^@[A-Za-z0-9_.:-]*$/,
    };
  },
};
