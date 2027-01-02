import { getDocumentPath, onDocumentPathChange } from '../common/documentPath';
import { createElement } from './utils';
import { t, tf } from './i18n';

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

interface TagTreeNode {
  segment: string;
  fullPath: string;
  directTag?: WorkspaceTag;
  totalFiles: number;
  children: TagTreeNode[];
}

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function currentFolderPath(): string | null {
  return (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
}

export function buildNestedTagTree(tags: WorkspaceTag[]): TagTreeNode[] {
  const roots: TagTreeNode[] = [];

  const insert = (list: TagTreeNode[], parts: string[], idx: number, entry: WorkspaceTag): void => {
    const segment = parts[idx];
    const fullPath = parts.slice(0, idx + 1).join('/');
    let node = list.find(item => item.segment === segment);
    if (node === undefined) {
      node = { segment, fullPath, totalFiles: 0, children: [] };
      list.push(node);
    }
    if (idx === parts.length - 1) {
      node.directTag = entry;
      node.totalFiles += entry.count;
    } else {
      insert(node.children, parts, idx + 1, entry);
      node.totalFiles += entry.count;
    }
  };

  for (const entry of tags) {
    const parts = entry.tag.split('/').filter(Boolean);
    if (parts.length > 0) {
      insert(roots, parts, 0, entry);
    }
  }

  const sortNodes = (nodes: TagTreeNode[]) => {
    nodes.sort((a, b) => b.totalFiles - a.totalFiles || a.segment.localeCompare(b.segment));
    for (const node of nodes) {
      sortNodes(node.children);
    }
  };
  sortNodes(roots);
  return roots;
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
  const toolbar = createElement('div', 'markedit-links-toolbar', root);
  const graphBtn = createElement('button', 'markedit-chrome-button', toolbar, t('Graph View')) as HTMLButtonElement;
  graphBtn.type = 'button';
  graphBtn.title = t('Graph View');
  graphBtn.addEventListener('click', () => window.chromeUI?.openGraphModal());

  const diagBtn = createElement('button', 'markedit-chrome-button', toolbar, t('Check Links')) as HTMLButtonElement;
  diagBtn.type = 'button';
  diagBtn.title = t('Check Links');
  diagBtn.addEventListener('click', () => window.chromeUI?.openDiagnosticsModal());

  const filterInput = createElement('input', 'markedit-chrome-input markedit-links-filter') as HTMLInputElement;
  filterInput.type = 'search';
  filterInput.placeholder = t('Filter tags or links…');
  root.appendChild(filterInput);

  const content = createElement('div', 'markedit-links-content', root);
  let selectedTag: string | null = null;
  const collapsedTagPaths = new Set<string>();
  let cachedTags: WorkspaceTag[] = [];
  let cachedBacklinks: BacklinksReport | null = null;

  const renameTagInteractive = async (oldTag: string) => {
    const folder = currentFolderPath();
    const inv = invoke();
    if (folder === null || inv === undefined) {
      return;
    }
    const nextTag = await window.chromeUI?.showTextBox({
      title: 'Rename Tag Across Workspace',
      defaultValue: oldTag,
      placeholder: 'new/tag-name',
    });
    const cleaned = nextTag?.trim().replace(/^#+/, '');
    if (cleaned === undefined || cleaned === '' || cleaned === oldTag) {
      return;
    }
    try {
      await inv('rename_workspace_tag', { folder, oldTag, newTag: cleaned });
      if (selectedTag === oldTag) {
        selectedTag = cleaned;
      }
      await refresh();
    } catch (error) {
      console.error('[MarkEdit] Failed to rename tag:', error);
    }
  };

  const renderBody = () => {
    content.innerHTML = '';
    const folder = currentFolderPath();
    if (folder === null) {
      createElement('div', 'markedit-links-empty', content, t('Open a folder to inspect backlinks and #tags.'));
      return;
    }

    const query = filterInput.value.trim().toLowerCase();

    // 1. Backlinks for the active note
    const backlinksSection = createElement('div', 'markedit-links-section', content);
    const activeDoc = getDocumentPath();
    const backlinkCount = cachedBacklinks?.incomingLinks.length ?? 0;
    createElement('div', 'markedit-links-section-title', backlinksSection, tf('Backlinks ({count})', { count: backlinkCount }));

    if (activeDoc === null) {
      createElement('div', 'markedit-links-hint', backlinksSection, t('Save or open a note to view incoming links.'));
    } else if (cachedBacklinks === null || cachedBacklinks.incomingLinks.length === 0) {
      createElement('div', 'markedit-links-hint', backlinksSection, t('No incoming links yet.'));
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
      createElement('div', 'markedit-links-section-title', mentionSection, tf('Unlinked Mentions ({count})', { count: mentions.length }));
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

    // 3. Nested Workspace #tags tree
    const tagsSection = createElement('div', 'markedit-links-section', content);
    const matchingTags = cachedTags.filter(entry => query.length === 0 || entry.tag.toLowerCase().includes(query));
    createElement('div', 'markedit-links-section-title', tagsSection, tf('Workspace #tags ({count})', { count: matchingTags.length }));

    if (matchingTags.length === 0) {
      createElement('div', 'markedit-links-hint', tagsSection, t('No matching #tags found.'));
      return;
    }

    const treeWrap = createElement('div', 'markedit-links-tag-tree', tagsSection);
    const treeNodes = buildNestedTagTree(matchingTags);

    const renderTagNodes = (nodes: TagTreeNode[], depth: number) => {
      for (const node of nodes) {
        const hasChildren = node.children.length > 0;
        const collapsed = collapsedTagPaths.has(node.fullPath) && query === '';
        const row = createElement('div', 'markedit-links-tag-row', treeWrap);
        row.style.paddingLeft = `${depth * 14 + 4}px`;

        if (hasChildren) {
          const toggle = createElement('button', 'markedit-links-tag-toggle', row, collapsed ? '▸' : '▾') as HTMLButtonElement;
          toggle.type = 'button';
          toggle.addEventListener('click', event => {
            event.stopPropagation();
            if (collapsedTagPaths.has(node.fullPath)) collapsedTagPaths.delete(node.fullPath);
            else collapsedTagPaths.add(node.fullPath);
            renderBody();
          });
        } else {
          createElement('span', 'markedit-links-tag-spacer', row, '');
        }

        const labelBtn = createElement('button', 'markedit-links-tag-chip', row) as HTMLButtonElement;
        labelBtn.type = 'button';
        if (selectedTag === node.fullPath) {
          labelBtn.classList.add('is-active');
        }
        labelBtn.textContent = `#${node.segment} (${node.totalFiles})`;
        labelBtn.title = `#${node.fullPath}`;
        labelBtn.addEventListener('click', () => {
          selectedTag = selectedTag === node.fullPath ? null : node.fullPath;
          renderBody();
        });

        const renameBtn = createElement('button', 'markedit-links-tag-rename', row, '✎') as HTMLButtonElement;
        renameBtn.type = 'button';
        renameBtn.title = `Rename #${node.fullPath}`;
        renameBtn.addEventListener('click', event => {
          event.stopPropagation();
          void renameTagInteractive(node.fullPath);
        });

        if (hasChildren && !collapsed) {
          renderTagNodes(node.children, depth + 1);
        }
      }
    };

    renderTagNodes(treeNodes, 0);

    if (selectedTag !== null) {
      const prefix = `${selectedTag}/`;
      const matchingEntries = matchingTags.filter(e => e.tag === selectedTag || e.tag.startsWith(prefix));
      if (matchingEntries.length > 0) {
        const filesList = createElement('div', 'markedit-links-list', tagsSection);
        const seenHits = new Set<string>();
        for (const entry of matchingEntries) {
          for (const hit of entry.files) {
            const key = `${hit.path}:${hit.line}`;
            if (seenHits.has(key)) continue;
            seenHits.add(key);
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

  const onLangChange = () => {
    if (!container.isConnected) {
      window.removeEventListener('markedit-language-changed', onLangChange);
      return;
    }
    graphBtn.textContent = t('Graph View');
    graphBtn.title = t('Graph View');
    diagBtn.textContent = t('Check Links');
    diagBtn.title = t('Check Links');
    filterInput.placeholder = t('Filter tags or links…');
    renderBody();
  };
  window.addEventListener('markedit-language-changed', onLangChange);

  void refresh();
}
