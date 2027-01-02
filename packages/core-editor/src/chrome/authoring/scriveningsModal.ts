import { getDocumentPath } from '../../common/documentPath';
import { replaceText, ReplaceGranularity } from '../../core';
import { renderMarkdownAsync } from '../../modules/markdown-renderer';
import { getOpenTabTextMap } from '../documentTabs';
import { createButton, createElement } from '../utils';
import authoringCss from './authoring.css?inline';
import {
  authoringRelativePath,
  authoringText,
  countAuthoringWords,
  currentAuthoringFolder,
  ensureAuthoringStyles,
  extractDocumentTitle,
  invokeAuthoringBridge,
  loadAuthoringState,
  normalizeAuthoringPath,
  type AuthoringWorkspaceState,
} from './authoringStore';
import type { AuthoringModalController } from './corkboardModal';

interface ScriveningChapter {
  path: string;
  relPath: string;
  folder: string;
  name: string;
  title: string;
  originalText: string;
  draftText: string;
}

interface WorkspaceFileItem {
  path?: string;
  relativePath?: string;
}

function parentFolder(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(0, idx) : '(root)';
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function highlightQueryInHtml(html: string, query: string): string {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return html;
  }
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  return html.replace(/(>[^<]*<)/g, seg => seg.replace(re, '<mark class="sm-scrivenings-highlight">$1</mark>'));
}

