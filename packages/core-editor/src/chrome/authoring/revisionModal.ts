import { getDocumentPath } from '../../common/documentPath';
import { getEditorText } from '../../core';
import { getOpenTabTextMap } from '../documentTabs';
import { createButton, createElement } from '../utils';
import authoringCss from './authoring.css?inline';
import {
  authoringRelativePath,
  authoringText,
  currentAuthoringFolder,
  ensureAuthoringStyles,
  generateAuthoringId,
  getRevisionColorOptions,
  invokeAuthoringBridge,
  loadAuthoringState,
  normalizeAuthoringPath,
  saveAuthoringState,
  type AuthoringRevisionSet,
  type AuthoringWorkspaceState,
} from './authoringStore';
import type { AuthoringModalController } from './corkboardModal';
import {
  computeRevisionChangedLines,
  refreshRevisionGutter,
  resolveRevisionBaseline,
} from './revisionModeExtension';

interface WorkspaceFileItem {
  path?: string;
  relativePath?: string;
}

export function createRevisionModal(options: { onClose: () => void }): AuthoringModalController {
  ensureAuthoringStyles(authoringCss);

  const folder = currentAuthoringFolder();
  const colors = getRevisionColorOptions();
  let selectedColor = colors[0].color;
  let state: AuthoringWorkspaceState | null = null;

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop sm-authoring-backdrop');
  const modal = createElement('div', 'sm-authoring-modal is-compact', backdrop);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', authoringText('개정 추적 · 변경 표시', 'Revision Tracking'));

  const header = createElement('div', 'sm-authoring-header', modal);
  const titleEl = createElement('div', 'sm-authoring-title', header, authoringText('개정 추적 · 변경 표시', 'Revision Tracking'));
  const closeBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button');
  header.appendChild(closeBtn);

  const toolbar = createElement('div', 'sm-authoring-toolbar', modal);
  const nameInput = createElement('input', 'markedit-chrome-input', toolbar);
  nameInput.type = 'text';
  nameInput.placeholder = authoringText('개정 차수 이름 (예: 1차 퇴고)', 'Revision name (e.g., Rev 1)');
  nameInput.style.minWidth = '180px';

  const palette = createElement('div', 'sm-rev-palette', toolbar);
  const colorButtons: HTMLButtonElement[] = [];
  for (const c of colors) {
    const btn = createElement('button', `sm-rev-color-btn${c.color === selectedColor ? ' is-selected' : ''}`, palette);
    btn.type = 'button';
    btn.style.background = c.color;
    btn.title = c.label;
    btn.addEventListener('click', () => {
      selectedColor = c.color;
      colorButtons.forEach((b, idx) => {
        b.classList.toggle('is-selected', colors[idx].color === selectedColor);
      });
    });
    colorButtons.push(btn);
  }

  const createBtn = createButton(authoringText('기준본 생성', 'Create Baseline'), () => {
    void createRevisionSet();
  }, 'markedit-chrome-button markedit-chrome-action-button');
  toolbar.appendChild(createBtn);

  const body = createElement('div', 'sm-authoring-body', modal);
  const footer = createElement('div', 'sm-authoring-footer', modal);
  const turnOffBtn = createButton(authoringText('표시 끄기', 'Turn Off'), () => {
    void setActiveRevision(null);
  }, 'markedit-chrome-button');
  const doneBtn = createButton(authoringText('완료', 'Done'), close, 'markedit-chrome-button markedit-chrome-action-button');
  footer.append(turnOffBtn, doneBtn);

  const onLanguageChanged = () => {
    if (!backdrop.isConnected) {
      window.removeEventListener('markedit-language-changed', onLanguageChanged);
      return;
    }
    const title = authoringText('개정 추적 · 변경 표시', 'Revision Tracking');
    modal.setAttribute('aria-label', title);
    titleEl.textContent = title;
    closeBtn.textContent = authoringText('닫기', 'Close');
    nameInput.placeholder = authoringText('개정 차수 이름 (예: 1차 퇴고)', 'Revision name (e.g., Rev 1)');
    const localizedColors = getRevisionColorOptions();
    colorButtons.forEach((b, idx) => {
      const opt = localizedColors.at(idx);
      if (opt !== undefined) b.title = opt.label;
    });
    createBtn.textContent = authoringText('기준본 생성', 'Create Baseline');
    turnOffBtn.textContent = authoringText('표시 끄기', 'Turn Off');
    doneBtn.textContent = authoringText('완료', 'Done');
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

  async function captureBaselines(): Promise<Record<string, string>> {
    const map: Record<string, string> = {};
    const activePath = getDocumentPath();
    if (activePath !== null) {
      const text = getEditorText();
      map[normalizeAuthoringPath(activePath)] = text;
      map[authoringRelativePath(activePath, folder)] = text;
    }
    for (const [docPath, text] of getOpenTabTextMap()) {
      map[normalizeAuthoringPath(docPath)] = text;
      map[authoringRelativePath(docPath, folder)] = text;
    }
    const inv = invokeAuthoringBridge();
    if (inv !== undefined && folder !== null) {
      try {
        const listed = await inv('workspace_file_index', { folder }) as WorkspaceFileItem[] | null;
        const rels = (Array.isArray(listed) ? listed : [])
          .map(item => (typeof item.relativePath === 'string' && item.relativePath.length > 0
            ? normalizeAuthoringPath(item.relativePath)
            : (typeof item.path === 'string' ? authoringRelativePath(item.path, folder) : '')))
          .filter(rel => rel.length > 0 && /\.(md|markdown|mdown|mkd)$/i.test(rel));
        if (rels.length > 0) {
          const resp = await inv('compile_read_sources', { folder, paths: rels }) as { files?: Record<string, string> } | null;
          const files = resp?.files ?? {};
          for (const [rel, text] of Object.entries(files)) {
            if (!(rel in map)) {
              map[rel] = text;
            }
          }
        }
      } catch {
        // ignore outside desktop host
      }
    }
    return map;
  }

  async function createRevisionSet(): Promise<void> {
    if (state === null) {
      return;
    }
    const label = nameInput.value.trim() || authoringText(`개정 ${state.revisionSets.length + 1}차`, `Revision ${state.revisionSets.length + 1}`);
    const baselineByPath = await captureBaselines();
    const revSet: AuthoringRevisionSet = {
      id: generateAuthoringId('rev'),
      name: label,
      color: selectedColor,
      createdAt: new Date().toISOString(),
      baselineByPath,
    };
    state.revisionSets.unshift(revSet);
    state.activeRevisionSetId = revSet.id;
    nameInput.value = '';
    await saveAuthoringState(folder, state);
    refreshRevisionGutter();
    render();
  }

  async function setActiveRevision(id: string | null): Promise<void> {
    if (state === null) {
      return;
    }
    state.activeRevisionSetId = id;
    await saveAuthoringState(folder, state);
    refreshRevisionGutter();
    render();
  }

  async function deleteRevision(id: string): Promise<void> {
    if (state === null) {
      return;
    }
    state.revisionSets = state.revisionSets.filter(s => s.id !== id);
    if (state.activeRevisionSetId === id) {
      state.activeRevisionSetId = null;
    }
    await saveAuthoringState(folder, state);
    refreshRevisionGutter();
    render();
  }

  function render(): void {
    body.innerHTML = '';
    const sets = state?.revisionSets ?? [];
    turnOffBtn.disabled = state?.activeRevisionSetId === null;

    if (sets.length === 0) {
      createElement(
        'div',
        'markedit-sidebar-empty',
        body,
        authoringText(
          '저장된 개정 기준본이 없습니다. 위에서 이름과 색상을 선택해 첫 개정 차수를 생성하면 수정된 줄 옆에 변경 표시 바가 나타납니다.',
          'No revision baselines yet. Create one above to show colored change bars next to edited lines.',
        ),
      );
      return;
    }

    const activePath = getDocumentPath();
    const currentText = getEditorText();
    const list = createElement('div', 'sm-rev-list', body);
    for (const rev of sets) {
      const isActive = state?.activeRevisionSetId === rev.id;
      const card = createElement('div', `sm-rev-card${isActive ? ' is-active' : ''}`, list);

      const left = createElement('div', '', card);
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '10px';
      const swatch = createElement('div', 'sm-rev-swatch', left);
      swatch.style.background = rev.color;

      const info = createElement('div', '', left);
      createElement('div', 'sm-corkboard-card-title', info, rev.name);
      const base = resolveRevisionBaseline(rev, activePath);
      const changedCount = base !== undefined ? computeRevisionChangedLines(base, currentText).size : 0;
      createElement(
        'div',
        'sm-corkboard-card-path',
        info,
        authoringText(
          `${rev.createdAt.slice(0, 16).replace('T', ' ')} · 현재 문서 변경 ${changedCount}줄`,
          `${rev.createdAt.slice(0, 16).replace('T', ' ')} · ${changedCount} lines changed`,
        ),
      );

      const actions = createElement('div', '', card);
      actions.style.display = 'flex';
      actions.style.gap = '6px';
      actions.appendChild(createButton(
        isActive ? authoringText('사용 중', 'Active') : authoringText('활성화', 'Activate'),
        () => { void setActiveRevision(isActive ? null : rev.id); },
        `markedit-chrome-button${isActive ? ' markedit-chrome-action-button' : ''}`,
      ));
      actions.appendChild(createButton(
        authoringText('삭제', 'Delete'),
        () => { void deleteRevision(rev.id); },
        'markedit-chrome-button',
      ));
    }
  }

  void (async () => {
    state = await loadAuthoringState(folder);
    render();
  })();

  return {
    element: backdrop,
    focus: () => nameInput.focus(),
    close,
  };
}
