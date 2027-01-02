import { getDocumentPath } from '../../common/documentPath';
import { replaceText, ReplaceGranularity } from '../../core';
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
  getAuthoringLabelOptions,
  getAuthoringStatusOptions,
  invokeAuthoringBridge,
  loadAuthoringState,
  normalizeAuthoringPath,
  parseAuthoringMeta,
  saveAuthoringState,
  updateYamlAuthoringMeta,
  type AuthoringLabel,
  type AuthoringMeta,
  type AuthoringStatus,
  type AuthoringWorkspaceState,
} from './authoringStore';

interface CorkboardEntry {
  path: string;
  relPath: string;
  folder: string;
  name: string;
  title: string;
  rawText: string;
  wordCount: number;
  meta: AuthoringMeta;
}

interface WorkspaceFileItem {
  path?: string;
  relativePath?: string;
  name?: string;
}

export interface AuthoringModalController {
  readonly element: HTMLElement;
  focus(): void;
  close(): void;
}

function parentFolder(relPath: string): string {
  const norm = normalizeAuthoringPath(relPath);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '(root)';
}

function baseFileName(relPath: string): string {
  const norm = normalizeAuthoringPath(relPath);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function labelColor(label: AuthoringLabel): string {
  return getAuthoringLabelOptions().find(o => o.id === label)?.color ?? 'transparent';
}

export function createCorkboardModal(options: { onClose: () => void }): AuthoringModalController {
  ensureAuthoringStyles(authoringCss);

  let state: AuthoringWorkspaceState | null = null;
  let folderPath = currentAuthoringFolder();
  let entries: CorkboardEntry[] = [];
  let viewMode: 'corkboard' | 'outliner' = 'corkboard';
  let folderFilter = '__all__';
  let statusFilter: 'all' | AuthoringStatus = 'all';
  let dragSourceRel: string | null = null;

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop sm-authoring-backdrop');
  const modal = createElement('div', 'sm-authoring-modal', backdrop);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', authoringText('코르크보드 · 아웃라이너', 'Corkboard & Outliner'));

  const header = createElement('div', 'sm-authoring-header', modal);
  const titleEl = createElement('div', 'sm-authoring-title', header, authoringText('코르크보드 · 아웃라이너', 'Corkboard & Outliner'));
  const closeBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button');
  header.appendChild(closeBtn);

  const toolbar = createElement('div', 'sm-authoring-toolbar', modal);
  const seg = createElement('div', 'sm-authoring-seg', toolbar);
  const corkBtn = createButton(authoringText('카드', 'Cards'), () => {
    viewMode = 'corkboard';
    render();
  }, 'sm-authoring-seg-btn is-active');
  corkBtn.dataset.view = 'corkboard';
  const outlineBtn = createButton(authoringText('아웃라이너', 'Outliner'), () => {
    viewMode = 'outliner';
    render();
  }, 'sm-authoring-seg-btn');
  outlineBtn.dataset.view = 'outliner';
  seg.append(corkBtn, outlineBtn);

  const folderSelect = createElement('select', 'markedit-chrome-select', toolbar);
  folderSelect.setAttribute('aria-label', 'Folder filter');
  folderSelect.addEventListener('change', () => {
    folderFilter = folderSelect.value;
    render();
  });

  const statusSelect = createElement('select', 'markedit-chrome-select', toolbar);
  statusSelect.setAttribute('aria-label', 'Status filter');
  const rebuildStatusOptions = () => {
    statusSelect.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = authoringText('모든 상태', 'All Statuses');
    statusSelect.appendChild(allOpt);
    for (const st of getAuthoringStatusOptions()) {
      const o = document.createElement('option');
      o.value = st.id;
      o.textContent = st.label;
      statusSelect.appendChild(o);
    }
    statusSelect.value = statusFilter;
  };
  rebuildStatusOptions();
  statusSelect.addEventListener('change', () => {
    statusFilter = statusSelect.value as 'all' | AuthoringStatus;
    render();
  });

  const summaryEl = createElement('div', 'sm-authoring-summary', toolbar, authoringText('불러오는 중…', 'Loading…'));
  const body = createElement('div', 'sm-authoring-body', modal);

  const footer = createElement('div', 'sm-authoring-footer', modal);
  const refreshBtn = createButton(authoringText('새로고침', 'Refresh'), () => {
    void loadData();
  }, 'markedit-chrome-button');
  const doneBtn = createButton(authoringText('완료', 'Done'), close, 'markedit-chrome-button markedit-chrome-action-button');
  footer.append(refreshBtn, doneBtn);

  const onLanguageChanged = () => {
    if (!backdrop.isConnected) {
      window.removeEventListener('markedit-language-changed', onLanguageChanged);
      return;
    }
    const title = authoringText('코르크보드 · 아웃라이너', 'Corkboard & Outliner');
    modal.setAttribute('aria-label', title);
    titleEl.textContent = title;
    closeBtn.textContent = authoringText('닫기', 'Close');
    corkBtn.textContent = authoringText('카드', 'Cards');
    outlineBtn.textContent = authoringText('아웃라이너', 'Outliner');
    rebuildStatusOptions();
    refreshBtn.textContent = authoringText('새로고침', 'Refresh');
    doneBtn.textContent = authoringText('완료', 'Done');
    if (typeof populateFolderSelect === 'function') {
      populateFolderSelect();
    }
    render();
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

  function sortedFilteredEntries(): CorkboardEntry[] {
    const filtered = entries.filter(e => {
      if (folderFilter !== '__all__' && e.folder !== folderFilter) {
        return false;
      }
      if (statusFilter !== 'all' && e.meta.status !== statusFilter) {
        return false;
      }
      return true;
    });

    const orderKey = folderFilter;
    const savedOrder = state?.folderOrder[orderKey] ?? [];
    if (savedOrder.length === 0) {
      return filtered;
    }
    const orderMap = new Map<string, number>(savedOrder.map((p, i) => [p, i]));
    return [...filtered].sort((a, b) => {
      const ia = orderMap.get(a.relPath);
      const ib = orderMap.get(b.relPath);
      if (ia !== undefined && ib !== undefined) {
        return ia - ib;
      }
      if (ia !== undefined) {
        return -1;
      }
      if (ib !== undefined) {
        return 1;
      }
      return a.relPath.localeCompare(b.relPath, undefined, { numeric: true });
    });
  }

  async function persistEntryMeta(entry: CorkboardEntry, patch: Partial<AuthoringMeta>): Promise<void> {
    const updated = updateYamlAuthoringMeta(entry.rawText, patch);
    entry.rawText = updated;
    entry.meta = parseAuthoringMeta(updated);
    entry.wordCount = countAuthoringWords(updated);
    entry.title = extractDocumentTitle(updated, entry.name);

    const activePath = getDocumentPath();
    if (activePath !== null && normalizeAuthoringPath(activePath) === normalizeAuthoringPath(entry.path)) {
      replaceText(updated, ReplaceGranularity.wholeDocument);
    }

    const inv = invokeAuthoringBridge();
    if (inv !== undefined) {
      try {
        await inv('write_file_text', { path: entry.path, text: updated });
      } catch {
        // ignore outside desktop runtime
      }
    }
  }

  async function reorderEntries(fromRel: string, toRel: string): Promise<void> {
    if (fromRel === toRel || state === null) {
      return;
    }
    const list = sortedFilteredEntries().map(e => e.relPath);
    const fromIdx = list.indexOf(fromRel);
    const toIdx = list.indexOf(toRel);
    if (fromIdx < 0 || toIdx < 0) {
      return;
    }
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    state.folderOrder[folderFilter] = list;
    await saveAuthoringState(folderPath, state);
    render();
  }

  function populateFolderSelect(): void {
    const folders = [...new Set(entries.map(e => e.folder))].sort((a, b) => a.localeCompare(b));
    folderSelect.innerHTML = '';
    const all = document.createElement('option');
    all.value = '__all__';
    all.textContent = authoringText(`모든 폴더 (${entries.length})`, `All Folders (${entries.length})`);
    folderSelect.appendChild(all);
    for (const f of folders) {
      const count = entries.filter(e => e.folder === f).length;
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = `${f} (${count})`;
      folderSelect.appendChild(opt);
    }
    if (folderFilter !== '__all__' && !folders.includes(folderFilter)) {
      folderFilter = '__all__';
    }
    folderSelect.value = folderFilter;
  }

  function openEntry(entry: CorkboardEntry): void {
    const inv = invokeAuthoringBridge();
    if (inv !== undefined) {
      void inv('open_document', { path: entry.path });
    }
    close();
  }

  function buildMetaControls(entry: CorkboardEntry): HTMLElement {
    const row = createElement('div', 'sm-corkboard-controls');
    const stSelect = createElement('select', 'markedit-chrome-select', row);
    for (const st of getAuthoringStatusOptions()) {
      const o = document.createElement('option');
      o.value = st.id;
      o.textContent = st.label;
      o.selected = st.id === entry.meta.status;
      stSelect.appendChild(o);
    }
    stSelect.addEventListener('change', () => {
      void (async () => {
        await persistEntryMeta(entry, { status: stSelect.value as AuthoringStatus });
        render();
      })();
    });

    const lblSelect = createElement('select', 'markedit-chrome-select', row);
    for (const lb of getAuthoringLabelOptions()) {
      const o = document.createElement('option');
      o.value = lb.id;
      o.textContent = lb.label;
      o.selected = lb.id === entry.meta.label;
      lblSelect.appendChild(o);
    }
    lblSelect.addEventListener('change', () => {
      void (async () => {
        await persistEntryMeta(entry, { label: lblSelect.value as AuthoringLabel });
        render();
      })();
    });

    const targetInput = createElement('input', 'sm-corkboard-target-input', row);
    targetInput.type = 'number';
    targetInput.min = '0';
    targetInput.placeholder = authoringText('목표', 'Target');
    targetInput.value = entry.meta.targetWords !== null ? String(entry.meta.targetWords) : '';
    targetInput.addEventListener('change', () => {
      const val = Number(targetInput.value);
      void (async () => {
        await persistEntryMeta(entry, {
          targetWords: Number.isFinite(val) && val > 0 ? Math.round(val) : null,
        });
        render();
      })();
    });

    return row;
  }

  function render(): void {
    corkBtn.classList.toggle('is-active', viewMode === 'corkboard');
    outlineBtn.classList.toggle('is-active', viewMode === 'outliner');

    const visible = sortedFilteredEntries();
    const totalWords = visible.reduce((sum, e) => sum + e.wordCount, 0);
    const totalTarget = visible.reduce((sum, e) => sum + (e.meta.targetWords ?? 0), 0);
    summaryEl.textContent = totalTarget > 0
      ? authoringText(
        `${visible.length}개 문서 · ${totalWords.toLocaleString()} / ${totalTarget.toLocaleString()} 단어 (${Math.min(100, Math.round((totalWords / totalTarget) * 100))}%)`,
        `${visible.length} docs · ${totalWords.toLocaleString()} / ${totalTarget.toLocaleString()} words (${Math.min(100, Math.round((totalWords / totalTarget) * 100))}%)`,
      )
      : authoringText(
        `${visible.length}개 문서 · ${totalWords.toLocaleString()} 단어`,
        `${visible.length} docs · ${totalWords.toLocaleString()} words`,
      );

    body.innerHTML = '';
    if (visible.length === 0) {
      createElement('div', 'markedit-sidebar-empty', body, authoringText('표시할 마크다운 문서가 없습니다. 폴더를 먼저 열어주세요.', 'No Markdown documents to display. Open a folder first.'));
      return;
    }

    if (viewMode === 'corkboard') {
      const grid = createElement('div', 'sm-corkboard-grid', body);
      for (const entry of visible) {
        const card = createElement('div', 'sm-corkboard-card', grid);
        card.draggable = true;
        card.dataset.relPath = entry.relPath;
        card.addEventListener('dragstart', () => {
          dragSourceRel = entry.relPath;
          card.classList.add('is-dragging');
        });
        card.addEventListener('dragend', () => {
          dragSourceRel = null;
          card.classList.remove('is-dragging');
        });
        card.addEventListener('dragover', ev => {
          if (dragSourceRel !== null && dragSourceRel !== entry.relPath) {
            ev.preventDefault();
          }
        });
        card.addEventListener('drop', ev => {
          ev.preventDefault();
          if (dragSourceRel !== null) {
            void reorderEntries(dragSourceRel, entry.relPath);
          }
        });

        const stripe = createElement('div', 'sm-corkboard-stripe', card);
        stripe.style.background = labelColor(entry.meta.label);

        const head = createElement('div', 'sm-corkboard-card-head', card);
        const titleWrap = createElement('div', '', head);
        createElement('div', 'sm-corkboard-card-title', titleWrap, entry.title);
        createElement('div', 'sm-corkboard-card-path', titleWrap, entry.relPath);
        head.appendChild(createButton(authoringText('열기', 'Open'), () => openEntry(entry), 'markedit-chrome-button'));

        const syn = createElement('textarea', 'sm-corkboard-synopsis', card);
        syn.placeholder = authoringText('시놉시스 (YAML synopsis 자동 저장)', 'Synopsis (auto-saved to YAML)');
        syn.value = entry.meta.synopsis;
        syn.addEventListener('blur', () => {
          if (syn.value.trim() !== entry.meta.synopsis.trim()) {
            void persistEntryMeta(entry, { synopsis: syn.value });
          }
        });

        card.appendChild(buildMetaControls(entry));

        if (entry.meta.targetWords !== null && entry.meta.targetWords > 0) {
          const pct = Math.min(100, Math.round((entry.wordCount / entry.meta.targetWords) * 100));
          const track = createElement('div', 'sm-progress-track', card);
          const fill = createElement('div', `sm-progress-fill${pct >= 100 ? ' is-done' : ''}`, track);
          fill.style.width = `${pct}%`;
          const metaRow = createElement('div', 'sm-corkboard-meta-row', card);
          createElement('span', '', metaRow, `${entry.wordCount.toLocaleString()} / ${entry.meta.targetWords.toLocaleString()}`);
          createElement('span', '', metaRow, `${pct}%`);
        } else {
          const metaRow = createElement('div', 'sm-corkboard-meta-row', card);
          createElement('span', '', metaRow, authoringText(`${entry.wordCount.toLocaleString()} 단어`, `${entry.wordCount.toLocaleString()} words`));
        }
      }
      return;
    }

    // Outliner Table View
    const table = createElement('table', 'sm-outliner-table', body);
    const thead = createElement('thead', '', table);
    const headRow = createElement('tr', '', thead);
    for (const label of [
      authoringText('문서', 'Document'),
      authoringText('폴더', 'Folder'),
      authoringText('시놉시스', 'Synopsis'),
      authoringText('상태', 'Status'),
      authoringText('라벨', 'Label'),
      authoringText('단어 / 목표', 'Words / Target'),
      '',
    ]) {
      createElement('th', '', headRow, label);
    }
    const tbody = createElement('tbody', '', table);
    for (const entry of visible) {
      const tr = createElement('tr', '', tbody);
      tr.dataset.relPath = entry.relPath;
      const tdTitle = createElement('td', '', tr);
      createElement('div', 'sm-corkboard-card-title', tdTitle, entry.title);
      createElement('div', 'sm-corkboard-card-path', tdTitle, entry.name);
      createElement('td', '', tr, entry.folder);

      const tdSyn = createElement('td', '', tr);
      const synInput = createElement('input', 'markedit-chrome-input', tdSyn);
      synInput.type = 'text';
      synInput.value = entry.meta.synopsis;
      synInput.style.width = '100%';
      synInput.addEventListener('blur', () => {
        if (synInput.value.trim() !== entry.meta.synopsis.trim()) {
          void persistEntryMeta(entry, { synopsis: synInput.value });
        }
      });

      const tdStatus = createElement('td', '', tr);
      const stSel = createElement('select', 'markedit-chrome-select', tdStatus);
      for (const st of getAuthoringStatusOptions()) {
        const o = document.createElement('option');
        o.value = st.id;
        o.textContent = st.label;
        o.selected = st.id === entry.meta.status;
        stSel.appendChild(o);
      }
      stSel.addEventListener('change', () => {
        void (async () => {
          await persistEntryMeta(entry, { status: stSel.value as AuthoringStatus });
          render();
        })();
      });

      const tdLabel = createElement('td', '', tr);
      const lbSel = createElement('select', 'markedit-chrome-select', tdLabel);
      for (const lb of getAuthoringLabelOptions()) {
        const o = document.createElement('option');
        o.value = lb.id;
        o.textContent = lb.label;
        o.selected = lb.id === entry.meta.label;
        lbSel.appendChild(o);
      }
      lbSel.addEventListener('change', () => {
        void (async () => {
          await persistEntryMeta(entry, { label: lbSel.value as AuthoringLabel });
          render();
        })();
      });

      const tdCount = createElement('td', '', tr);
      const tText = entry.meta.targetWords !== null
        ? `${entry.wordCount.toLocaleString()} / ${entry.meta.targetWords.toLocaleString()}`
        : entry.wordCount.toLocaleString();
      createElement('span', '', tdCount, tText);

      const tdOpen = createElement('td', '', tr);
      tdOpen.appendChild(createButton(authoringText('열기', 'Open'), () => openEntry(entry), 'markedit-chrome-button'));
    }
  }

  async function loadData(): Promise<void> {
    folderPath = currentAuthoringFolder();
    state = await loadAuthoringState(folderPath);
    entries = [];

    const inv = invokeAuthoringBridge();
    const openTabs = getOpenTabTextMap();
    const fileList: Array<{ path: string; relPath: string }> = [];

    if (inv !== undefined && folderPath !== null) {
      try {
        const listed = await inv('workspace_file_index', { folder: folderPath }) as WorkspaceFileItem[] | null;
        if (Array.isArray(listed)) {
          for (const item of listed) {
            const rel = typeof item.relativePath === 'string' && item.relativePath.length > 0
              ? normalizeAuthoringPath(item.relativePath)
              : (typeof item.path === 'string' ? authoringRelativePath(item.path, folderPath) : '');
            const full = typeof item.path === 'string' && item.path.length > 0
              ? item.path
              : `${folderPath.replace(/\/+$/, '')}/${rel}`;
            if (rel.length > 0 && /\.(md|markdown|mdown|mkd)$/i.test(rel)) {
              fileList.push({ path: full, relPath: rel });
            }
          }
        }
      } catch {
        // ignore
      }

      if (fileList.length > 0) {
        let loadedSources: Record<string, string> = {};
        try {
          const resp = await inv('compile_read_sources', {
            folder: folderPath,
            paths: fileList.map(f => f.relPath),
          }) as { files?: Record<string, string> } | null;
          if (resp?.files !== undefined) {
            loadedSources = resp.files;
          }
        } catch {
          // ignore
        }

        for (const file of fileList) {
          const raw = openTabs.get(file.path) ?? openTabs.get(file.relPath) ?? (loadedSources[file.relPath] as string | undefined) ?? '';
          const name = baseFileName(file.relPath);
          entries.push({
            path: file.path,
            relPath: file.relPath,
            folder: parentFolder(file.relPath),
            name,
            title: extractDocumentTitle(raw, name),
            rawText: raw,
            wordCount: countAuthoringWords(raw),
            meta: parseAuthoringMeta(raw),
          });
        }
      }
    }

    if (entries.length === 0) {
      for (const [docPath, text] of openTabs) {
        const rel = authoringRelativePath(docPath, folderPath);
        const name = baseFileName(rel);
        entries.push({
          path: docPath,
          relPath: rel,
          folder: parentFolder(rel),
          name,
          title: extractDocumentTitle(text, name),
          rawText: text,
          wordCount: countAuthoringWords(text),
          meta: parseAuthoringMeta(text),
        });
      }
    }

    populateFolderSelect();
    render();
  }

  void loadData();

  return {
    element: backdrop,
    focus: () => closeBtn.focus(),
    close,
  };
}
