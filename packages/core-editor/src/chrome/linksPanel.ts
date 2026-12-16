import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import { createElement } from './utils';

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

interface BacklinkMatch {
  sourcePath: string;
  sourceName: string;
  relativePath: string;
  line: number;
  excerpt: string;
  linkText: string;
}

interface UnlinkedMention {
  sourcePath: string;
  sourceName: string;
  relativePath: string;
  line: number;
  excerpt: string;
}

interface BacklinksReport {
  targetPath: string;
  targetName: string;
  incomingLinks: BacklinkMatch[];
  unlinkedMentions: UnlinkedMention[];
  fileTags: string[];
}

interface TagFileHit {
  path: string;
  name: string;
  relativePath: string;
  line: number;
}

interface WorkspaceTag {
  tag: string;
  count: number;
  files: TagFileHit[];
}

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function currentFolderPath(): string | null {
  return (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
}

async function openFileAtLine(path: string, line: number): Promise<void> {
  const inv = invoke();
  if (inv === undefined) {
    return;
  }
  try {
    await inv('open_document', { path });
    let attempts = 0;
    const tryGoto = () => {
      const sel = (window as unknown as { webModules?: { selection?: { gotoLine: (a: { lineNumber: number }) => void } } }).webModules?.selection;
      if (sel !== undefined) {
        sel.gotoLine({ lineNumber: line });
      } else if (attempts < 10) {
        attempts += 1;
        setTimeout(tryGoto, 100);
      }
    };
    setTimeout(tryGoto, 180);
  } catch (error) {
    console.error('[MarkEdit] Failed to open linked document:', error);
  }
}

export function renderLinks(container: HTMLElement): void {
  container.innerHTML = '';

  const root = createElement('div', 'markedit-links-panel', container);
  const filterInput = createElement('input', 'markedit-chrome-input markedit-links-filter') as HTMLInputElement;
  filterInput.type = 'search';
  filterInput.placeholder = 'Filter tags or links…';
  root.appendChild(filterInput);

  const content = createElement('div', 'markedit-links-content', root);
  let selectedTag: string | null = null;
  let cachedTags: WorkspaceTag[] = [];
  let cachedBacklinks: BacklinksReport | null = null;

  const renderBody = () => {
    content.innerHTML = '';
    const folder = currentFolderPath();
    if (folder === null) {
      createElement('div', 'markedit-links-empty', content, 'Open a folder to inspect backlinks and #tags.');
      return;
    }

    const query = filterInput.value.trim().toLowerCase();

    // 1. Backlinks for the active note
    const backlinksSection = createElement('div', 'markedit-links-section', content);
    const activeDoc = getDocumentPath();
    const backlinkCount = cachedBacklinks?.incomingLinks.length ?? 0;
    createElement('div', 'markedit-links-section-title', backlinksSection, `Backlinks (${backlinkCount})`);

    if (activeDoc === null) {
      createElement('div', 'markedit-links-hint', backlinksSection, 'Save or open a note to view incoming links.');
    } else if (cachedBacklinks === null || cachedBacklinks.incomingLinks.length === 0) {
      createElement('div', 'markedit-links-hint', backlinksSection, 'No incoming links yet.');
    } else {
      const list = createElement('div', 'markedit-links-list', backlinksSection);
      for (const hit of cachedBacklinks.incomingLinks) {
        if (query.length > 0 && !hit.relativePath.toLowerCase().includes(query) && !hit.excerpt.toLowerCase().includes(query)) {
          continue;
        }
        const item = createElement('div', 'markedit-links-item', list);
        const top = createElement('div', 'markedit-links-item-head', item);
        createElement('span', 'markedit-links-item-name', top, hit.sourceName);
        createElement('span', 'markedit-links-item-line', top, `L${hit.line}`);
        createElement('div', 'markedit-links-item-excerpt', item, hit.excerpt);
        item.title = `${hit.relativePath}:${hit.line}`;
        item.addEventListener('click', () => {
          void openFileAtLine(hit.sourcePath, hit.line);
        });
      }
    }

    // 2. Unlinked mentions
    const mentions = cachedBacklinks?.unlinkedMentions ?? [];
    if (mentions.length > 0) {
      const mentionSection = createElement('div', 'markedit-links-section', content);
      createElement('div', 'markedit-links-section-title', mentionSection, `Unlinked Mentions (${mentions.length})`);
      const list = createElement('div', 'markedit-links-list', mentionSection);
      for (const hit of mentions) {
        if (query.length > 0 && !hit.relativePath.toLowerCase().includes(query) && !hit.excerpt.toLowerCase().includes(query)) {
          continue;
        }
        const item = createElement('div', 'markedit-links-item', list);
        const top = createElement('div', 'markedit-links-item-head', item);
        createElement('span', 'markedit-links-item-name', top, hit.sourceName);
        createElement('span', 'markedit-links-item-line', top, `L${hit.line}`);
        createElement('div', 'markedit-links-item-excerpt', item, hit.excerpt);
        item.title = `${hit.relativePath}:${hit.line}`;
        item.addEventListener('click', () => {
          void openFileAtLine(hit.sourcePath, hit.line);
        });
      }
    }

    // 3. Workspace #tags index
    const tagsSection = createElement('div', 'markedit-links-section', content);
    const matchingTags = cachedTags.filter(entry => query.length === 0 || entry.tag.toLowerCase().includes(query));
    createElement('div', 'markedit-links-section-title', tagsSection, `Workspace #tags (${matchingTags.length})`);

    if (matchingTags.length === 0) {
      createElement('div', 'markedit-links-hint', tagsSection, 'No matching #tags found.');
      return;
    }

    const chips = createElement('div', 'markedit-links-tag-chips', tagsSection);
    for (const entry of matchingTags) {
      const chip = createElement('button', 'markedit-links-tag-chip', chips) as HTMLButtonElement;
      chip.type = 'button';
      if (selectedTag === entry.tag) {
        chip.classList.add('is-active');
      }
      chip.textContent = `#${entry.tag} (${entry.count})`;
      chip.addEventListener('click', () => {
        selectedTag = selectedTag === entry.tag ? null : entry.tag;
        renderBody();
      });
    }

    if (selectedTag !== null) {
      const activeEntry = matchingTags.find(entry => entry.tag === selectedTag);
      if (activeEntry !== undefined) {
        const filesList = createElement('div', 'markedit-links-list', tagsSection);
        for (const hit of activeEntry.files) {
          const item = createElement('div', 'markedit-links-item', filesList);
          const top = createElement('div', 'markedit-links-item-head', item);
          createElement('span', 'markedit-links-item-name', top, hit.name);
          createElement('span', 'markedit-links-item-line', top, `L${hit.line}`);
          createElement('div', 'markedit-links-item-excerpt', item, hit.relativePath);
          item.addEventListener('click', () => {
            void openFileAtLine(hit.path, hit.line);
          });
        }
      }
    }
  };

  const refresh = async (): Promise<void> => {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) {
      cachedTags = [];
      cachedBacklinks = null;
      renderBody();
      return;
    }

    const activeDoc = getDocumentPath();
    try {
      const [tagsRaw, backlinksRaw] = await Promise.all([
        inv('workspace_tags', { folder }),
        activeDoc !== null ? inv('workspace_backlinks', { folder, targetPath: activeDoc }) : Promise.resolve(null),
      ]);
      cachedTags = Array.isArray(tagsRaw) ? (tagsRaw as WorkspaceTag[]) : [];
      cachedBacklinks = backlinksRaw !== null && typeof backlinksRaw === 'object' ? (backlinksRaw as BacklinksReport) : null;
    } catch (error) {
      console.error('[MarkEdit] Failed to refresh backlinks/tags:', error);
    }
    renderBody();
  };

  filterInput.addEventListener('input', () => renderBody());
  (container as unknown as { __refreshLinks?: () => void }).__refreshLinks = () => {
    void refresh();
  };
  onDocumentPathChange(() => {
    if (container.isConnected) {
      void refresh();
    }
  });

  void refresh();
}
