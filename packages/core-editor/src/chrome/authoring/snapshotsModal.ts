import { getDocumentPath } from '../../common/documentPath';
import { getEditorText, replaceText, ReplaceGranularity } from '../../core';
import { createButton, createElement } from '../utils';
import authoringCss from './authoring.css?inline';
import {
  authoringText,
  computeLineDiff,
  countAuthoringWords,
  currentAuthoringFolder,
  ensureAuthoringStyles,
  generateAuthoringId,
  loadSnapshots,
  normalizeAuthoringPath,
  saveSnapshots,
  type AuthoringSnapshot,
} from './authoringStore';
import type { AuthoringModalController } from './corkboardModal';

export function createSnapshotsModal(options: { onClose: () => void }): AuthoringModalController {
  ensureAuthoringStyles(authoringCss);

  const folder = currentAuthoringFolder();
  const docPath = getDocumentPath() ?? '__untitled__';
  const normDocPath = normalizeAuthoringPath(docPath);

  let allSnapshots: AuthoringSnapshot[] = [];
  let selectedId: string | null = null;
  let diffMode: 'split' | 'unified' | 'raw' = 'split';

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop sm-authoring-backdrop');
  const modal = createElement('div', 'sm-authoring-modal', backdrop);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', authoringText('스냅샷 비교 · 복원', 'Snapshots & Diff'));

  const header = createElement('div', 'sm-authoring-header', modal);
  const titleEl = createElement('div', 'sm-authoring-title', header, authoringText('스냅샷 비교 · 복원', 'Snapshots & Diff'));
  const closeBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button');
  header.appendChild(closeBtn);

  const toolbar = createElement('div', 'sm-authoring-toolbar', modal);
  const titleInput = createElement('input', 'markedit-chrome-input', toolbar);
  titleInput.type = 'text';
  titleInput.placeholder = authoringText('스냅샷 이름 (예: 초고 완료, 구조 개편 전)', 'Snapshot name (e.g., First draft, Before edit)');
  titleInput.style.minWidth = '240px';
  const takeBtn = createButton(authoringText('스냅샷 저장', 'Save Snapshot'), () => {
    void takeSnapshot();
  }, 'markedit-chrome-button markedit-chrome-action-button');
  toolbar.appendChild(takeBtn);

  const seg = createElement('div', 'sm-authoring-seg', toolbar);
  seg.style.marginLeft = 'auto';
  const splitBtn = createButton(authoringText('좌우 비교', 'Side-by-Side'), () => { diffMode = 'split'; render(); }, 'sm-authoring-seg-btn is-active');
  const unifiedBtn = createButton(authoringText('통합 Diff', 'Unified Diff'), () => { diffMode = 'unified'; render(); }, 'sm-authoring-seg-btn');
  const rawBtn = createButton(authoringText('원본 보기', 'Snapshot Only'), () => { diffMode = 'raw'; render(); }, 'sm-authoring-seg-btn');
  seg.append(splitBtn, unifiedBtn, rawBtn);

  const body = createElement('div', 'sm-authoring-body', modal);
  const layout = createElement('div', 'sm-snapshots-layout', body);
  const sidebar = createElement('div', 'sm-snapshots-sidebar', layout);
  const diffHost = createElement('div', 'sm-diff-view', layout);

  const footer = createElement('div', 'sm-authoring-footer', modal);
  const copyBtn = createButton(authoringText('스냅샷 복사', 'Copy Snapshot'), () => {
    const snap = getSelected();
    if (snap !== undefined) {
      void navigator.clipboard.writeText(snap.text);
    }
  }, 'markedit-chrome-button');
  const deleteBtn = createButton(authoringText('삭제', 'Delete'), () => {
    void deleteSelected();
  }, 'markedit-chrome-button');
  const restoreBtn = createButton(authoringText('이 스냅샷으로 복원', 'Restore Snapshot'), () => {
    const snap = getSelected();
    if (snap !== undefined) {
      replaceText(snap.text, ReplaceGranularity.wholeDocument);
      close();
    }
  }, 'markedit-chrome-button markedit-chrome-action-button');
  footer.append(copyBtn, deleteBtn, restoreBtn);

  const onLanguageChanged = () => {
    if (!backdrop.isConnected) {
      window.removeEventListener('markedit-language-changed', onLanguageChanged);
      return;
    }
    const title = authoringText('스냅샷 비교 · 복원', 'Snapshots & Diff');
    modal.setAttribute('aria-label', title);
    titleEl.textContent = title;
    closeBtn.textContent = authoringText('닫기', 'Close');
    titleInput.placeholder = authoringText('스냅샷 이름 (예: 초고 완료, 구조 개편 전)', 'Snapshot name (e.g., First draft, Before edit)');
    takeBtn.textContent = authoringText('스냅샷 저장', 'Save Snapshot');
    splitBtn.textContent = authoringText('좌우 비교', 'Side-by-Side');
    unifiedBtn.textContent = authoringText('통합 Diff', 'Unified Diff');
    rawBtn.textContent = authoringText('원본 보기', 'Snapshot Only');
    copyBtn.textContent = authoringText('스냅샷 복사', 'Copy Snapshot');
    deleteBtn.textContent = authoringText('삭제', 'Delete');
    restoreBtn.textContent = authoringText('이 스냅샷으로 복원', 'Restore Snapshot');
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

  function docSnapshots(): AuthoringSnapshot[] {
    return allSnapshots.filter(s => normalizeAuthoringPath(s.path) === normDocPath);
  }

  function getSelected(): AuthoringSnapshot | undefined {
    return docSnapshots().find(s => s.id === selectedId) ?? docSnapshots()[0];
  }

  async function takeSnapshot(): Promise<void> {
    const text = getEditorText();
    const label = titleInput.value.trim() || `Snapshot ${new Date().toLocaleTimeString()}`;
    const snap: AuthoringSnapshot = {
      id: generateAuthoringId('snap'),
      path: docPath,
      title: label,
      createdAt: new Date().toISOString(),
      wordCount: countAuthoringWords(text),
      text,
    };
    allSnapshots.unshift(snap);
    selectedId = snap.id;
    titleInput.value = '';
    await saveSnapshots(folder, allSnapshots);
    render();
  }

  async function deleteSelected(): Promise<void> {
    const snap = getSelected();
    if (snap === undefined) {
      return;
    }
    allSnapshots = allSnapshots.filter(s => s.id !== snap.id);
    selectedId = docSnapshots()[0]?.id ?? null;
    await saveSnapshots(folder, allSnapshots);
    render();
  }

  function render(): void {
    splitBtn.classList.toggle('is-active', diffMode === 'split');
    unifiedBtn.classList.toggle('is-active', diffMode === 'unified');
    rawBtn.classList.toggle('is-active', diffMode === 'raw');

    const list = docSnapshots();
    sidebar.innerHTML = '';
    diffHost.innerHTML = '';

    const active = getSelected();
    copyBtn.disabled = active === undefined;
    deleteBtn.disabled = active === undefined;
    restoreBtn.disabled = active === undefined;

    if (list.length === 0) {
      createElement('div', 'markedit-sidebar-empty', sidebar, authoringText('저장된 스냅샷이 없습니다. 위에서 첫 스냅샷을 저장해 보세요.', 'No snapshots yet. Save your first snapshot above.'));
      createElement('div', 'markedit-sidebar-empty', diffHost, authoringText('스냅샷을 선택하면 현재 본문과의 Diff를 표시합니다.', 'Select a snapshot to compare against the current document.'));
      return;
    }

    for (const snap of list) {
      const btn = createElement('button', `sm-snapshot-item${snap.id === active?.id ? ' is-active' : ''}`, sidebar);
      btn.type = 'button';
      btn.dataset.snapshotId = snap.id;
      createElement('strong', '', btn, snap.title);
      createElement('span', 'sm-corkboard-card-path', btn, authoringText(`${snap.createdAt.slice(0, 16).replace('T', ' ')} · ${snap.wordCount.toLocaleString()} 단어`, `${snap.createdAt.slice(0, 16).replace('T', ' ')} · ${snap.wordCount.toLocaleString()} words`));
      btn.addEventListener('click', () => {
        selectedId = snap.id;
        render();
      });
    }

    if (active === undefined) {
      return;
    }
    if (diffMode === 'raw') {
      const pre = createElement('pre', '', diffHost, active.text);
      pre.style.padding = '12px';
      pre.style.margin = '0';
      return;
    }

    const lines = computeLineDiff(active.text, getEditorText());
    if (diffMode === 'unified') {
      for (const line of lines) {
        const row = createElement('div', `sm-diff-row${line.type === 'add' ? ' is-add' : line.type === 'del' ? ' is-del' : ''}`, diffHost);
        const prefix = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
        createElement('span', 'sm-diff-lineno', row, `${prefix}${line.newLine ?? line.oldLine ?? ''}`);
        createElement('span', '', row, line.text);
      }
      return;
    }

    const split = createElement('div', 'sm-diff-split', diffHost);
    const left = createElement('div', 'sm-diff-split-col', split);
    const right = createElement('div', 'sm-diff-split-col', split);
    for (const line of lines) {
      if (line.type === 'same') {
        const lRow = createElement('div', 'sm-diff-row', left);
        createElement('span', 'sm-diff-lineno', lRow, String(line.oldLine ?? ''));
        createElement('span', '', lRow, line.text);
        const rRow = createElement('div', 'sm-diff-row', right);
        createElement('span', 'sm-diff-lineno', rRow, String(line.newLine ?? ''));
        createElement('span', '', rRow, line.text);
      } else if (line.type === 'del') {
        const lRow = createElement('div', 'sm-diff-row is-del', left);
        createElement('span', 'sm-diff-lineno', lRow, `-${line.oldLine ?? ''}`);
        createElement('span', '', lRow, line.text);
        const rRow = createElement('div', 'sm-diff-row', right);
        createElement('span', 'sm-diff-lineno', rRow, '');
        createElement('span', '', rRow, '');
      } else {
        const lRow = createElement('div', 'sm-diff-row', left);
        createElement('span', 'sm-diff-lineno', lRow, '');
        createElement('span', '', lRow, '');
        const rRow = createElement('div', 'sm-diff-row is-add', right);
        createElement('span', 'sm-diff-lineno', rRow, `+${line.newLine ?? ''}`);
        createElement('span', '', rRow, line.text);
      }
    }
  }

  void (async () => {
    allSnapshots = await loadSnapshots(folder);
    selectedId = docSnapshots()[0]?.id ?? null;
    render();
  })();

  return {
    element: backdrop,
    focus: () => titleInput.focus(),
    close,
  };
}