export function createScriveningsModal(options: { onClose: () => void }): AuthoringModalController {
  ensureAuthoringStyles(authoringCss);

  let state: AuthoringWorkspaceState | null = null;
  let folderPath = currentAuthoringFolder();
  let chapters: ScriveningChapter[] = [];
  let folderFilter = '__all__';
  let mode: 'edit' | 'read' = 'edit';
  let searchQuery = '';

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop sm-authoring-backdrop');
  const modal = createElement('div', 'sm-authoring-modal', backdrop);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', authoringText('폴더 연속 보기', 'Continuous Folder View'));

  const header = createElement('div', 'sm-authoring-header', modal);
  const titleEl = createElement('div', 'sm-authoring-title', header, authoringText('폴더 연속 보기', 'Continuous Folder View'));
  const closeBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button');
  header.appendChild(closeBtn);

  const toolbar = createElement('div', 'sm-authoring-toolbar', modal);
  const seg = createElement('div', 'sm-authoring-seg', toolbar);
  const editBtn = createButton(authoringText('연속 편집', 'Edit'), () => {
    mode = 'edit';
    void render();
  }, 'sm-authoring-seg-btn is-active');
  const readBtn = createButton(authoringText('연속 읽기', 'Read'), () => {
    mode = 'read';
    void render();
  }, 'sm-authoring-seg-btn');
  seg.append(editBtn, readBtn);

  const folderSelect = createElement('select', 'markedit-chrome-select', toolbar);
  folderSelect.addEventListener('change', () => {
    folderFilter = folderSelect.value;
    populateJumpSelect();
    void render();
  });

  const jumpSelect = createElement('select', 'markedit-chrome-select', toolbar);
  jumpSelect.addEventListener('change', () => {
    const target = body.querySelector<HTMLElement>(`[data-chapter-rel="${jumpSelect.value}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const searchInput = createElement('input', 'markedit-chrome-input', toolbar);
  searchInput.type = 'search';
  searchInput.placeholder = authoringText('전체 챕터 검색…', 'Search chapters…');
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    void render();
  });

  const summaryEl = createElement('div', 'sm-authoring-summary', toolbar, authoringText('불러오는 중…', 'Loading…'));
  const body = createElement('div', 'sm-authoring-body', modal);

  const footer = createElement('div', 'sm-authoring-footer', modal);
  const saveAllBtn = createButton(authoringText('변경된 챕터 저장', 'Save Modified Chapters'), () => {
    void saveDirtyChapters();
  }, 'markedit-chrome-button markedit-chrome-action-button');
  const footerCloseBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button');
  footer.append(saveAllBtn, footerCloseBtn);

  const onLanguageChanged = () => {
    if (!backdrop.isConnected) {
      window.removeEventListener('markedit-language-changed', onLanguageChanged);
      return;
    }
    const title = authoringText('폴더 연속 보기', 'Continuous Folder View');
    modal.setAttribute('aria-label', title);
    titleEl.textContent = title;
    closeBtn.textContent = authoringText('닫기', 'Close');
    footerCloseBtn.textContent = authoringText('닫기', 'Close');
    editBtn.textContent = authoringText('연속 편집', 'Edit');
    readBtn.textContent = authoringText('연속 읽기', 'Read');
    searchInput.placeholder = authoringText('전체 챕터 검색…', 'Search chapters…');
    saveAllBtn.textContent = authoringText('변경된 챕터 저장', 'Save Modified Chapters');
    populateFolderSelect();
    populateJumpSelect();
    void render();
  };
  window.addEventListener('markedit-language-changed', onLanguageChanged);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  window.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  function close(): void {
    window.removeEventListener('markedit-language-changed', onLanguageChanged);
    window.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    options.onClose();
  }

  function visibleChapters(): ScriveningChapter[] {
    const base = chapters.filter(ch => folderFilter === '__all__' || ch.folder === folderFilter);
    const savedOrder = state?.folderOrder[folderFilter] ?? [];
    const ordered = savedOrder.length === 0
      ? base
      : [...base].sort((a, b) => {
        const ia = savedOrder.indexOf(a.relPath);
        const ib = savedOrder.indexOf(b.relPath);
        if (ia >= 0 && ib >= 0) {
          return ia - ib;
        }
        if (ia >= 0) {
          return -1;
        }
        if (ib >= 0) {
          return 1;
        }
        return a.relPath.localeCompare(b.relPath, undefined, { numeric: true });
      });

    const q = searchQuery.trim().toLowerCase();
    if (q === '') {
      return ordered;
    }
    return ordered.filter(ch => ch.draftText.toLowerCase().includes(q) || ch.title.toLowerCase().includes(q));
  }

  function updateSummary(): void {
    const list = visibleChapters();
    const words = list.reduce((sum, ch) => sum + countAuthoringWords(ch.draftText), 0);
    const dirtyCount = chapters.filter(ch => ch.draftText !== ch.originalText).length;
    summaryEl.textContent = dirtyCount > 0
      ? authoringText(
        `${list.length}개 챕터 · ${words.toLocaleString()} 단어 · 수정됨 ${dirtyCount}`,
        `${list.length} chapters · ${words.toLocaleString()} words · ${dirtyCount} modified`,
      )
      : authoringText(
        `${list.length}개 챕터 · ${words.toLocaleString()} 단어`,
        `${list.length} chapters · ${words.toLocaleString()} words`,
      );
    saveAllBtn.disabled = dirtyCount === 0;
  }

  function populateFolderSelect(): void {
    const folders = [...new Set(chapters.map(c => c.folder))].sort((a, b) => a.localeCompare(b));
    folderSelect.innerHTML = '';
    const all = document.createElement('option');
    all.value = '__all__';
    all.textContent = authoringText(`모든 폴더 (${chapters.length})`, `All Folders (${chapters.length})`);
    folderSelect.appendChild(all);
    for (const f of folders) {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = `${f} (${chapters.filter(c => c.folder === f).length})`;
      folderSelect.appendChild(opt);
    }
    folderSelect.value = folderFilter;
  }

  function populateJumpSelect(): void {
    jumpSelect.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = authoringText('챕터 이동…', 'Jump to chapter…');
    jumpSelect.appendChild(placeholder);
    for (const ch of visibleChapters()) {
      const opt = document.createElement('option');
      opt.value = ch.relPath;
      opt.textContent = ch.title || ch.name;
      jumpSelect.appendChild(opt);
    }
  }

  async function saveDirtyChapters(): Promise<void> {
    const inv = invokeAuthoringBridge();
    const activeDoc = getDocumentPath();
    for (const ch of chapters) {
      if (ch.draftText === ch.originalText) {
        continue;
      }
      if (inv !== undefined) {
        try {
          await inv('write_file_text', { path: ch.path, text: ch.draftText });
        } catch {
          // ignore
        }
      }
      if (activeDoc !== null && normalizeAuthoringPath(activeDoc) === normalizeAuthoringPath(ch.path)) {
        replaceText(ch.draftText, ReplaceGranularity.wholeDocument);
      }
      ch.originalText = ch.draftText;
    }
    updateSummary();
    void render();
  }

  async function render(): Promise<void> {
    editBtn.classList.toggle('is-active', mode === 'edit');
    readBtn.classList.toggle('is-active', mode === 'read');
    updateSummary();

    const list = visibleChapters();
    body.innerHTML = '';
    if (list.length === 0) {
      createElement('div', 'markedit-sidebar-empty', body, authoringText('일치하는 챕터가 없습니다.', 'No matching chapters.'));
      return;
    }

    const wrap = createElement('div', 'sm-scrivenings-list', body);
    for (const ch of list) {
      const unit = createElement('section', 'sm-scrivenings-unit', wrap);
      unit.dataset.chapterRel = ch.relPath;
      const head = createElement(
        'div',
        `sm-scrivenings-unit-head${ch.draftText !== ch.originalText ? ' is-dirty' : ''}`,
        unit,
      );
      createElement('span', '', head, `${ch.title} (${ch.relPath})`);
      const wc = createElement('span', 'sm-corkboard-card-path', head, authoringText(`${countAuthoringWords(ch.draftText).toLocaleString()} 단어`, `${countAuthoringWords(ch.draftText).toLocaleString()} words`));

      if (mode === 'edit') {
        const ta = createElement('textarea', 'sm-scrivenings-textarea', unit);
        ta.value = ch.draftText;
        ta.addEventListener('input', () => {
          ch.draftText = ta.value;
          head.classList.toggle('is-dirty', ch.draftText !== ch.originalText);
          wc.textContent = authoringText(`${countAuthoringWords(ch.draftText).toLocaleString()} 단어`, `${countAuthoringWords(ch.draftText).toLocaleString()} words`);
          updateSummary();
        });
      } else {
        const readWrap = createElement('div', 'markedit-preview-body sm-scrivenings-read', unit);
        let html = '';
        try {
          html = await renderMarkdownAsync(ch.draftText);
        } catch {
          html = `<pre>${escapeHtml(ch.draftText)}</pre>`;
        }
        readWrap.innerHTML = highlightQueryInHtml(html, searchQuery);
      }
    }
  }

  async function loadData(): Promise<void> {
    folderPath = currentAuthoringFolder();
    state = await loadAuthoringState(folderPath);
    chapters = [];
    const inv = invokeAuthoringBridge();
    const openTabs = getOpenTabTextMap();

    if (inv !== undefined && folderPath !== null) {
      const activeFolder = folderPath;
      try {
        const listed = await inv('workspace_file_index', { folder: activeFolder }) as WorkspaceFileItem[] | null;
        const files = (Array.isArray(listed) ? listed : [])
          .map(item => {
            const rel = typeof item.relativePath === 'string' && item.relativePath.length > 0
              ? normalizeAuthoringPath(item.relativePath)
              : (typeof item.path === 'string' ? authoringRelativePath(item.path, activeFolder) : '');
            const full = typeof item.path === 'string' && item.path.length > 0
              ? item.path
              : `${activeFolder.replace(/\/+$/, '')}/${rel}`;
            return { path: full, relPath: rel };
          })
          .filter(f => f.relPath.length > 0 && /\.(md|markdown|mdown|mkd)$/i.test(f.relPath));

        if (files.length > 0) {
          const resp = await inv('compile_read_sources', {
            folder: activeFolder,
            paths: files.map(f => f.relPath),
          }) as { files?: Record<string, string> } | null;
          const map = resp?.files ?? {};
          for (const f of files) {
            const raw = openTabs.get(f.path) ?? openTabs.get(f.relPath) ?? (map[f.relPath] as string | undefined) ?? '';
            const name = f.relPath.split('/').pop() ?? f.relPath;
            chapters.push({
              path: f.path,
              relPath: f.relPath,
              folder: parentFolder(f.relPath),
              name,
              title: extractDocumentTitle(raw, name),
              originalText: raw,
              draftText: raw,
            });
          }
        }
      } catch {
        // ignore
      }
    }

    if (chapters.length === 0) {
      for (const [docPath, text] of openTabs) {
        const rel = authoringRelativePath(docPath, folderPath);
        const name = rel.split('/').pop() ?? rel;
        chapters.push({
          path: docPath,
          relPath: rel,
          folder: parentFolder(rel),
          name,
          title: extractDocumentTitle(text, name),
          originalText: text,
          draftText: text,
        });
      }
    }

    populateFolderSelect();
    populateJumpSelect();
    await render();
  }

  void loadData();

  return {
    element: backdrop,
    focus: () => closeBtn.focus(),
    close,
  };
}
